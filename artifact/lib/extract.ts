/**
 * PDF-Dateien und Fotos/Scans im Browser auslesen. Digitaler Text und Formularfelder kommen aus
 * pdf.js, eingescannte Seiten laufen durch Tesseract (deutsch) – beides als Programmteil der App,
 * die Dokumente verlassen das Gerät nicht.
 */
import type { DocumentContent, DocumentPage, TextRun } from "@/lib/import/document";
import { parseTesseractTsv, readPdfPage, type PdfPageLike } from "@/lib/import/pdf-page";
import { UserError } from "@/lib/records/model";

export const DOC_MAX_BYTES = 25 * 1024 * 1024;
const MAX_PAGES = 15;
const DPI = 300;

export interface PdfPage extends PdfPageLike {
  render(o: { canvas: HTMLCanvasElement; viewport: unknown; background?: string }): { promise: Promise<void> };
  cleanup(): void;
}
export interface PdfDocument { numPages: number; getPage(n: number): Promise<PdfPage>; destroy?(): Promise<void> }
export interface ExtractDeps {
  openPdf(bytes: Uint8Array): Promise<PdfDocument>;
  /** Texterkennung eines Bildes: TSV-Ausgabe von Tesseract */
  ocr(image: HTMLCanvasElement): Promise<string>;
  createCanvas(width: number, height: number): HTMLCanvasElement;
  decodeImage(bytes: Uint8Array, mime: string): Promise<{ width: number; height: number; draw(c: CanvasRenderingContext2D, w: number, h: number): void }>;
  progress?(text: string): void;
}

export type FileKind = "PDF" | "BILD" | "UNBEKANNT";
export function documentType(bytes: Uint8Array): { kind: FileKind; mime: string; ext: string } {
  const at = (...b: number[]) => b.every((x, i) => bytes[i] === x);
  const head = String.fromCharCode(...bytes.subarray(0, 1024));
  if (head.includes("%PDF-")) return { kind: "PDF", mime: "application/pdf", ext: "pdf" };
  if (at(0x89, 0x50, 0x4e, 0x47)) return { kind: "BILD", mime: "image/png", ext: "png" };
  if (at(0xff, 0xd8, 0xff)) return { kind: "BILD", mime: "image/jpeg", ext: "jpg" };
  if (head.startsWith("RIFF") && head.slice(8, 12) === "WEBP") return { kind: "BILD", mime: "image/webp", ext: "webp" };
  return { kind: "UNBEKANNT", mime: "application/octet-stream", ext: "" };
}

/** Graustufen mit gestrecktem Kontrast – hilft bei blassen Scans und Fotos */
function grayscale(canvas: HTMLCanvasElement): void {
  const c = canvas.getContext("2d")!;
  const img = c.getImageData(0, 0, canvas.width, canvas.height), d = img.data;
  const hist = new Uint32Array(256);
  for (let i = 0; i < d.length; i += 4) {
    const g = (d[i]! * 77 + d[i + 1]! * 150 + d[i + 2]! * 29) >> 8;
    d[i] = g;
    hist[g]!++;
  }
  const total = d.length / 4;
  let low = 0, high = 255, n = 0;
  while (low < 100 && (n += hist[low]!) < total * 0.005) low++;
  n = 0;
  while (high > 150 && (n += hist[high]!) < total * 0.3) high--;
  const scale = 255 / Math.max(high - low, 1);
  for (let i = 0; i < d.length; i += 4) {
    const g = Math.max(0, Math.min(255, (d[i]! - low) * scale));
    d[i] = d[i + 1] = d[i + 2] = g;
  }
  c.putImageData(img, 0, 0);
}

export async function extractDocument(bytes: Uint8Array, deps: ExtractDeps): Promise<DocumentContent> {
  if (bytes.length > DOC_MAX_BYTES) throw new UserError("Die Datei ist größer als 25 MB. Bitte mit geringerer Auflösung scannen (300 dpi genügen).");
  const type = documentType(bytes);
  if (type.kind === "BILD") return extractImage(bytes, type.mime, deps);
  if (type.kind !== "PDF") throw new UserError("Dieses Dateiformat kann nicht ausgelesen werden.");
  let pdf: PdfDocument;
  try {
    pdf = await deps.openPdf(bytes);
  } catch (e) {
    if (e instanceof Error && e.name === "PasswordException") throw new UserError("Die PDF-Datei ist mit einem Passwort geschützt. Bitte ohne Schutz speichern.");
    throw new UserError("Die PDF-Datei ist beschädigt und kann nicht gelesen werden.");
  }
  const notes: string[] = [];
  const count = Math.min(pdf.numPages, MAX_PAGES);
  if (pdf.numPages > MAX_PAGES) notes.push(`Die Datei hat ${pdf.numPages} Seiten – ausgewertet werden nur die ersten ${MAX_PAGES}.`);
  const pages: DocumentPage[] = [];
  try {
    for (let n = 1; n <= count; n++) {
      deps.progress?.(`Seite ${n} von ${count} wird gelesen …`);
      const page = await pdf.getPage(n);
      const { width, height, fields, scanned, ...read } = await readPdfPage(page);
      let runs = read.runs;
      if (scanned) {
        deps.progress?.(`Seite ${n} von ${count}: Texterkennung läuft …`);
        const scale = Math.min(DPI / 72, 4200 / Math.max(width, height));
        const viewport = page.getViewport({ scale });
        const canvas = deps.createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
        await page.render({ canvas, viewport, background: "#ffffff" }).promise;
        runs = await recognize(canvas, 1 / scale, deps);
        if (!runs.length) notes.push(`Seite ${n}: kein Text erkannt.`);
      }
      pages.push({ width, height, runs, fields, ocr: scanned });
      page.cleanup();
    }
  } finally {
    await pdf.destroy?.();
  }
  return { pages, ocrUsed: pages.some((p) => p.ocr), notes };
}

async function recognize(canvas: HTMLCanvasElement, scale: number, deps: ExtractDeps): Promise<TextRun[]> {
  grayscale(canvas);
  const runs = parseTesseractTsv(await deps.ocr(canvas), scale);
  canvas.width = canvas.height = 0; // Speicher sofort freigeben
  return runs;
}

/** Foto oder Scan als Bilddatei: wie eine eingescannte DIN-A4-Seite behandeln */
async function extractImage(bytes: Uint8Array, mime: string, deps: ExtractDeps): Promise<DocumentContent> {
  let image: Awaited<ReturnType<ExtractDeps["decodeImage"]>>;
  try { image = await deps.decodeImage(bytes, mime); } catch { throw new UserError("Das Bild ist beschädigt und kann nicht gelesen werden."); }
  if (Math.max(image.width, image.height) < 800) throw new UserError("Das Bild ist zu klein für die Texterkennung. Bitte mit höherer Auflösung scannen oder fotografieren.");
  deps.progress?.("Texterkennung läuft …");
  // auf etwa 300 dpi (lange Seite rund 3500 Pixel) bringen
  const factor = Math.min(2, 3500 / Math.max(image.width, image.height));
  const w = Math.round(image.width * factor), h = Math.round(image.height * factor);
  const canvas = deps.createCanvas(w, h);
  const c = canvas.getContext("2d")!;
  c.fillStyle = "#ffffff";
  c.fillRect(0, 0, w, h);
  image.draw(c, w, h);
  const scale = 842 / Math.max(w, h);
  const runs = await recognize(canvas, scale, deps);
  return { pages: [{ width: w * scale, height: h * scale, runs, fields: [], ocr: true }], ocrUsed: true, notes: runs.length ? [] : ["Kein Text erkannt."] };
}
