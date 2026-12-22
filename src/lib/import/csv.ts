/**
 * CSV lesen und schreiben – so, wie Excel, LibreOffice und Personalprogramme in Deutschland
 * Dateien erzeugen: Semikolon, Komma oder Tabulator als Trennzeichen, UTF-8 (mit/ohne BOM)
 * oder Windows-1252 („ANSI“), Felder in Anführungszeichen mit Zeilenumbrüchen.
 * Rein funktional, läuft im Server und im Browser (Artefakt-Version).
 */

export type CsvEncoding = "utf-8" | "windows-1252";

export interface CsvRow {
  /** Zeilennummer in der Datei (1-basiert, Beginn des Datensatzes) */
  line: number;
  cells: string[];
}

export interface ParsedCsv {
  delimiter: ";" | "," | "\t";
  encoding: CsvEncoding;
  header: string[];
  rows: CsvRow[];
}

export class CsvError extends Error {}

/** Größte akzeptierte Datei (Schutz vor versehentlich gewählten Riesendateien) */
export const CSV_MAX_BYTES = 5 * 1024 * 1024;

/** Text aus den Dateibytes: UTF-8 (BOM wird entfernt), sonst Windows-1252 wie bei „CSV (Trennzeichen-getrennt)“ aus Excel. */
export function decodeCsv(bytes: Uint8Array): { text: string; encoding: CsvEncoding } {
  if (bytes.length > CSV_MAX_BYTES) throw new CsvError("Die Datei ist größer als 5 MB – bitte nur die Stammdaten-Tabelle exportieren.");
  let start = 0;
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) start = 3;
  if ((bytes[0] === 0xff && bytes[1] === 0xfe) || (bytes[0] === 0xfe && bytes[1] === 0xff)) {
    throw new CsvError("Die Datei ist als UTF-16 („Unicode-Text“) gespeichert. Bitte in Excel als „CSV UTF-8 (durch Trennzeichen getrennt)“ speichern.");
  }
  const body = bytes.subarray(start);
  try {
    return { text: new TextDecoder("utf-8", { fatal: true }).decode(body), encoding: "utf-8" };
  } catch {
    return { text: new TextDecoder("windows-1252").decode(body), encoding: "windows-1252" };
  }
}

/** Trennzeichen anhand der Kopfzeile erkennen (außerhalb von Anführungszeichen gezählt). */
function detectDelimiter(text: string): ";" | "," | "\t" {
  const counts = { ";": 0, ",": 0, "\t": 0 };
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (ch === '"') quoted = !quoted;
    else if (!quoted && (ch === "\n" || ch === "\r")) {
      if (counts[";"] + counts[","] + counts["\t"] > 0) break;
    } else if (!quoted && ch in counts) counts[ch as keyof typeof counts]++;
  }
  if (counts["\t"] > counts[";"] && counts["\t"] > counts[","]) return "\t";
  // Gleichstand → Semikolon (deutsches Excel), Komma nur wenn eindeutig häufiger
  return counts[","] > counts[";"] ? "," : ";";
}

/** Zerlegt CSV-Text in Datensätze (RFC 4180 mit verdoppelten Anführungszeichen). Leere Zeilen werden übersprungen. */
export function parseCsvText(text: string, encoding: CsvEncoding = "utf-8"): ParsedCsv {
  // Excel-Hinweiszeile „sep=;“ (legt das Trennzeichen fest und ist kein Datensatz)
  const sep = /^sep=([;,\t])\r?\n/i.exec(text);
  if (sep) text = text.slice(sep[0].length);
  const delimiter = (sep?.[1] as ";" | "," | "\t" | undefined) ?? detectDelimiter(text);
  const records: CsvRow[] = [];
  let cells: string[] = [];
  let cell = "";
  let quoted = false;
  let line = 1;
  let recordLine = 1;
  let afterQuote = false;
  const endCell = () => {
    cells.push(afterQuote ? cell : cell.trim());
    cell = "";
    afterQuote = false;
  };
  const endRecord = () => {
    endCell();
    if (cells.some((c) => c !== "")) records.push({ line: recordLine, cells });
    cells = [];
  };
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          quoted = false;
          afterQuote = true;
        }
      } else {
        if (ch === "\n") line++;
        cell += ch;
      }
      continue;
    }
    if (ch === '"' && cell.trim() === "" && !afterQuote) {
      quoted = true;
      cell = "";
    } else if (ch === delimiter) {
      endCell();
    } else if (ch === "\r" || ch === "\n") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      endRecord();
      line++;
      recordLine = line;
    } else if (!afterQuote) {
      cell += ch;
    }
  }
  if (quoted) throw new CsvError(`Zeile ${recordLine}: Anführungszeichen wird nicht geschlossen.`);
  if (cell !== "" || cells.length) endRecord();
  if (!records.length) throw new CsvError("Die Datei enthält keine Daten.");
  const [head, ...rows] = records;
  return { delimiter, encoding, header: head!.cells.map((h) => h.replace(/^\uFEFF/, "").trim()), rows };
}

export function parseCsv(bytes: Uint8Array): ParsedCsv {
  const { text, encoding } = decodeCsv(bytes);
  return parseCsvText(text, encoding);
}

/** CSV für Excel (Semikolon, CRLF, UTF-8 mit BOM, damit Umlaute korrekt erscheinen). */
export function toCsv(rows: (string | number | null | undefined)[][], delimiter: ";" | "," = ";"): string {
  const cell = (v: string | number | null | undefined) => {
    const s = v === null || v === undefined ? "" : String(v);
    return /["\r\n;,]/.test(s) || /^\s|\s$/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return "\uFEFF" + rows.map((r) => r.map(cell).join(delimiter)).join("\r\n") + "\r\n";
}
