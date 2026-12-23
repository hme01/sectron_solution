/**
 * Excel-Dateien (XLSX) lesen und schreiben – ohne Fremddienst und ohne große Bibliothek:
 * XLSX ist ein ZIP-Archiv mit XML-Dateien. Gelesen werden Texte, Zahlen, Datumswerte und
 * Wahrheitswerte (Formeln über ihr gespeichertes Ergebnis), geschrieben werden Tabellen mit
 * fester Kopfzeile und Filter.
 */
import { XMLParser } from "fast-xml-parser";
import { strFromU8, strToU8, unzipSync, zipSync, type Zippable } from "fflate";
import { CsvError, type ParsedCsv } from "@/lib/import/csv";

export const XLSX_MAX_BYTES = 10 * 1024 * 1024;
const MAX_UNPACKED = 80 * 1024 * 1024;
const MAX_ROWS = 20_000;

export interface Sheet { name: string; rows: { line: number; cells: string[] }[] }

const parser = new XMLParser({
  ignoreAttributes: false, attributeNamePrefix: "@", removeNSPrefix: true, parseTagValue: false, parseAttributeValue: false, trimValues: false,
  isArray: (name) => ["sheet", "Relationship", "si", "r", "row", "c", "xf", "numFmt"].includes(name),
});
type Xml = Record<string, unknown>;
const arr = (v: unknown): Xml[] => (Array.isArray(v) ? (v as Xml[]) : v === undefined || v === null || v === "" ? [] : [v as Xml]);
const node = (v: unknown, ...path: string[]): Xml | undefined => path.reduce<unknown>((o, k) => (o && typeof o === "object" ? (o as Xml)[k] : undefined), v) as Xml | undefined;
const text = (v: unknown): string => (v === undefined || v === null ? "" : typeof v === "object" ? text((v as Xml)["#text"]) : String(v));

/** Text eines Eintrags mit oder ohne Formatierungsabschnitte */
function richText(si: Xml): string {
  if (si.t !== undefined) return text(si.t);
  return arr(si.r).map((r) => text(r.t)).join("");
}

export function isXlsx(bytes: Uint8Array): boolean {
  return bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04;
}
/** Altes Excel-Format (XLS) */
export function isXls(bytes: Uint8Array): boolean {
  return bytes[0] === 0xd0 && bytes[1] === 0xcf && bytes[2] === 0x11 && bytes[3] === 0xe0;
}

function unpack(bytes: Uint8Array, wanted: (name: string) => boolean): Record<string, Uint8Array> {
  let total = 0;
  try {
    return unzipSync(bytes, {
      filter: (f) => {
        if (!wanted(f.name)) return false;
        total += f.originalSize;
        if (total > MAX_UNPACKED) throw new CsvError("Die Excel-Datei ist entpackt zu groß.");
        return true;
      },
    });
  } catch (e) {
    if (e instanceof CsvError) throw e;
    throw new CsvError("Die Excel-Datei ist beschädigt und kann nicht gelesen werden.");
  }
}

const germanNumber = (n: number) => n.toLocaleString("de-DE", { useGrouping: false, maximumFractionDigits: 10 });

/** Excel-Datumszahl → TT.MM.JJJJ (Uhrzeit wird verworfen) */
function serialToDate(serial: number, date1904: boolean): string {
  const days = Math.floor(serial) + (date1904 ? 1462 : 0);
  // Excel zählt den nicht existierenden 29.02.1900 mit
  const d = new Date(Date.UTC(1899, 11, days < 61 ? 31 : 30) + days * 86_400_000);
  return `${String(d.getUTCDate()).padStart(2, "0")}.${String(d.getUTCMonth() + 1).padStart(2, "0")}.${d.getUTCFullYear()}`;
}
const BUILTIN_DATES = new Set([14, 15, 16, 17, 22, 27, 28, 29, 30, 31, 34, 35, 36, 50, 51, 52, 53, 54, 55, 56, 57, 58]);
const isDateFormat = (code: string) => /[ymdj]/i.test(code.replace(/"[^"]*"|\[[^\]]*\]|\\./g, "")) && !/^general$/i.test(code);

const columnIndex = (ref: string) => {
  let n = 0;
  for (const ch of ref) {
    const k = ch.charCodeAt(0) - 64;
    if (k < 1 || k > 26) break;
    n = n * 26 + k;
  }
  return n - 1;
};

/** Alle sichtbaren Tabellenblätter. Werte in deutscher Schreibweise, wie sie auch in CSV-Dateien stehen. */
export function readXlsx(bytes: Uint8Array): Sheet[] {
  if (isXls(bytes)) throw new CsvError("Das alte Excel-Format (.xls) wird nicht unterstützt. Bitte in Excel als „Excel-Arbeitsmappe (.xlsx)“ speichern.");
  if (bytes.length > XLSX_MAX_BYTES) throw new CsvError("Die Excel-Datei ist größer als 10 MB.");
  const files = unpack(bytes, (n) => /^xl\/(workbook\.xml|_rels\/workbook\.xml\.rels|sharedStrings\.xml|styles\.xml|worksheets\/[^/]+\.xml)$/i.test(n));
  const xml = (name: string) => (files[name] ? (parser.parse(strFromU8(files[name]!)) as Xml) : undefined);
  const workbook = xml("xl/workbook.xml");
  if (!workbook) throw new CsvError("Die Datei ist keine Excel-Arbeitsmappe (.xlsx).");
  const date1904 = ["1", "true"].includes(text(node(workbook, "workbook", "workbookPr")?.["@date1904"]));
  const targets = new Map(arr(node(xml("xl/_rels/workbook.xml.rels"), "Relationships")?.Relationship).map((r) => [text(r["@Id"]), text(r["@Target"])]));
  const strings = arr(node(xml("xl/sharedStrings.xml"), "sst")?.si).map(richText);
  const styles = xml("xl/styles.xml");
  const custom = new Map(arr(node(styles, "styleSheet", "numFmts")?.numFmt).map((f) => [Number(f["@numFmtId"]), text(f["@formatCode"])]));
  const dateStyle = arr(node(styles, "styleSheet", "cellXfs")?.xf).map((x) => {
    const id = Number(x["@numFmtId"] ?? 0);
    return custom.has(id) ? isDateFormat(custom.get(id)!) : BUILTIN_DATES.has(id);
  });

  const out: Sheet[] = [];
  for (const s of arr(node(workbook, "workbook", "sheets")?.sheet)) {
    if (text(s["@state"]) && text(s["@state"]) !== "visible") continue;
    const target = targets.get(text(s["@id"])) ?? "";
    const data = xml(target.startsWith("/") ? target.slice(1) : `xl/${target}`);
    const rows: Sheet["rows"] = [];
    let line = 0;
    for (const row of arr(node(data, "worksheet", "sheetData")?.row)) {
      line = Number(row["@r"] ?? line + 1);
      const cells: string[] = [];
      let next = 0;
      for (const c of arr(row.c)) {
        const col = c["@r"] ? columnIndex(text(c["@r"])) : next;
        next = col + 1;
        if (col > 500) continue;
        const type = text(c["@t"]), raw = text(c.v);
        let value = "";
        if (type === "s") value = strings[Number(raw)] ?? "";
        else if (type === "inlineStr") value = richText((c.is as Xml) ?? {});
        else if (type === "b") value = raw === "1" ? "ja" : "nein";
        else if (type === "e") value = "";
        else if (type === "str" || type === "d") value = raw;
        else if (raw !== "") {
          const n = Number(raw);
          value = !Number.isFinite(n) ? raw : dateStyle[Number(c["@s"] ?? 0)] ? serialToDate(n, date1904) : germanNumber(n);
        }
        while (cells.length < col) cells.push("");
        cells[col] = value.trim();
      }
      if (cells.some((v) => v !== "")) rows.push({ line, cells });
      if (rows.length > MAX_ROWS) throw new CsvError(`Das Blatt »${text(s["@name"])}« hat mehr als ${MAX_ROWS.toLocaleString("de-DE")} Zeilen.`);
    }
    out.push({ name: text(s["@name"]), rows });
  }
  return out;
}

/**
 * Tabellenblatt → Tabelle mit Kopfzeile. Die Kopfzeile wird in den ersten Zeilen gesucht
 * (Titelzeilen darüber werden übersprungen): die Zeile mit den meisten erkannten Überschriften.
 */
export function sheetToTable(sheet: Sheet, known: (header: string) => boolean): ParsedCsv | null {
  let best = -1, score = 0;
  sheet.rows.slice(0, 15).forEach((r, i) => {
    const n = r.cells.filter((c) => c && known(c)).length;
    if (n > score) { best = i; score = n; }
  });
  if (best < 0) return null;
  return { delimiter: ";", encoding: "utf-8", header: sheet.rows[best]!.cells.map((h) => h.replace(/\s+/g, " ").trim()), rows: sheet.rows.slice(best + 1) };
}

// ---------------------------------------------------------------------------
// Schreiben
// ---------------------------------------------------------------------------

export type CellType = "text" | "date" | "eur" | "num" | "int";
export type CellValue = string | number | null | undefined;
export interface SheetInput { name: string; columns: { header: string; type: CellType }[]; rows: CellValue[][] }

const xmlEscape = (s: string) => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const columnName = (i: number): string => (i >= 26 ? columnName(Math.floor(i / 26) - 1) : "") + String.fromCharCode(65 + (i % 26));
const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
/** Formatnummern in styles.xml: 0 Text, 1 Kopf, 2 Datum, 3 Betrag, 4 Zahl, 5 Ganzzahl */
const STYLE: Record<CellType, number> = { text: 0, date: 2, eur: 3, num: 4, int: 5 };

function dateSerial(iso: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!m) return null;
  const n = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) / 86_400_000 + 25569;
  return n >= 61 ? n : null;
}

function sheetXml(s: SheetInput): string {
  const last = columnName(Math.max(s.columns.length - 1, 0));
  const widths = s.columns.map((c, i) => Math.min(45, Math.max(9, c.header.length + 3, ...s.rows.slice(0, 300).map((r) => (typeof r[i] === "number" ? 12 : String(r[i] ?? "").length + 2)))));
  const cell = (v: CellValue, type: CellType, ref: string) => {
    if (v === null || v === undefined || v === "") return "";
    if (typeof v === "number") return Number.isFinite(v) ? `<c r="${ref}" s="${STYLE[type === "text" || type === "date" ? "num" : type]}"><v>${v}</v></c>` : "";
    const serial = type === "date" ? dateSerial(v) : null;
    if (serial !== null) return `<c r="${ref}" s="2"><v>${serial}</v></c>`;
    return `<c r="${ref}" t="inlineStr" s="0"><is><t xml:space="preserve">${xmlEscape(v)}</t></is></c>`;
  };
  return `${XML}<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>`
    + `<cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join("")}</cols><sheetData>`
    + `<row r="1">${s.columns.map((c, i) => `<c r="${columnName(i)}1" t="inlineStr" s="1"><is><t xml:space="preserve">${xmlEscape(c.header)}</t></is></c>`).join("")}</row>`
    + s.rows.map((r, k) => `<row r="${k + 2}">${s.columns.map((c, i) => cell(r[i], c.type, `${columnName(i)}${k + 2}`)).join("")}</row>`).join("")
    + `</sheetData>${s.columns.length ? `<autoFilter ref="A1:${last}${s.rows.length + 1}"/>` : ""}</worksheet>`;
}

/** Zulässiger, eindeutiger Blattname (höchstens 31 Zeichen) */
function sheetNames(names: string[]): string[] {
  const used = new Set<string>();
  return names.map((n) => {
    const base = n.replace(/[\\/?*[\]:]/g, " ").trim().slice(0, 31) || "Tabelle";
    let name = base;
    for (let i = 2; used.has(name.toLowerCase()); i++) name = `${base.slice(0, 28)} ${i}`;
    used.add(name.toLowerCase());
    return name;
  });
}

export function writeXlsx(sheets: SheetInput[]): Uint8Array {
  const names = sheetNames(sheets.map((s) => s.name));
  const files: Zippable = {
    "[Content_Types].xml": strToU8(`${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("")}</Types>`),
    "_rels/.rels": strToU8(`${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`),
    "xl/workbook.xml": strToU8(`${XML}<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${names.map((n, i) => `<sheet name="${xmlEscape(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets><definedNames>${sheets.map((s, i) => (s.columns.length ? `<definedName name="_xlnm._FilterDatabase" localSheetId="${i}" hidden="1">'${xmlEscape(names[i]!.replace(/'/g, "''"))}'!$A$1:$${columnName(s.columns.length - 1)}$${s.rows.length + 1}</definedName>` : "")).join("")}</definedNames></workbook>`),
    "xl/_rels/workbook.xml.rels": strToU8(`${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`),
    "xl/styles.xml": strToU8(`${XML}<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="2"><numFmt numFmtId="164" formatCode="dd\\.mm\\.yyyy"/><numFmt numFmtId="165" formatCode="#,##0.00\\ &quot;€&quot;"/></numFmts><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF0E1B2A"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="6"><xf numFmtId="49" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/><xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="165" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="1" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs><cellStyles count="1"><cellStyle name="Standard" xfId="0" builtinId="0"/></cellStyles></styleSheet>`),
  };
  sheets.forEach((s, i) => { files[`xl/worksheets/sheet${i + 1}.xml`] = strToU8(sheetXml(s)); });
  return zipSync(files, { level: 6 });
}
