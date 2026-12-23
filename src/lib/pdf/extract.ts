/**
 * PDF auslesen: digitaler Text und Formularfelder über pdf.js; Seiten ohne Text (Scans)
 * werden mit poppler gerendert und mit Tesseract (deutsch) erkannt.
 *
 * Alles geschieht lokal auf dem Server – es wird kein Dokument an externe Dienste geschickt.
 */
import { spawn } from "node:child_process";
import { promises as fs } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { DocumentContent, DocumentPage, FormValue, TextRun } from "@/lib/import/document";

export const PDF_MAX_BYTES = 10 * 1024 * 1024;
export const PDF_MAX_PAGES = 10;
const OCR_DPI = 300;
/** Unterhalb dieser Zeichenzahl gilt eine Seite als eingescannt (nur Seitenzahl, Stempel o. Ä.). */
const SCAN_TEXT_LIMIT = 25;
const TOOL_TIMEOUT_MS = 90_000;

export class PdfError extends Error {}

function run(cmd: string, args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { stdio: ["ignore", "pipe", "pipe"], timeout: TOOL_TIMEOUT_MS, env: { ...process.env, OMP_THREAD_LIMIT: "1" } });
    const out: Buffer[] = [];
    let err = "";
    child.stdout.on("data", (d: Buffer) => out.push(d));
    child.stderr.on("data", (d: Buffer) => (err += d.toString()));
    child.on("error", (e: NodeJS.ErrnoException) => reject(e.code === "ENOENT" ? new PdfError(`Die Texterkennung ist nicht installiert (${cmd} fehlt).`) : e));
    child.on("close", (code) => (code === 0 ? resolve(Buffer.concat(out).toString("utf8")) : reject(new Error(`${cmd} beendet mit Code ${code}: ${err.slice(0, 500)}`))));
  });
}

/** Wörter aus der TSV-Ausgabe von Tesseract (Pixel → Punkte). */
export function parseTesseractTsv(tsv: string, scale: number): TextRun[] {
  const runs: TextRun[] = [];
  for (const line of tsv.split("\n").slice(1)) {
    const c = line.split("\t");
    if (c.length < 12 || c[0] !== "5") continue;
    const text = c.slice(11).join("\t").trim();
    const conf = Number(c[10]);
    if (!text || !Number.isFinite(conf) || conf < 0) continue;
    // Linien und Rahmen erzeugen Zeichensalat mit sehr niedriger Sicherheit
    if (conf < 25 && !/[A-Za-z0-9ÄÖÜäöü]{2,}/.test(text)) continue;
    if (/^[|_\-—=~.·:]+$/.test(text)) continue;
    runs.push({ text, x: Number(c[6]) * scale, y: Number(c[7]) * scale, w: Number(c[8]) * scale, h: Number(c[9]) * scale, conf });
  }
  return runs;
}

async function ocrPage(pdfPath: string, dir: string, page: number): Promise<TextRun[]> {
  const prefix = join(/*turbopackIgnore: true*/ dir, `s${page}`);
  await run("pdftoppm", ["-r", String(OCR_DPI), "-gray", "-png", "-singlefile", "-f", String(page), "-l", String(page), pdfPath, prefix]);
  const tsv = await run("tesseract", [`${prefix}.png`, "stdout", "-l", "deu", "--psm", "4", "--dpi", String(OCR_DPI), "tsv"]);
  return parseTesseractTsv(tsv, 72 / OCR_DPI);
}

type PdfJs = typeof import("pdfjs-dist");

async function loadPdfJs() {
  const pdfjs = (await import("pdfjs-dist/legacy/build/pdf.mjs")) as unknown as PdfJs;
  return pdfjs;
}

function fontDir(): string | undefined {
  try {
    const require = createRequire(join(process.cwd(), "package.json"));
    return join(dirname(require.resolve("pdfjs-dist/package.json")), "standard_fonts") + "/";
  } catch {
    return undefined;
  }
}

interface Widget {
  subtype?: string;
  fieldType?: string;
  fieldName?: string;
  alternativeText?: string;
  fieldValue?: unknown;
  buttonValue?: unknown;
  exportValue?: unknown;
  checkBox?: boolean;
  radioButton?: boolean;
  hidden?: boolean;
  rect: number[];
}

export async function extractPdf(data: Uint8Array, opts: { ocr?: boolean } = {}): Promise<DocumentContent> {
  if (data.length > PDF_MAX_BYTES) throw new PdfError("Die PDF-Datei ist größer als 10 MB. Bitte mit geringerer Auflösung scannen (300 dpi genügen).");
  if (data.length < 8 || Buffer.from(data.subarray(0, 1024)).indexOf("%PDF-") < 0) throw new PdfError("Die Datei ist keine PDF-Datei.");
  const pdfjs = await loadPdfJs();
  let doc: Awaited<ReturnType<PdfJs["getDocument"]>["promise"]>;
  const task = pdfjs.getDocument({ data: new Uint8Array(data), useSystemFonts: false, enableXfa: false, disableFontFace: true, standardFontDataUrl: fontDir(), verbosity: 0 });
  try {
    doc = await task.promise;
  } catch (e) {
    if (e instanceof Error && e.name === "PasswordException") throw new PdfError("Die PDF-Datei ist mit einem Passwort geschützt. Bitte ohne Schutz speichern.");
    throw new PdfError("Die PDF-Datei ist beschädigt und kann nicht gelesen werden.");
  }
  const notes: string[] = [];
  if (doc.numPages > PDF_MAX_PAGES) notes.push(`Die Datei hat ${doc.numPages} Seiten – ausgewertet werden nur die ersten ${PDF_MAX_PAGES}.`);
  const pages: DocumentPage[] = [];
  let tmp: string | null = null;
  try {
    for (let n = 1; n <= Math.min(doc.numPages, PDF_MAX_PAGES); n++) {
      const page = await doc.getPage(n);
      const view = page.getViewport({ scale: 1 });
      const content = await page.getTextContent();
      let runs: TextRun[] = [];
      for (const item of content.items) {
        if (!("str" in item) || !item.str.trim()) continue;
        const [x, y] = view.convertToViewportPoint(item.transform[4] as number, item.transform[5] as number) as [number, number];
        const h = item.height || Math.abs(item.transform[3] as number) || 10;
        runs.push({ text: item.str, x, y: y - h, w: item.width, h, conf: 100 });
      }
      const fields: FormValue[] = [];
      for (const a of (await page.getAnnotations()) as Widget[]) {
        if (a.subtype !== "Widget" || !a.fieldName || a.hidden) continue;
        const [x1, y1] = view.convertToViewportPoint(a.rect[0]!, a.rect[1]!) as [number, number];
        const [x2, y2] = view.convertToViewportPoint(a.rect[2]!, a.rect[3]!) as [number, number];
        const box = { x: Math.min(x1, x2), y: Math.min(y1, y2), w: Math.abs(x2 - x1), h: Math.abs(y2 - y1) };
        const raw = Array.isArray(a.fieldValue) ? a.fieldValue.join(", ") : typeof a.fieldValue === "string" ? a.fieldValue : "";
        if (a.fieldType === "Btn") {
          if (!a.checkBox && !a.radioButton) continue;
          const option = String(a.checkBox ? (a.exportValue ?? "") : (a.buttonValue ?? ""));
          const checked = raw !== "" && raw !== "Off" && (a.checkBox ? true : raw === option);
          fields.push({ name: a.fieldName, title: a.alternativeText ?? "", kind: a.checkBox ? "checkbox" : "radio", value: checked ? option : "", checked, ...box });
        } else if (a.fieldType === "Tx" || a.fieldType === "Ch") {
          fields.push({ name: a.fieldName, title: a.alternativeText ?? "", kind: a.fieldType === "Ch" ? "choice" : "text", value: raw.replace(/\r\n?|\n/g, " ").trim(), checked: false, ...box });
        }
      }
      const chars = runs.reduce((s, r) => s + r.text.trim().length, 0);
      const filled = fields.some((f) => f.value !== "" || f.checked);
      let ocr = false;
      if (chars < SCAN_TEXT_LIMIT && !filled && opts.ocr !== false) {
        if (!tmp) {
          tmp = await fs.mkdtemp(join(tmpdir(), "lohn-ocr-"));
          await fs.writeFile(join(tmp, "eingabe.pdf"), data, { mode: 0o600 });
        }
        runs = await ocrPage(join(tmp, "eingabe.pdf"), tmp, n);
        ocr = true;
        if (runs.length === 0) notes.push(`Seite ${n}: kein Text erkannt.`);
      }
      pages.push({ width: view.width, height: view.height, runs, fields, ocr });
      page.cleanup();
    }
  } finally {
    if (tmp) await fs.rm(tmp, { recursive: true, force: true });
    await task.destroy();
  }
  return { pages, ocrUsed: pages.some((p) => p.ocr), notes };
}
