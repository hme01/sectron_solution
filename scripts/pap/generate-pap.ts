/**
 * Generator: amtlicher BMF-Programmablaufplan (XML-Pseudocode) -> TypeScript
 *
 * Das Bundesministerium der Finanzen veröffentlicht den Programmablaufplan für die
 * maschinelle Berechnung der Lohnsteuer, des Solidaritätszuschlags und der
 * Maßstabsteuer für die Kirchenlohnsteuer jährlich als XML-Pseudocode:
 *   https://www.bmf-steuerrechner.de/interface/pseudocodes.xhtml
 *
 * Dieses Skript übersetzt die XML-Datei 1:1 in eine TypeScript-Funktion. Die
 * Ausdrücke (Java-BigDecimal-Syntax) werden unverändert übernommen und über die
 * Klasse BigDecimal (src/lib/payroll/pap/bigdecimal.ts) ausgeführt.
 *
 * Neues Jahr hinzufügen:
 *   1. XML von der BMF-Seite nach scripts/pap/bmf/LohnsteuerJJJJ.xml speichern
 *   2. npm run pap:generate
 *   3. Jahr in src/lib/payroll/pap/index.ts registrieren
 *   4. Testfälle abrufen (npm run pap:fetch-testcases) und Tests ausführen
 *
 * Aufruf: tsx scripts/pap/generate-pap.ts
 */
import { readFileSync, readdirSync, writeFileSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import { XMLParser } from "fast-xml-parser";

const here = dirname(fileURLToPath(import.meta.url));
const SRC_DIR = join(here, "bmf");
const OUT_DIR = join(here, "..", "..", "src", "lib", "payroll", "pap", "generated");

type Node = Record<string, unknown> & { ":@"?: Record<string, string> };

const parser = new XMLParser({
  preserveOrder: true,
  ignoreAttributes: false,
  attributeNamePrefix: "",
  commentPropName: "#comment",
  trimValues: true,
});

function tagOf(n: Node): string {
  return Object.keys(n).find((k) => k !== ":@") ?? "";
}
function children(n: Node): Node[] {
  const t = tagOf(n);
  return (n[t] as Node[]) ?? [];
}
function attr(n: Node, name: string): string | undefined {
  return n[":@"]?.[name];
}
function find(nodes: Node[], tag: string): Node | undefined {
  return nodes.find((n) => tagOf(n) === tag);
}
function findAll(nodes: Node[], tag: string): Node[] {
  return nodes.filter((n) => tagOf(n) === tag);
}

interface VarDef {
  name: string;
  type: string;
  def?: string;
  kind: "INPUT" | "OUTPUT" | "INTERNAL";
  comment?: string;
}

function tsType(javaType: string): string {
  if (javaType === "BigDecimal") return "BigDecimal";
  if (javaType === "BigDecimal[]") return "BigDecimal[]";
  if (javaType === "int" || javaType === "double" || javaType === "long") return "number";
  throw new Error(`Unbekannter Typ ${javaType}`);
}

function defaultValue(v: VarDef): string {
  if (v.def !== undefined) return convertExpr(v.def);
  return v.type === "BigDecimal" ? "BigDecimal.ZERO" : "0";
}

/** Java-Ausdruck -> TypeScript (Array-Literale; sonst syntaktisch identisch). */
function convertExpr(expr: string): string {
  let e = expr.trim();
  if (e.startsWith("{") && e.endsWith("}")) e = "[" + e.slice(1, -1) + "]";
  // "new BigDecimal(x)" entspricht numerisch BigDecimal.valueOf(x)
  e = e.replace(/\bnew\s+BigDecimal\s*\(/g, "BigDecimal.valueOf(");
  // Sicherheitsprüfung: nur erwartete Zeichen zulassen (kein Code-Einschleusen über die XML-Datei)
  if (!/^[\w\s.,()[\]+\-*/=<>!&|]*$/.test(e)) throw new Error(`Unerwartete Zeichen im Ausdruck: ${expr}`);
  if (/\b(new|function|import|require|eval|this|globalThis|process)\b/.test(e)) {
    throw new Error(`Unerlaubtes Schlüsselwort im Ausdruck: ${expr}`);
  }
  return e;
}

function collectVars(section: Node[] | undefined, kind: VarDef["kind"]): VarDef[] {
  if (!section) return [];
  const out: VarDef[] = [];
  let pendingComment: string | undefined;
  for (const n of section) {
    const t = tagOf(n);
    if (t === "#comment") {
      const c = children(n) as unknown as Array<{ "#text": string }>;
      pendingComment = c.map((x) => x["#text"]).join(" ").replace(/\s+/g, " ").trim();
      continue;
    }
    if (t === kind) {
      out.push({
        name: attr(n, "name")!,
        type: attr(n, "type")!,
        def: attr(n, "default") ?? attr(n, "defaul"),
        kind,
        comment: pendingComment,
      });
      pendingComment = undefined;
    }
  }
  return out;
}

function genStatements(nodes: Node[], indent: string): string[] {
  const lines: string[] = [];
  for (const n of nodes) {
    const t = tagOf(n);
    if (t === "#comment" || t === "") continue;
    if (t === "EVAL") {
      lines.push(`${indent}${convertExpr(attr(n, "exec")!)};`);
    } else if (t === "EXECUTE") {
      const m = attr(n, "method")!;
      if (!/^\w+$/.test(m)) throw new Error(`Ungültiger Methodenname ${m}`);
      lines.push(`${indent}${m}();`);
    } else if (t === "IF") {
      const expr = convertExpr(attr(n, "expr")!);
      const kids = children(n);
      const thenN = find(kids, "THEN");
      const elseN = find(kids, "ELSE");
      lines.push(`${indent}if (${expr}) {`);
      if (thenN) lines.push(...genStatements(children(thenN), indent + "  "));
      if (elseN) {
        lines.push(`${indent}} else {`);
        lines.push(...genStatements(children(elseN), indent + "  "));
      }
      lines.push(`${indent}}`);
    } else {
      throw new Error(`Unbekanntes Element <${t}>`);
    }
  }
  return lines;
}

function generate(file: string): { name: string; code: string } {
  const xml = readFileSync(join(SRC_DIR, file), "utf8").replace(/^﻿/, "");
  const sha = createHash("sha256").update(xml).digest("hex");
  const root = parser.parse(xml) as Node[];
  const pap = find(root, "PAP");
  if (!pap) throw new Error("Kein <PAP>-Element");
  const papName = attr(pap, "name")!;
  const papVersion = attr(pap, "version") ?? "";
  const stand = /Stand:\s*([^\s-][^<]*?)\s*-->/.exec(xml)?.[1]?.trim() ?? "";
  const top = children(pap);
  const varsN = children(find(top, "VARIABLES")!);
  const inputs = collectVars(children(find(varsN, "INPUTS")!), "INPUT");
  const outputs = findAll(varsN, "OUTPUTS").flatMap((o) => collectVars(children(o), "OUTPUT"));
  const internals = collectVars(children(find(varsN, "INTERNALS")!), "INTERNAL");
  const constants = findAll(children(find(top, "CONSTANTS")!), "CONSTANT").map((c) => ({
    name: attr(c, "name")!,
    type: attr(c, "type")!,
    value: attr(c, "value")!,
  }));
  const methodsN = children(find(top, "METHODS")!);
  const main = find(methodsN, "MAIN")!;
  const methods = findAll(methodsN, "METHOD");

  const fnName = papName.charAt(0).toLowerCase() + papName.slice(1);
  const L: string[] = [];
  L.push("/* eslint-disable */");
  L.push("// @ts-nocheck – generierter Code, Ausdrücke 1:1 aus dem amtlichen PAP übernommen");
  L.push("/**");
  L.push(` * AUTOMATISCH GENERIERT aus ${file} – NICHT MANUELL BEARBEITEN.`);
  L.push(` * Quelle: Bundesministerium der Finanzen / ITZBund, Programmablaufplan ${papName} (Version ${papVersion}${stand ? ", Stand " + stand : ""})`);
  L.push(` * SHA-256 der XML-Quelle: ${sha}`);
  L.push(" * Generator: scripts/pap/generate-pap.ts");
  L.push(" */");
  L.push('import { BigDecimal } from "../bigdecimal";');
  L.push("");
  L.push(`export const PAP_META = { name: ${JSON.stringify(papName)}, version: ${JSON.stringify(papVersion)}, stand: ${JSON.stringify(stand)}, sourceSha256: ${JSON.stringify(sha)} } as const;`);
  L.push("");
  L.push(`export interface ${papName}Input {`);
  for (const v of inputs) {
    if (v.comment) L.push(`  /** ${v.comment.replace(/\*\//g, "* /")} */`);
    L.push(`  ${v.name}?: ${tsType(v.type)};`);
  }
  L.push("}");
  L.push("");
  L.push(`export interface ${papName}Output {`);
  for (const v of outputs) {
    if (v.comment) L.push(`  /** ${v.comment.replace(/\*\//g, "* /")} */`);
    L.push(`  ${v.name}: BigDecimal;`);
  }
  L.push("}");
  L.push("");
  for (const c of constants) {
    L.push(`const ${c.name}: ${tsType(c.type)} = ${convertExpr(c.value)};`);
  }
  L.push("");
  L.push(`export function ${fnName}(input: ${papName}Input): ${papName}Output {`);
  for (const v of inputs) {
    L.push(`  let ${v.name}: ${tsType(v.type)} = input.${v.name} ?? ${defaultValue(v)};`);
  }
  for (const v of [...outputs, ...internals]) {
    L.push(`  let ${v.name}: ${tsType(v.type)} = ${defaultValue(v)};`);
  }
  L.push("");
  for (const m of methods) {
    const name = attr(m, "name")!;
    L.push(`  function ${name}(): void {`);
    L.push(...genStatements(children(m), "    "));
    L.push("  }");
    L.push("");
  }
  L.push("  // MAIN");
  L.push(...genStatements(children(main), "  "));
  L.push("");
  L.push(`  return { ${outputs.map((o) => o.name).join(", ")} };`);
  L.push("}");
  L.push("");
  return { name: papName, code: L.join("\n") };
}

mkdirSync(OUT_DIR, { recursive: true });
const files = readdirSync(SRC_DIR).filter((f) => /^Lohnsteuer\d{4}\.xml$/.test(f)).sort();
for (const f of files) {
  const { name, code } = generate(f);
  writeFileSync(join(OUT_DIR, `${name}.ts`), code);
  console.log(`✔ ${f} -> src/lib/payroll/pap/generated/${name}.ts`);
}
