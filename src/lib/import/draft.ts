/**
 * Zwischenstand eines Imports (Vorschau). CSV-Zeilen und aus PDFs erkannte Angaben werden in
 * dieselbe Form gebracht: Werte je Spalte. Der Anwender kann sie vor der Freigabe ändern.
 */
import type { ParsedCsv } from "./csv";
import type { Recognized } from "./recognize";

export type ImportKind = "EMPLOYEES" | "INSURERS";

export interface DraftRow {
  line: number;
  values: Record<string, string>;
  /** Zeile übernehmen? */
  include: boolean;
  /** Identität bzw. Neuanlage trotz Ähnlichkeit ausdrücklich bestätigt */
  confirmed: boolean;
  /** Fundstellen und Bewertung der PDF-Erkennung */
  hints?: Record<string, Recognized>;
}

export interface ImportDraft {
  rows: DraftRow[];
  notes: string[];
  ignoredColumns: string[];
  /** Mitarbeiter: Gültigkeitsbeginn geänderter Vergütungsangaben (JJJJ-MM-TT) */
  validFrom: string;
  /** Krankenkassen: neuen Zusatzbeitrag bei den Versicherten übernehmen */
  updateInsuredRates: boolean;
}

export interface DraftColumn { id: string; header: string }

/** CSV-Datei → Werte je erkannter Spalte. */
export function rowsFromCsv(csv: ParsedCsv, match: (header: string) => DraftColumn | undefined): { rows: DraftRow[]; ignoredColumns: string[] } {
  const columns = csv.header.map((h) => (h ? match(h) : undefined));
  return {
    ignoredColumns: csv.header.filter((h, i) => h && !columns[i]),
    rows: csv.rows.map((r) => {
      const values: Record<string, string> = {};
      columns.forEach((c, i) => {
        const v = (r.cells[i] ?? "").trim();
        if (c && v) values[c.id] = v;
      });
      return { line: r.line, values, include: true, confirmed: false };
    }),
  };
}

/** Erkannte PDF-Angaben: nur „sicher“ wird vorausgefüllt, alles andere bleibt Vorschlag. */
export function rowsFromRecognition(records: Record<string, Recognized>[]): DraftRow[] {
  return records.map((record, i) => ({
    line: i + 1,
    values: Object.fromEntries(Object.entries(record).filter(([, r]) => r.state === "sicher").map(([k, r]) => [k, r.value])),
    include: true,
    confirmed: false,
    hints: record,
  }));
}

/** Zurück in Tabellenform, damit CSV und PDF dieselbe Prüfung durchlaufen. */
export function draftAsCsv(rows: DraftRow[], columns: readonly DraftColumn[]): ParsedCsv {
  return {
    delimiter: ";",
    encoding: "utf-8",
    header: columns.map((c) => c.header),
    rows: rows.map((r) => ({ line: r.line, cells: columns.map((c) => (r.values[c.id] ?? "").trim()) })),
  };
}
