/**
 * PDF auslesen: digitaler Text und Formularfelder über pdf.js; Seiten ohne Text (Scans)
 * werden mit poppler gerendert und mit Tesseract (deutsch) erkannt.
 *
 * Fotos und Scans als Bilddatei (PNG, JPG, WebP) werden direkt erkannt und wie eine DIN-A4-Seite behandelt.
 *
 * Alles geschieht lokal auf dem Server – es wird kein Dokument an externe Dienste geschickt.
 */
import { spawn } from "node:child_process";
import { promises as fs } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { DocumentContent, DocumentPage, TextRun } from "@/lib/import/document";
import { parseTesseractTsv, readPdfPage } from "@/lib/import/pdf-page";

export { parseTesseractTsv };

export const DOCUMENT_MAX_BYTES = 25 * 1024 * 1024;
export const PDF_MAX_PAGES = 15;
const OCR_DPI = 300;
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

export async function extractPdf(data: Uint8Array, opts: { ocr?: boolean } = {}): Promise<DocumentContent> {
  if (data.length > DOCUMENT_MAX_BYTES) throw new PdfError("Die PDF-Datei ist größer als 25 MB. Bitte mit geringerer Auflösung scannen (300 dpi genügen).");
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
      const { width, height, fields, scanned, ...read } = await readPdfPage(page);
      let runs = read.runs;
      let ocr = false;
      if (scanned && opts.ocr !== false) {
        if (!tmp) {
          tmp = await fs.mkdtemp(join(tmpdir(), "lohn-ocr-"));
          await fs.writeFile(join(tmp, "eingabe.pdf"), data, { mode: 0o600 });
        }
        runs = await ocrPage(join(tmp, "eingabe.pdf"), tmp, n);
        ocr = true;
        if (runs.length === 0) notes.push(`Seite ${n}: kein Text erkannt.`);
      }
      pages.push({ width, height, runs, fields, ocr });
      page.cleanup();
    }
  } finally {
    if (tmp) await fs.rm(tmp, { recursive: true, force: true });
    await task.destroy();
  }
  return { pages, ocrUsed: pages.some((p) => p.ocr), notes };
}

// ---------------------------------------------------------------------------
// Bilddateien
// ---------------------------------------------------------------------------

export type FileKind = "PDF" | "BILD" | "UNBEKANNT";
/** Dateiart am Inhalt erkennen (nicht an der Endung) */
export function documentType(data: Uint8Array): { kind: FileKind; mime: string; ext: string } {
  const at = (...b: number[]) => b.every((x, i) => data[i] === x);
  const head = Buffer.from(data.subarray(0, 1024)).toString("latin1");
  if (head.includes("%PDF-")) return { kind: "PDF", mime: "application/pdf", ext: "pdf" };
  if (at(0x89, 0x50, 0x4e, 0x47)) return { kind: "BILD", mime: "image/png", ext: "png" };
  if (at(0xff, 0xd8, 0xff)) return { kind: "BILD", mime: "image/jpeg", ext: "jpg" };
  if (head.startsWith("RIFF") && head.slice(8, 12) === "WEBP") return { kind: "BILD", mime: "image/webp", ext: "webp" };
  return { kind: "UNBEKANNT", mime: "application/octet-stream", ext: "" };
}

/** Foto oder Scan als Bilddatei: wie eine eingescannte DIN-A4-Seite behandeln */
async function extractImage(data: Uint8Array, ext: string): Promise<DocumentContent> {
  const dir = await fs.mkdtemp(join(tmpdir(), "lohn-ocr-"));
  try {
    const file = join(/*turbopackIgnore: true*/ dir, `bild.${ext}`);
    await fs.writeFile(file, data, { mode: 0o600 });
    let tsv: string;
    try {
      tsv = await run("tesseract", [file, "stdout", "-l", "deu", "--psm", "4", "tsv"]);
    } catch (e) {
      if (e instanceof PdfError) throw e;
      throw new PdfError("Das Bild ist beschädigt oder kann nicht gelesen werden.");
    }
    // Erste Zeile der Ausgabe: Seitengröße in Bildpunkten
    const page = tsv.split("\n").map((l) => l.split("\t")).find((c) => c[0] === "1");
    const w = Number(page?.[8]) || 0, h = Number(page?.[9]) || 0;
    if (Math.max(w, h) < 800) throw new PdfError("Das Bild ist zu klein für die Texterkennung. Bitte mit höherer Auflösung scannen oder fotografieren.");
    const scale = 842 / Math.max(w, h), runs = parseTesseractTsv(tsv, scale);
    return { pages: [{ width: w * scale, height: h * scale, runs, fields: [], ocr: true }], ocrUsed: true, notes: runs.length ? [] : ["Kein Text erkannt."] };
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
}

/** PDF oder Bild auslesen */
export async function extractDocument(data: Uint8Array): Promise<DocumentContent> {
  const type = documentType(data);
  if (type.kind === "BILD") {
    if (data.length > DOCUMENT_MAX_BYTES) throw new PdfError("Das Bild ist größer als 25 MB.");
    return extractImage(data, type.ext);
  }
  return extractPdf(data);
}
