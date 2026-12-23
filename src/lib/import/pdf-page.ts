/**
 * Umwandlung einer pdf.js-Seite bzw. der Tesseract-Ausgabe in die Zwischenform der Felderkennung.
 * Gemeinsam genutzt vom Server (Node) und von der Artefakt-App (Browser).
 */
import type { FormValue, TextRun } from "./document";

/** Unterhalb dieser Zeichenzahl gilt eine Seite als eingescannt (nur Seitenzahl, Stempel o. Ä.). */
const SCAN_TEXT_LIMIT = 25;

interface Viewport { width: number; height: number; convertToViewportPoint(x: number, y: number): unknown[] }
/** Der hier benötigte Ausschnitt einer pdf.js-Seite */
export interface PdfPageLike {
  getViewport(o: { scale: number }): Viewport;
  getTextContent(): Promise<{ items: unknown[] }>;
  getAnnotations(): Promise<unknown[]>;
}

interface TextItem { str?: string; transform: number[]; width: number; height: number }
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

/** Text und Formularfelder einer Seite; `scanned` = kaum Text, also Texterkennung nötig. */
export async function readPdfPage(page: PdfPageLike): Promise<{ width: number; height: number; runs: TextRun[]; fields: FormValue[]; scanned: boolean }> {
  const view = page.getViewport({ scale: 1 });
  const content = await page.getTextContent();
  const runs: TextRun[] = [];
  for (const item of content.items as TextItem[]) {
    if (!item.str?.trim()) continue;
    const [x, y] = view.convertToViewportPoint(item.transform[4]!, item.transform[5]!) as [number, number];
    const h = item.height || Math.abs(item.transform[3]!) || 10;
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
  return { width: view.width, height: view.height, runs, fields, scanned: chars < SCAN_TEXT_LIMIT && !filled };
}

/** Wörter aus der TSV-Ausgabe von Tesseract (Pixel → Punkte). Eine Kopfzeile wird übersprungen. */
export function parseTesseractTsv(tsv: string, scale: number): TextRun[] {
  const runs: TextRun[] = [];
  for (const line of tsv.split("\n")) {
    const c = line.split("\t");
    if (c.length < 12 || c[0] !== "5") continue;
    // Rahmenlinien neben dem ersten Zeichen erscheinen als „‚“ oder „|“ am Wortanfang
    const text = c.slice(11).join("\t").trim().replace(/^[‚|\[]+(?=[A-Za-z0-9ÄÖÜäöü])/, "");
    const conf = Number(c[10]);
    if (!text || !Number.isFinite(conf) || conf < 0) continue;
    // Linien und Rahmen erzeugen Zeichensalat mit sehr niedriger Sicherheit
    if (conf < 25 && !/[A-Za-z0-9ÄÖÜäöü]{2,}/.test(text)) continue;
    if (/^[|_\-—=~.·:]+$/.test(text)) continue;
    runs.push({ text, x: Number(c[6]) * scale, y: Number(c[7]) * scale, w: Number(c[8]) * scale, h: Number(c[9]) * scale, conf });
  }
  return runs;
}
