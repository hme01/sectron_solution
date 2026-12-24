/**
 * Importvorgänge: einlesen, gegen den Bestand vergleichen, übernehmen, rückgängig machen.
 *
 * Eingelesene Daten liegen als Vorgang mit seinen Zeilen in der Datei; der Bestand ändert sich erst
 * bei `applyRun`. Der Vergleich (`planRun`) wird bei jeder Anzeige neu berechnet und passt damit
 * immer zum aktuellen Stand. Übernommene Zeilen tragen ihr Ergebnis und werden nie erneut angewendet.
 */
import { CsvError, parseCsv, type ParsedCsv } from "@/lib/import/csv";
import { EMPLOYEE_CSV_COLUMNS, matchColumn, normalizeKey, parseGermanDate, planEmployeeImport, type FieldChange } from "@/lib/import/employee-csv";
import { isIsoDate, type EmployeeMasterData, type InsurerData, type MissingField } from "@/lib/import/employee-master";
import { INSURER_CSV_COLUMNS, matchInsurerColumn, planInsurerImport } from "@/lib/import/insurer-csv";
import { draftAsCsv, rowsFromCsv, rowsFromRecognition, type DraftColumn } from "@/lib/import/draft";
import {
  UserError, employeeName, fingerprint, formatDate, localToday, newId, toInsurerRecord,
  type ChangeMeta, type Employee, type ImportRun, type Insurer, type RunCounts, type RunFormat, type RunKind, type RunRow, type Store,
} from "./model";
import { assignDocument, createEmployee, currentRates, fieldText, log, saveInsurer, setArchived, updateEmployee } from "./changes";
import { DATASETS, EMPLOYEE_ID_HEADER, PAY_FROM_HEADER, STATUS_HEADER } from "./datasets";
import type { DocumentReading } from "./documents";
import { asOf, blockPeriods, canonical, defaultValidFrom, masterOnly } from "./periods";
import { deleteEmployees, deleteInsurers } from "./trash";
import { isXls, isXlsx, readXlsx, sheetToTable } from "./xlsx";

// ---------------------------------------------------------------------------
// Tabellen einlesen (CSV, Excel, JSON)
// ---------------------------------------------------------------------------

/** Zusatzspalten des eigenen Exports */
const EXTRA_COLUMNS: (DraftColumn & { aliases: string[] })[] = [
  { id: "employeeId", header: EMPLOYEE_ID_HEADER, aliases: ["Interne ID", "Interne Mitarbeiter-ID", "Mitarbeiter ID"] },
  { id: "status", header: STATUS_HEADER, aliases: ["Mitarbeiterstatus"] },
  { id: "payFrom", header: PAY_FROM_HEADER, aliases: ["Gültig ab", "Gehalt gültig ab", "Wirksam ab", "Änderung gültig ab"] },
];
const EXTRA_BY_KEY = new Map(EXTRA_COLUMNS.flatMap((c) => [c.header, ...c.aliases].map((n) => [normalizeKey(n), c] as const)));
export const matchEmployeeHeader = (h: string): DraftColumn | undefined => EXTRA_BY_KEY.get(normalizeKey(h)) ?? matchColumn(h);
export const RUN_COLUMNS: Record<RunKind, DraftColumn[]> = {
  EMPLOYEES: [...EXTRA_COLUMNS.map(({ id, header }) => ({ id, header })), ...EMPLOYEE_CSV_COLUMNS.map((c) => ({ id: c.id, header: c.header }))],
  INSURERS: INSURER_CSV_COLUMNS.map((c) => ({ id: c.id, header: c.header })),
};

const PERSON_KEYS = ["lastName", "personnelNumber", "taxId", "svNumber", "employeeId"];
/** Welche Daten enthält die Tabelle? `null` = weder Mitarbeiter noch Krankenkassen */
export function tableKind(header: string[]): RunKind | null {
  if (header.some((h) => ["abrechnungsnummer", "auszahlung", "gesamtkostenarbeitgeber"].includes(normalizeKey(h)))) return null;
  const e = header.map(matchEmployeeHeader).filter(Boolean).map((c) => c!.id), i = header.map(matchInsurerColumn).filter(Boolean).map((c) => c!.id);
  if (e.some((id) => PERSON_KEYS.includes(id))) return "EMPLOYEES";
  if ((i.includes("name") || i.includes("betriebsnummer")) && i.some((id) => ["additionalRate", "u1Rate", "u2Rate", "ik"].includes(id))) return "INSURERS";
  return null;
}

export interface TableRun { sheet?: string; kind: RunKind; rows: RunRow[]; ignoredColumns: string[]; notes: string[] }
export interface TabularResult { format: RunFormat; tables: TableRun[]; notes: string[] }

const NO_HEADER = "Keine passenden Spaltenüberschriften gefunden. Die Tabelle braucht eine Kopfzeile, z. B. mit Nachname und Vorname (Mitarbeiter) oder Krankenkasse und Zusatzbeitrag (Krankenkassen). Am einfachsten geht es mit der Importvorlage.";

export function isTabular(name: string, bytes: Uint8Array): boolean {
  return /\.(csv|txt|tsv|xlsx|xlsm|xls|json)$/i.test(name) || isXlsx(bytes) || isXls(bytes);
}

/** Liest eine Tabellen-Datei. Wirft UserError mit verständlicher Meldung, wenn nichts verwertbar ist. */
export function readTabular(name: string, bytes: Uint8Array): TabularResult {
  try {
    if (isXls(bytes) || isXlsx(bytes) || /\.xls[xm]?$/i.test(name)) {
      const sheets = readXlsx(bytes);
      const own = new Set(DATASETS.filter((d) => d.key !== "employees" && d.key !== "insurers").map((d) => d.title));
      const notes: string[] = [];
      const tables = sheets.flatMap((s) => {
        if (!s.rows.length || (own.has(s.name) && sheets.length > 1)) return [];
        const t = sheetToTable(s, (h) => !!matchEmployeeHeader(h) || !!matchInsurerColumn(h));
        const run = t ? toRun(t) : null;
        if (!run) {
          if (sheets.length > 1) notes.push(`Tabellenblatt »${s.name}« enthält keine Mitarbeiter- oder Krankenkassendaten und wurde übersprungen.`);
          return [];
        }
        return [{ ...run, sheet: sheets.length > 1 ? s.name : undefined }];
      });
      if (!tables.length) throw new UserError(NO_HEADER);
      return { format: "XLSX", tables, notes };
    }
    if (/\.json$/i.test(name)) return { format: "JSON", tables: [need(toRun(jsonTable(bytes)))], notes: [] };
    return { format: "CSV", tables: [need(toRun(parseCsv(bytes)))], notes: [] };
  } catch (e) {
    if (e instanceof CsvError) throw new UserError(e.message);
    throw e;
  }
}
function need(t: TableRun | null): TableRun {
  if (!t) throw new UserError(NO_HEADER);
  return t;
}

function toRun(csv: ParsedCsv): TableRun | null {
  const kind = tableKind(csv.header);
  if (!kind) return null;
  const match = kind === "EMPLOYEES" ? matchEmployeeHeader : (h: string) => matchInsurerColumn(h);
  const seen = new Map<string, string>();
  for (const h of csv.header) {
    const c = h ? match(h) : undefined;
    if (c && seen.has(c.id)) throw new UserError(`Die Spalten »${seen.get(c.id)}« und »${h}« meinen dasselbe Feld (${c.header}). Bitte eine davon löschen.`);
    if (c) seen.set(c.id, h);
  }
  const { rows, ignoredColumns } = rowsFromCsv(csv, match);
  const filled = rows.filter((r) => Object.keys(r.values).length);
  if (!filled.length) throw new UserError("Die Datei enthält nur die Kopfzeile, aber keine Daten.");
  const wide = csv.rows.filter((r) => r.cells.slice(csv.header.length).some((c) => c.trim() !== ""));
  return {
    kind, ignoredColumns, rows: filled.map(({ line, values }) => ({ line, values, include: true })),
    notes: wide.length ? [`Zeile ${wide.map((r) => r.line).slice(0, 5).join(", ")}: mehr Werte als Spalten – vermutlich steht ein Trennzeichen in einem Wert ohne Anführungszeichen. Bitte die Zeile genau prüfen.`] : [],
  };
}

/** JSON-Liste von Datensätzen mit denselben Bezeichnungen wie die Spalten */
function jsonTable(bytes: Uint8Array): ParsedCsv {
  let raw: unknown;
  try { raw = JSON.parse(new TextDecoder("utf-8").decode(bytes)); } catch { throw new UserError("Die JSON-Datei ist beschädigt."); }
  const list = Array.isArray(raw) ? raw : raw && typeof raw === "object" ? Object.values(raw).find((v) => Array.isArray(v) && v.length && typeof v[0] === "object") : null;
  if (!Array.isArray(list) || !list.length || list.some((r) => !r || typeof r !== "object" || Array.isArray(r))) throw new UserError("Die JSON-Datei enthält keine Liste von Datensätzen.");
  const header = [...new Set(list.flatMap((r) => Object.keys(r as object)))];
  const text = (v: unknown) => (v === null || v === undefined || typeof v === "object" ? "" : typeof v === "boolean" ? (v ? "ja" : "nein") : typeof v === "number" ? v.toLocaleString("de-DE", { useGrouping: false, maximumFractionDigits: 10 }) : String(v));
  return { delimiter: ";", encoding: "utf-8", header, rows: list.map((r, i) => ({ line: i + 1, cells: header.map((h) => text((r as Record<string, unknown>)[h])) })) };
}

export interface FileInfo { name: string; size: number; sha256: string; file?: string | null }
const emptyCounts = (recognized = 0): RunCounts => ({ recognized, created: 0, updated: 0, skipped: 0, failed: 0 });

export function newRun(f: FileInfo, o: Partial<ImportRun> & Pick<ImportRun, "kind" | "format" | "user">): ImportRun {
  const rows = o.rows ?? [];
  return {
    id: newId("imp"), fileName: f.name, file: f.file ?? null, sha256: f.sha256, size: f.size, at: new Date().toISOString(), status: "EINGELESEN",
    documentId: null, notes: [], ignoredColumns: [], error: null, validFrom: "", ...o, rows, counts: emptyCounts(rows.length),
  };
}

/** Importvorschlag aus einem ausgelesenen Dokument (oder null, wenn nichts zu übernehmen ist). */
export function runFromReading(store: Store, r: DocumentReading, f: FileInfo, o: { user: string; format: "PDF" | "BILD"; documentId: string; ocr: boolean }): ImportRun | null {
  if (!r.records.length) return null;
  const rows: RunRow[] = rowsFromRecognition(r.records).map(({ line, values, hints }) => ({ line, values, hints, include: true, ...(r.person?.sure && r.runKind === "EMPLOYEES" ? { target: r.person.employeeId, assumed: true, ...(r.person.named ? { named: r.person.named } : {}) } : {}) }));
  const run = newRun(f, { kind: r.runKind, format: o.format, user: o.user, documentId: o.documentId, ocr: o.ocr, notes: r.notes, validFrom: r.validFrom ?? "", rows });
  // Ist im Dokument nichts Neues gegenüber der Personalakte, braucht es keinen Vorgang
  if (r.person?.sure && r.runKind === "EMPLOYEES" && planRun(store, run).rows.every((x) => x.state === "unveraendert")) return null;
  return run;
}

/** Frühere Importe bzw. Dokumente mit genau demselben Inhalt */
export function findDuplicates(store: Store, sha256: string) {
  return { runs: store.imports.filter((r) => r.sha256 === sha256), documents: store.documents.filter((d) => d.sha256 === sha256) };
}

// ---------------------------------------------------------------------------
// Abgleich mit dem Bestand
// ---------------------------------------------------------------------------

/**
 * neu = in der Akte bisher leer · geaendert = wird überschrieben · widerspruch = Kernangabe weicht ab,
 * Entscheidung nötig (bis dahin bleibt der bisherige Wert) · pruefen = unsicher gelesen, noch nicht
 * übernommen · unlesbar = nicht verwertbar
 */
export type FieldState = "gleich" | "neu" | "geaendert" | "widerspruch" | "pruefen" | "unlesbar";
export interface FieldView {
  id: string; header: string; group: string;
  /** Wert aus der Datei bzw. Vorschlag */
  value: string;
  /** Bisheriger Wert der Personalakte */
  current: string;
  state: FieldState;
  /** Wird bei der Übernahme geschrieben */
  taken: boolean;
  message?: string;
  source?: string;
}
export type RowState = "neu" | "geaendert" | "unveraendert" | "pruefen" | "fehler" | "uebernommen";
export interface RowView {
  row: RunRow;
  state: RowState;
  label: string;
  /** Zugeordnete Personalakte bzw. Krankenkasse */
  existingId: string | null;
  matchedBy: string;
  /** Mögliche vorhandene Personen (Rückfrage „dieselbe Person?“) */
  candidates: string[];
  question: string | null;
  fields: FieldView[];
  missing: MissingField[];
  errors: string[];
  warnings: string[];
  validFrom: string;
  /** Kann übernommen werden */
  ready: boolean;
}
export interface RunView {
  rows: RowView[];
  counts: Record<RowState, number>;
  newInsurers: InsurerData[];
  /** Nur intern für die Übernahme */
  data: Map<number, EmployeeMasterData>;
}

/** Kernangaben zur Person: Abweichungen werden nie ohne Entscheidung überschrieben */
const CONFLICT_FIELDS = new Set(["personnelNumber", "firstName", "lastName", "birthDate", "taxId", "svNumber", "entryDate"]);
const COLUMN = new Map(EMPLOYEE_CSV_COLUMNS.map((c) => [c.id, c]));

function parsed(row: RunRow, id: string): string {
  const raw = row.values[id];
  if (!raw) return "";
  const r = COLUMN.get(id)?.parse(raw);
  return r?.ok && r.value !== null && r.value !== undefined ? String(r.value) : "";
}
function sameText(id: string, a: string, b: string): boolean {
  if (normalizeKey(a) === normalizeKey(b)) return true;
  const x = COLUMN.get(id)?.parse(a), y = COLUMN.get(id)?.parse(b);
  return !!x?.ok && !!y?.ok && typeof x.value !== "object" && x.value === y.value;
}
const nameKey = (last: string, first: string) => `${normalizeKey(last)}|${normalizeKey(first)}`;

/**
 * Liegt ein Dokument in einer Personalakte, nennt aber erkennbar jemand anderen? Dann wird nichts
 * vorgeschlagen, bis die Person feststeht – sonst gelangten Anschrift oder Gehalt in die falsche Akte.
 */
function otherPerson(store: Store, row: RunRow, e: Employee): Pick<Identity, "doubt" | "candidates"> | null {
  const v = (id: string) => parsed(row, id) || parsed({ ...row, values: { [id]: row.hints?.[id]?.value ?? "" } }, id);
  const last = v("lastName"), first = v("firstName"), born = v("birthDate"), tax = v("taxId"), svn = v("svNumber");
  const owner = store.employees.find((x) => x.id !== e.id && (x.id === row.named || (!!tax && x.tax.taxId === tax) || (!!svn && x.sv.svNumber === svn)));
  const differs = [!!last && normalizeKey(last) !== normalizeKey(e.lastName), !!first && normalizeKey(first) !== normalizeKey(e.firstName), !!born && !!e.birthDate && born !== e.birthDate, !!tax && !!e.tax.taxId && tax !== e.tax.taxId, !!svn && !!e.sv.svNumber && svn !== e.sv.svNumber];
  if (!owner && differs.filter(Boolean).length < 2) return null;
  const same = owner ?? store.employees.find((x) => x.id !== e.id && !!last && nameKey(x.lastName, x.firstName) === nameKey(last, first) && (!born || !x.birthDate || x.birthDate === born));
  const named = [[last, first].filter(Boolean).join(", "), born && `geboren am ${formatDate(born)}`].filter(Boolean).join(", ") || (same ? employeeName(same) : "eine andere Person");
  return { doubt: `Das Dokument liegt bei ${employeeName(e)}, nennt aber ${named}. Zu wem gehören die Angaben?`, candidates: [...(same ? [same.id] : []), e.id] };
}

interface Identity { id: string | null; via: string; doubt: string | null; candidates: string[] }
/** Sucht die Personalakte zu einer Zeile. Im Zweifel wird gefragt statt doppelt angelegt. */
function identify(store: Store, row: RunRow): Identity {
  const none: Identity = { id: null, via: "", doubt: null, candidates: [] };
  if (row.target !== undefined) {
    if (row.target === null) return none;
    const e = store.employees.find((x) => x.id === row.target);
    if (!e) return { ...none, doubt: "Die zugeordnete Personalakte gibt es nicht mehr. Bitte neu zuordnen." };
    const stranger = row.assumed ? otherPerson(store, row, e) : null;
    return stranger ? { ...none, ...stranger } : { ...none, id: e.id, via: "Zuordnung" };
  }
  const v = (id: string) => parsed(row, id);
  const last = v("lastName"), first = v("firstName"), born = v("birthDate"), pnr = v("personnelNumber");
  const all = store.employees;
  const text = (e: Employee) => `${employeeName(e)} (Personalnummer ${e.personnelNumber})`;
  const byId = row.values.employeeId ? all.find((e) => e.id === row.values.employeeId) : undefined;
  const byTax = v("taxId") ? all.find((e) => e.tax.taxId === v("taxId")) : undefined;
  const bySv = v("svNumber") ? all.find((e) => e.sv.svNumber === v("svNumber")) : undefined;
  const byPnr = pnr ? all.find((e) => e.personnelNumber === pnr) : undefined;
  const hit = byId ?? byTax ?? bySv ?? byPnr;
  if (hit) {
    const via = byId ? "Mitarbeiter-ID" : byTax ? "Steuer-ID" : bySv ? "SV-Nummer" : "Personalnummer";
    const other = [byTax, bySv, byPnr].find((e) => e && e.id !== hit.id);
    if (other) return { id: null, via, doubt: `Die Kennzeichen passen zu zwei Personen: ${text(hit)} (${via}) und ${text(other)}. Bitte die richtige wählen.`, candidates: [hit.id, other.id] };
    const nameDiffers = !!last && normalizeKey(last) !== normalizeKey(hit.lastName), firstDiffers = !!first && normalizeKey(first) !== normalizeKey(hit.firstName), bornDiffers = !!born && !!hit.birthDate && born !== hit.birthDate;
    const points = Number(nameDiffers) + Number(firstDiffers) + Number(bornDiffers);
    if (points >= 2 || (!byId && !byTax && !bySv && points >= 1)) return { id: null, via, doubt: `Die ${via} gehört zu ${text(hit)}, aber ${[nameDiffers || firstDiffers ? "der Name" : "", bornDiffers ? "das Geburtsdatum" : ""].filter(Boolean).join(" und ")} weicht ab. Ist es dieselbe Person?`, candidates: [hit.id] };
    return { ...none, id: hit.id, via };
  }
  if (!last) return none;
  const same = all.filter((e) => nameKey(e.lastName, e.firstName) === nameKey(last, first));
  const exact = same.filter((e) => born && e.birthDate === born);
  if (exact.length === 1) {
    const conflict = (v("taxId") && exact[0]!.tax.taxId) || (v("svNumber") && exact[0]!.sv.svNumber);
    if (!conflict) return { ...none, id: exact[0]!.id, via: "Name und Geburtsdatum" };
    return { ...none, doubt: `Name und Geburtsdatum stimmen mit ${text(exact[0]!)} überein, die Steuer-ID oder SV-Nummer weicht aber ab. Ist es dieselbe Person?`, candidates: exact.map((e) => e.id) };
  }
  const maybe = same.filter((e) => !born || !e.birthDate);
  if (maybe.length) return { ...none, doubt: `Es gibt bereits ${maybe.map(text).join(" und ")}. Ist es dieselbe Person?`, candidates: maybe.map((e) => e.id) };
  const close = born ? all.filter((e) => e.birthDate === born && (normalizeKey(e.lastName) === normalizeKey(last) || (first && normalizeKey(e.firstName) === normalizeKey(first)))) : [];
  if (close.length) return { ...none, doubt: `Mögliche Dublette: ${close.map(text).join(" und ")} hat dasselbe Geburtsdatum und einen ähnlichen Namen. Ist es dieselbe Person?`, candidates: close.map((e) => e.id) };
  return none;
}

export function planRun(store: Store, run: ImportRun, today = localToday()): RunView {
  return run.kind === "EMPLOYEES" ? planEmployees(store, run, today) : planInsurers(store, run, today);
}

function planEmployees(store: Store, run: ImportRun, today: string): RunView {
  const open = run.rows.filter((r) => !r.result);
  const who = new Map(open.map((r) => [r.line, identify(store, r)]));

  // Doppelte neue Personen innerhalb der Datei
  const firstLine = new Map<string, number>();
  for (const r of open) {
    const x = who.get(r.line)!;
    if (x.id || x.doubt || r.target === null) continue;
    const keys = [parsed(r, "taxId") && `t${parsed(r, "taxId")}`, parsed(r, "svNumber") && `s${parsed(r, "svNumber")}`, parsed(r, "lastName") && `n${nameKey(parsed(r, "lastName"), parsed(r, "firstName"))}${parsed(r, "birthDate")}`].filter(Boolean) as string[];
    const line = keys.map((k) => firstLine.get(k)).find((l) => l !== undefined);
    if (line !== undefined) x.doubt = `Zeile ${line} beschreibt offenbar dieselbe Person. Diese Zeile nur übernehmen, wenn es eine andere Person ist.`;
    for (const k of keys) if (!firstLine.has(k)) firstLine.set(k, r.line);
  }

  // Beginn der Gültigkeit je Zeile: Angabe in der Datei → Vorgabe des Vorgangs → nach der letzten Abrechnung
  const from = new Map<number, string>();
  const fromNote = new Map<number, string>();
  for (const r of open) {
    const id = who.get(r.line)!.id;
    if (!id) continue;
    const settled = defaultValidFrom(store, id);
    const d = r.values.payFrom ? parseGermanDate(r.values.payFrom) : null;
    const wanted = (d?.ok ? d.value : "") || run.validFrom || "";
    if (wanted && settled && wanted < settled) {
      from.set(r.line, settled);
      fromNote.set(r.line, `Änderungen gelten ab ${formatDate(settled)}, weil bis dahin bereits abgerechnet ist.`);
    } else from.set(r.line, wanted || settled);
  }
  const base = new Map(open.filter((r) => who.get(r.line)!.id).map((r) => {
    const e = store.employees.find((x) => x.id === who.get(r.line)!.id)!;
    return [r.line, { ...masterOnly(asOf(e, from.get(r.line) || today)), id: e.id, archived: e.archived }] as const;
  }));
  const people = store.employees.map((e) => [...base.values()].find((b) => b.id === e.id) ?? masterOnly(e));

  const dropped = new Map<number, Map<string, string>>(open.map((r) => [r.line, new Map<string, string>()]));
  const assigned = new Map(open.map((r) => [r.line, who.get(r.line)!.id]));
  const compute = (skip: (r: RunRow, id: string) => boolean) => planEmployeeImport(
    draftAsCsv(open.map((r) => ({ line: r.line, include: true, confirmed: true, values: Object.fromEntries(Object.entries(r.values).filter(([id, v]) => v && COLUMN.has(id) && !dropped.get(r.line)!.has(id) && !skip(r, id))) })), EMPLOYEE_CSV_COLUMNS),
    { employees: people, insurers: store.insurers, defaultFederalState: store.company?.federalState ?? "", carryOverYear: Number(today.slice(0, 4)), today: new Date(`${today}T12:00:00Z`), assigned, allowMissing: true },
  );
  // 1. Durchgang: alle Werte (Vergleich). Unbrauchbare Einzelwerte werden ausgelassen, der Rest bleibt nutzbar.
  let full = compute(() => false);
  for (let i = 0; i < 4 && full.rows.some((p) => p.fieldErrors.some((f) => run.rows.find((r) => r.line === p.line)?.values[f.id])); i++) {
    for (const p of full.rows) for (const f of p.fieldErrors) if (run.rows.find((r) => r.line === p.line)?.values[f.id]) dropped.get(p.line)!.set(f.id, f.message);
    full = compute(() => false);
  }
  const changed = new Map(full.rows.map((p) => [p.line, new Map(p.changedFields.map((c) => [c.id, c]))]));
  const isConflict = (line: number, id: string) => CONFLICT_FIELDS.has(id) && !!changed.get(line)?.get(id)?.from;
  const keep = (r: RunRow, id: string) => r.decisions?.[id] === "keep" || (isConflict(r.line, id) && r.decisions?.[id] !== "take");
  // 2. Durchgang: nur, was tatsächlich übernommen wird
  const final = compute(keep);

  const data = new Map<number, EmployeeMasterData>();
  const rows = run.rows.map((row): RowView => {
    if (row.result) return doneRow(row);
    const x = who.get(row.line)!, p = final.rows.find((r) => r.line === row.line)!, all = changed.get(row.line)!;
    const current = base.get(row.line);
    const fields: FieldView[] = [];
    for (const c of EMPLOYEE_CSV_COLUMNS) {
      const raw = row.values[c.id] ?? "", hint = row.hints?.[c.id];
      const now = current ? fieldText(store, current, c.id, Number(today.slice(0, 4))) : "";
      const common = { id: c.id, header: c.header, group: c.group, current: now, source: hint?.source };
      if (!raw) {
        // Vorschlag, der dem gespeicherten Wert entspricht, braucht keine Prüfung
        const equal = hint && hint.state !== "ungueltig" && now !== "" && sameText(c.id, hint.value, now);
        if (hint && hint.state !== "sicher" && !equal && row.decisions?.[c.id] !== "keep") fields.push({ ...common, value: hint.value, state: hint.state === "ungueltig" ? "unlesbar" : "pruefen", taken: false, message: hint.reason });
        continue;
      }
      const error = dropped.get(row.line)!.get(c.id);
      if (error) { fields.push({ ...common, value: raw, state: "unlesbar", taken: false, message: error }); continue; }
      const change: FieldChange | undefined = all.get(c.id);
      if (!current) fields.push({ ...common, value: raw, state: "neu", taken: row.decisions?.[c.id] !== "keep" });
      else if (!change) fields.push({ ...common, value: raw, state: "gleich", taken: false });
      else fields.push({ ...common, value: change.to || raw, current: change.from, state: !change.from ? "neu" : CONFLICT_FIELDS.has(c.id) ? "widerspruch" : "geaendert", taken: !keep(row, c.id) });
    }
    const errors = [...p.errors];
    if (x.doubt) errors.unshift(x.doubt);
    if (p.data) data.set(row.line, p.data);
    const changes = p.changedFields.length > 0;
    const proposals = fields.some((f) => f.state === "pruefen");
    // Name nur als Vorschlag erkannt: prüfen statt Fehler
    const unnamed = p.errors.length > 0 && p.errors.every((m) => /^(Vor|Nach)name fehlt/.test(m)) && fields.some((f) => f.state === "pruefen" && (f.id === "firstName" || f.id === "lastName"));
    const state: RowState = x.doubt || unnamed ? "pruefen" : p.errors.length ? "fehler" : !x.id ? "neu" : changes ? "geaendert" : proposals ? "pruefen" : "unveraendert";
    // Solange die Person offen ist, wäre der Hinweis auf eine neue Personalnummer irreführend
    const warnings = p.warnings.filter((w) => !x.doubt || !/wird automatisch vergeben/.test(w));
    if (changes && fromNote.has(row.line)) warnings.unshift(fromNote.get(row.line)!);
    return {
      row, state, label: rowLabel(row, current), existingId: x.id, matchedBy: x.via, candidates: x.candidates, question: x.doubt, fields, missing: p.missing,
      errors: state === "pruefen" ? [] : errors, warnings, validFrom: from.get(row.line) ?? "", ready: !x.doubt && !!p.data && (state === "neu" || state === "geaendert"),
    };
  });
  const usedInsurers = new Set(rows.filter((r) => r.ready && r.row.include).map((r) => data.get(r.row.line)?.sv.insurerId));
  return { rows, data, counts: countStates(rows), newInsurers: final.newInsurers.filter((i) => usedInsurers.has(i.id)) };
}

function rowLabel(row: RunRow, current?: { lastName: string; firstName: string }): string {
  const v = (id: string) => row.values[id] || (row.hints?.[id]?.state !== "ungueltig" ? row.hints?.[id]?.value : "") || "";
  return current ? employeeName(current) : [v("lastName"), v("firstName")].filter(Boolean).join(", ") || (v("personnelNumber") ? `Personalnummer ${v("personnelNumber")}` : `Zeile ${row.line}`);
}
function doneRow(row: RunRow): RowView {
  return { row, state: "uebernommen", label: row.result!.label, existingId: row.result!.entityId, matchedBy: "", candidates: [], question: null, fields: [], missing: [], errors: [], warnings: [], validFrom: "", ready: false };
}
const countStates = (rows: RowView[]) => rows.reduce((c, r) => ({ ...c, [r.state]: c[r.state] + 1 }), { neu: 0, geaendert: 0, unveraendert: 0, pruefen: 0, fehler: 0, uebernommen: 0 } as Record<RowState, number>);

function planInsurers(store: Store, run: ImportRun, today: string): RunView {
  const open = run.rows.filter((r) => !r.result);
  const plan = planInsurerImport(
    draftAsCsv(open.map((r) => ({ line: r.line, include: true, confirmed: true, values: Object.fromEntries(Object.entries(r.values).filter(([id]) => r.decisions?.[id] !== "keep")) })), RUN_COLUMNS.INSURERS),
    { insurers: store.insurers.map(toInsurerRecord), today },
  );
  if (plan.fileErrors.length && open.length) throw new UserError(plan.fileErrors[0]!);
  const rows = run.rows.map((row): RowView => {
    if (row.result) return doneRow(row);
    const p = plan.rows.find((r) => r.line === row.line)!;
    const existing = store.insurers.find((i) => i.id === p.existingId);
    const rates = existing ? currentRates(existing, today) : null;
    const fields: FieldView[] = [];
    for (const c of INSURER_CSV_COLUMNS) {
      const raw = row.values[c.id] ?? "", hint = row.hints?.[c.id];
      const stored = existing ? (rates && c.id in rates ? (rates as unknown as Record<string, unknown>)[c.id] : (existing as unknown as Record<string, unknown>)[c.id]) : null;
      const current = stored === null || stored === undefined || (existing?.incomplete && ["additionalRate", "u1Rate", "u2Rate"].includes(c.id)) ? "" : typeof stored === "number" ? stored.toLocaleString("de-DE", { useGrouping: false }) : String(stored);
      const common = { id: c.id, header: c.header, group: "Krankenkasse", current, source: hint?.source };
      if (!raw) {
        if (hint && hint.state !== "sicher" && row.decisions?.[c.id] !== "keep") fields.push({ ...common, value: hint.value, state: hint.state === "ungueltig" ? "unlesbar" : "pruefen", taken: false, message: hint.reason });
        continue;
      }
      const change = p.changedFields.find((x) => x.id === c.id);
      const taken = row.decisions?.[c.id] !== "keep";
      fields.push({ ...common, value: raw, state: !existing ? "neu" : !taken ? "geaendert" : change ? (current ? "geaendert" : "neu") : "gleich", taken: taken && (!existing || !!change) });
    }
    // Eine Kasse ohne Sätze ist mit gelieferten Sätzen in jedem Fall eine Ergänzung
    const completes = !!existing?.incomplete && !!row.values.additionalRate && p.action === "unchanged";
    const state: RowState = p.errors.length ? "fehler" : p.action === "new" ? "neu" : p.action === "update" || completes ? "geaendert" : "unveraendert";
    return { row, state, label: p.label, existingId: p.existingId, matchedBy: "", candidates: [], question: null, fields, missing: [], errors: p.errors, warnings: p.warnings, validFrom: "", ready: state === "neu" || state === "geaendert" };
  });
  return { rows, counts: countStates(rows), newInsurers: [], data: new Map() };
}

// ---------------------------------------------------------------------------
// Übernehmen
// ---------------------------------------------------------------------------

/** Fingerabdruck einer Personalakte bzw. Kasse, unabhängig davon, welcher Stand heute gilt und wie leere Angaben gespeichert sind */
function stateHash(x: Employee | Insurer): string {
  if (!("employment" in x)) return fingerprint(canonical(x));
  const { employment, tax, sv, periods, vacationEntitlement, vacationCarryOver, ...rest } = x;
  void employment; void tax; void sv; void periods; void vacationEntitlement;
  const carry = Object.fromEntries(Object.entries(vacationCarryOver ?? {}).filter(([, days]) => days));
  return fingerprint([canonical(rest), canonical(carry), ...(["employment", "tax", "sv"] as const).map((b) => blockPeriods(x, b).map((p) => canonical(p)))]);
}
/** Fingerabdruck, wie ihn Importe bis Version 1.1 gespeichert haben */
function oldStateHash(x: Employee | Insurer): string {
  if (!("employment" in x)) return fingerprint(x);
  const { employment, tax, sv, periods, ...rest } = x;
  void employment; void tax; void sv; void periods;
  return fingerprint([rest, blockPeriods(x, "employment"), blockPeriods(x, "tax"), blockPeriods(x, "sv")]);
}

export interface ApplySummary { created: number; updated: number; skipped: number; open: number; newInsurers: string[] }

/**
 * Übernimmt die gewählten Zeilen (`lines`, sonst alle angehakten). Läuft vollständig oder gar nicht:
 * der Aufrufer arbeitet auf einer Kopie des Bestands und speichert sie erst danach.
 */
export function applyRun(store: Store, run: ImportRun, meta: ChangeMeta, lines?: number[]): ApplySummary {
  const today = meta.today ?? localToday();
  const m: ChangeMeta = { ...meta, source: "IMPORT", importId: run.id, documentId: run.documentId ?? null, at: meta.at ?? new Date().toISOString() };
  const view = planRun(store, run, today);
  const chosen = view.rows.filter((r) => !r.row.result && (lines ? lines.includes(r.row.line) : r.row.include));
  const newInsurers: string[] = [];
  if (run.kind === "EMPLOYEES") applyEmployees(store, view, chosen, m, newInsurers);
  else applyInsurers(store, chosen, m, today);
  // Unveränderte Zeilen sind erledigt, sobald sie ausgewählt waren
  for (const r of chosen) if (r.state === "unveraendert") r.row.result = { action: "unverändert", entityId: r.existingId!, label: r.label, at: m.at!, fields: [] };
  if (run.documentId) linkDocument(store, run, m);
  finishRun(store, run, m);
  // Nur das Ergebnis dieser Übernahme (die Historie zählt den gesamten Vorgang)
  const done = (action: string) => chosen.filter((r) => r.row.result?.action === action).length;
  return { created: done("neu"), updated: done("aktualisiert"), skipped: done("unverändert"), open: run.rows.filter((r) => !r.result).length, newInsurers };
}

function applyEmployees(store: Store, view: RunView, chosen: RowView[], m: ChangeMeta, newInsurers: string[]): void {
  const insurerIds = new Map<string, string>();
  for (const draft of view.newInsurers) {
    if (!chosen.some((r) => r.ready && view.data.get(r.row.line)?.sv.insurerId === draft.id)) continue;
    const saved = saveInsurer(store, { ...draft, id: "" } as Insurer, m);
    insurerIds.set(draft.id, saved.id);
    newInsurers.push(saved.name);
  }
  for (const r of chosen) {
    if (!r.ready) continue;
    const data = structuredClone(view.data.get(r.row.line)!);
    if (data.sv.insurerId && insurerIds.has(data.sv.insurerId)) data.sv.insurerId = insurerIds.get(data.sv.insurerId)!;
    const fields = r.fields.filter((f) => f.taken).map((f) => f.header);
    if (r.existingId) {
      const e = store.employees.find((x) => x.id === r.existingId)!;
      const before = structuredClone(e);
      updateEmployee(store, e.id, data, m, { validFrom: r.validFrom });
      r.row.result = { action: "aktualisiert", entityId: e.id, label: employeeName(e), at: m.at!, fields, before, afterHash: stateHash(e) };
    } else {
      const e = createEmployee(store, data, m);
      if (/^archiv/i.test(r.row.values.status ?? "")) setArchived(store, [e.id], true, m);
      r.row.result = { action: "neu", entityId: e.id, label: employeeName(e), at: m.at!, fields, before: null, afterHash: stateHash(e) };
    }
  }
}

function applyInsurers(store: Store, chosen: RowView[], m: ChangeMeta, today: string): void {
  for (const r of chosen) {
    if (!r.ready) continue;
    // Zeilen derselben Kasse bauen aufeinander auf – deshalb je Zeile gegen den aktuellen Stand rechnen
    const p = planInsurerImport(draftAsCsv([{ line: r.row.line, include: true, confirmed: true, values: Object.fromEntries(Object.entries(r.row.values).filter(([id]) => r.row.decisions?.[id] !== "keep")) }], RUN_COLUMNS.INSURERS), { insurers: store.insurers.map(toInsurerRecord), today }).rows[0]!;
    if (p.errors.length) throw new UserError(`${p.label}: ${p.errors[0]}`);
    const existing = store.insurers.find((i) => i.id === p.existingId);
    const before = existing ? structuredClone(existing) : null;
    const { base = {}, period = null } = p.data ?? {};
    const next: Insurer = existing ? structuredClone(existing) : { id: "", name: "", additionalRate: 0, u1Rate: 0, u2Rate: 0 };
    for (const [k, v] of Object.entries(base)) (next as unknown as Record<string, unknown>)[k] = v ?? undefined;
    if (period) next.rates = [...(next.rates ?? []).filter((x) => x.validFrom !== period.validFrom), period].sort((a, b) => a.validFrom.localeCompare(b.validFrom));
    if (next.incomplete && r.row.values.additionalRate && r.row.values.u1Rate && r.row.values.u2Rate) {
      delete next.incomplete;
      if (period) Object.assign(next, { additionalRate: period.additionalRate, u1Rate: period.u1Rate, u2Rate: period.u2Rate });
    }
    const saved = saveInsurer(store, next, m);
    r.row.result = { action: existing ? "aktualisiert" : "neu", entityId: saved.id, label: saved.name, at: m.at!, fields: r.fields.filter((f) => f.taken).map((f) => f.header), before, afterHash: stateHash(saved) };
  }
}

/** Das Originaldokument gehört nach der Übernahme zur Personalakte bzw. Krankenkasse. */
function linkDocument(store: Store, run: ImportRun, m: ChangeMeta): void {
  const doc = store.documents.find((d) => d.id === run.documentId);
  const id = run.rows.find((r) => r.result)?.result!.entityId;
  if (!doc || !id) return;
  if (run.kind === "EMPLOYEES" && doc.employeeId !== id) assignDocument(store, doc.id, { employeeId: id }, m);
  if (run.kind === "INSURERS" && doc.insurerId !== id) assignDocument(store, doc.id, { insurerId: id }, m);
}

export function countRun(run: ImportRun, view?: RunView | null): RunCounts {
  const done = run.rows.filter((r) => r.result);
  const open = view?.rows.filter((r) => !r.row.result) ?? [];
  const closed = run.status === "UEBERNOMMEN" || run.status === "VERWORFEN" || run.status === "TEILWEISE";
  return {
    recognized: run.rows.length,
    created: done.filter((r) => r.result!.action === "neu").length,
    updated: done.filter((r) => r.result!.action === "aktualisiert").length,
    skipped: done.filter((r) => r.result!.action === "unverändert").length + (closed ? open.filter((r) => r.state !== "fehler" && r.state !== "pruefen").length : 0),
    failed: open.filter((r) => r.state === "fehler" || r.state === "pruefen").length,
  };
}

/** Zahlen und Status nach einer Übernahme bzw. nach dem Bearbeiten einer Zeile */
export function finishRun(store: Store, run: ImportRun, m: ChangeMeta): void {
  const done = run.rows.filter((r) => r.result).length;
  if (done) {
    run.status = done === run.rows.length ? "UEBERNOMMEN" : "TEILWEISE";
    run.appliedAt = m.at ?? new Date().toISOString();
  }
  run.counts = countRun(run, planRun(store, run, m.today));
  if (done) log(store, m, { entity: "import", entityId: run.id, label: run.fileName, field: "status", header: "Import", from: "", to: `${run.counts.created} neu, ${run.counts.updated} aktualisiert, ${run.rows.length - done} offen` });
}

/** Vorgang abschließen: offene Zeilen werden nicht mehr übernommen. */
export function closeRun(store: Store, run: ImportRun, meta: ChangeMeta): void {
  const done = run.rows.some((r) => r.result);
  if (run.status === "FEHLERHAFT") throw new UserError("Ein fehlerhafter Import kann nur gelöscht werden.");
  run.counts = countRun({ ...run, status: "TEILWEISE" }, planRun(store, run, meta.today));
  run.status = done ? "UEBERNOMMEN" : "VERWORFEN";
  log(store, meta, { entity: "import", entityId: run.id, label: run.fileName, field: "status", header: "Import", from: "", to: done ? "abgeschlossen – offene Zeilen verworfen" : "verworfen" });
}

/**
 * Übernommene Zeilen zurücknehmen. Wurde ein Datensatz seither geändert oder abgerechnet, bleibt er
 * unverändert und wird gemeldet.
 */
export function revertRun(store: Store, run: ImportRun, meta: ChangeMeta): { reverted: number; kept: string[] } {
  const kept: string[] = [];
  let reverted = 0;
  const list: (Employee | Insurer)[] = run.kind === "EMPLOYEES" ? store.employees : store.insurers;
  for (const row of [...run.rows].reverse()) {
    const r = row.result;
    if (!r || r.reverted) continue;
    if (r.action === "unverändert") { delete row.result; continue; }
    const k = list.findIndex((x) => x.id === r.entityId);
    if (k < 0) { delete row.result; continue; }
    const used = run.kind === "EMPLOYEES" ? store.payslips.some((p) => p.employeeId === r.entityId && p.status !== "ENTWURF" && (p.finalizedAt ?? "") > r.at) : r.action === "neu" && store.employees.some((e) => e.sv.insurerId === r.entityId);
    if ((stateHash(list[k]!) !== r.afterHash && oldStateHash(list[k]!) !== r.afterHash) || used) { kept.push(r.label); continue; }
    if (r.action === "neu") {
      // Das eingelesene Original bleibt erhalten und ist wieder „nicht zugeordnet“
      const doc = store.documents.find((d) => d.id === run.documentId);
      if (doc?.employeeId === r.entityId) assignDocument(store, doc.id, { employeeId: null }, meta);
      if (doc?.insurerId === r.entityId) assignDocument(store, doc.id, { insurerId: null }, meta);
      if (run.kind === "EMPLOYEES") deleteEmployees(store, [r.entityId], meta);
      else deleteInsurers(store, [r.entityId], meta);
    } else {
      list[k] = structuredClone(r.before!);
      log(store, meta, { entity: run.kind === "EMPLOYEES" ? "employee" : "insurer", entityId: r.entityId, employeeId: run.kind === "EMPLOYEES" ? r.entityId : null, label: r.label, field: "*", header: "Import rückgängig", from: r.fields.join(", "), to: "Stand vor dem Import wiederhergestellt" });
    }
    delete row.result;
    row.include = false;
    reverted++;
  }
  run.status = run.rows.some((r) => r.result) ? "TEILWEISE" : "IN_PRUEFUNG";
  run.counts = countRun(run, planRun(store, run, meta.today));
  return { reverted, kept };
}

// ---------------------------------------------------------------------------
// Vorschau bearbeiten
// ---------------------------------------------------------------------------

/** Eine Entscheidung des Anwenders in der Vorschau */
export type RunEdit =
  | { type: "include"; line: number; on: boolean }
  | { type: "includeAll"; on: boolean }
  | { type: "validFrom"; value: string }
  /** Zuordnung: „auto“ erkennen, „neu“ anlegen oder Kennung der Personalakte */
  | { type: "target"; line: number; value: string }
  | { type: "cell"; line: number; field: string; value: string }
  | { type: "take"; line: number; field: string; on: boolean };

export function editRun(store: Store, run: ImportRun, edit: RunEdit, today = localToday()): void {
  if (run.status === "UEBERNOMMEN" || run.status === "VERWORFEN" || run.status === "FEHLERHAFT") throw new UserError("Dieser Import ist bereits abgeschlossen.");
  if (edit.type === "includeAll") for (const r of run.rows) { if (!r.result) r.include = edit.on; }
  else if (edit.type === "validFrom") {
    if (edit.value && !isIsoDate(edit.value)) throw new UserError("Bitte ein gültiges Datum angeben.");
    run.validFrom = edit.value;
  } else {
    const row = run.rows.find((r) => r.line === edit.line);
    if (!row || row.result) throw new UserError("Diese Zeile ist bereits übernommen.");
    if (edit.type === "include") row.include = edit.on;
    else if (edit.type === "target") {
      delete row.assumed;
      if (edit.value === "auto") delete row.target;
      else if (edit.value === "neu") row.target = null;
      else if (store.employees.some((e) => e.id === edit.value)) row.target = edit.value;
      else throw new UserError("Die Personalakte gibt es nicht mehr.");
    } else {
      if (!RUN_COLUMNS[run.kind].some((c) => c.id === edit.field)) throw new UserError("Unbekannte Angabe.");
      if (edit.type === "cell") {
        const v = edit.value.trim();
        if (v) row.values[edit.field] = v; else delete row.values[edit.field];
        // Von Hand eingetragen heißt geprüft: gilt als Entscheidung für diesen Wert
        if (row.hints) delete row.hints[edit.field];
        row.decisions = { ...row.decisions, [edit.field]: "take" };
      } else {
        // Unsicher gelesenen Wert bestätigen
        const hint = row.hints?.[edit.field];
        if (edit.on && hint?.state === "pruefen" && !row.values[edit.field]) row.values[edit.field] = hint.value;
        row.decisions = { ...row.decisions, [edit.field]: edit.on ? "take" : "keep" };
      }
    }
  }
  run.counts = countRun(run, planRun(store, run, today));
}
