/**
 * Zwischenform eines ausgelesenen PDFs (digital oder per Texterkennung), auf der die
 * Felderkennung arbeitet. Rein funktional – keine Datei- oder Prozesszugriffe.
 *
 * Koordinaten in PDF-Punkten, Ursprung oben links.
 */

export interface TextRun {
  text: string;
  x: number;
  y: number;
  w: number;
  h: number;
  /** Sicherheit der Texterkennung 0–100; digitaler Text = 100 */
  conf: number;
}

export interface FormValue {
  /** Feldname im PDF-Formular */
  name: string;
  /** Beschreibung des Feldes (Tooltip), falls vorhanden */
  title: string;
  kind: "text" | "checkbox" | "radio" | "choice";
  /** Text bzw. gewählter Wert; bei Kontrollkästchen leer, wenn nicht angekreuzt */
  value: string;
  checked: boolean;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface DocumentPage {
  width: number;
  height: number;
  runs: TextRun[];
  fields: FormValue[];
  /** true = Inhalt stammt aus der Texterkennung (Scan) */
  ocr: boolean;
}

export interface DocumentContent {
  pages: DocumentPage[];
  ocrUsed: boolean;
  /** Hinweise zum Auslesen (z. B. nicht lesbare Seiten) */
  notes: string[];
}

/** Zusammenhängender Textabschnitt einer Zeile (Spalte/Zelle). */
export interface Segment {
  text: string;
  x: number;
  y: number;
  w: number;
  h: number;
  conf: number;
}

export interface Line {
  y: number;
  h: number;
  segments: Segment[];
}

/**
 * Fasst Textstücke zu Zeilen und die Zeilen zu Abschnitten zusammen. Abschnitte trennen sich an
 * größeren Lücken – dadurch bleiben Beschriftung und Wert in Tabellen und Formularen getrennt.
 */
export function toLines(runs: TextRun[]): Line[] {
  const sorted = runs.filter((r) => r.text.trim() !== "").sort((a, b) => a.y + a.h / 2 - (b.y + b.h / 2) || a.x - b.x);
  const rows: TextRun[][] = [];
  for (const run of sorted) {
    const center = run.y + run.h / 2;
    const row = rows[rows.length - 1];
    if (row) {
      const rc = row.reduce((s, r) => s + r.y + r.h / 2, 0) / row.length;
      const rh = Math.max(...row.map((r) => r.h));
      if (Math.abs(center - rc) <= Math.max(rh, run.h) * 0.55) {
        row.push(run);
        continue;
      }
    }
    rows.push([run]);
  }
  return rows.map((row) => {
    row.sort((a, b) => a.x - b.x);
    const segments: Segment[] = [];
    let weight = 0;
    for (const r of row) {
      const prev = segments[segments.length - 1];
      const gap = prev ? r.x - (prev.x + prev.w) : Infinity;
      if (prev && gap <= Math.max(prev.h, r.h) * 0.9) {
        const space = gap > Math.max(prev.h, r.h) * 0.12 && !prev.text.endsWith(" ") && !r.text.startsWith(" ");
        const chars = r.text.length;
        prev.conf = (prev.conf * weight + r.conf * chars) / (weight + chars || 1);
        weight += chars;
        prev.text += (space ? " " : "") + r.text;
        prev.w = Math.max(prev.w, r.x + r.w - prev.x);
        prev.h = Math.max(prev.h, r.h);
      } else {
        segments.push({ text: r.text, x: r.x, y: r.y, w: r.w, h: r.h, conf: r.conf });
        weight = r.text.length;
      }
    }
    for (const s of segments) s.text = s.text.replace(/\s+/g, " ").trim();
    return { y: Math.min(...row.map((r) => r.y)), h: Math.max(...row.map((r) => r.h)), segments };
  });
}
