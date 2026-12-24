/**
 * Gemeinsames Datenmodell der Server- und der Artefakt-Version („Bestand“).
 *
 * Die Server-Version baut den Bestand aus der Datenbank auf und schreibt Änderungen als Zeilen
 * zurück (`src/server/records/*`); die Artefakt-Version speichert ihn als Datei (daten.json).
 *
 * Grundsatz: eine zentrale Mitarbeiterakte. Dokumente, Importvorgänge, Verlauf, Abwesenheiten und
 * Abrechnungen verweisen über die unveränderliche Mitarbeiter-ID darauf. Abgeschlossene
 * Abrechnungen tragen ihre eigene Momentaufnahme und werden durch nichts hier verändert.
 */
import type { PayItem, PayrollResult, TimeInput } from "@/lib/payroll/engine/types";
import type { PayslipTemplateInput } from "@/lib/pdf/payslip-template";
import type { EmployeeMasterData, InsurerData, StoredEmployee } from "@/lib/import/employee-master";
import type { InsurerRatePeriod, InsurerRecord } from "@/lib/import/insurer-csv";
import type { Recognized } from "@/lib/import/recognize";
import { UserError } from "@/lib/errors";
import type { CompanySnapshot, MasterSnapshot } from "./snapshot";

export { UserError };

export interface Company {
  name: string; legalForm?: string; managingDirector?: string; street?: string; zip?: string; city?: string; federalState: string;
  taxNumber?: string; betriebsnummer?: string; taxOffice?: string; phone?: string; email?: string;
  iban?: string; bic?: string; bankName?: string; u1Participation: boolean; logoId?: string | null;
}

// ---------------------------------------------------------------------------
// Krankenkasse
// ---------------------------------------------------------------------------

export interface Insurer extends InsurerData {
  ik?: string | null;
  note?: string | null;
  generalRate?: number | null;
  insolvencyRate?: number | null;
  u1Reimbursement?: number | null;
  /** Beitragssätze mit Gültigkeitszeitraum; ohne passenden Zeitraum gelten die Grundwerte */
  rates?: InsurerRatePeriod[];
  /** Wird nicht mehr zur Auswahl angeboten (Server-Version) */
  inactive?: boolean;
}

/** Form, mit der der gemeinsame Krankenkassen-Import arbeitet. */
export function toInsurerRecord(i: Insurer): InsurerRecord {
  return {
    id: i.id, name: i.name, betriebsnummer: i.betriebsnummer || null, ik: i.ik ?? null, note: i.note ?? null,
    additionalRate: i.additionalRate, u1Rate: i.u1Rate, u2Rate: i.u2Rate, generalRate: i.generalRate ?? null,
    insolvencyRate: i.insolvencyRate ?? null, u1Reimbursement: i.u1Reimbursement ?? null, rates: i.rates ?? [],
  };
}

// ---------------------------------------------------------------------------
// Mitarbeiter mit Gültigkeitszeiträumen
// ---------------------------------------------------------------------------

export type Employment = EmployeeMasterData["employment"];
export type TaxData = EmployeeMasterData["tax"];
export type SvData = EmployeeMasterData["sv"];
export type BlockName = "employment" | "tax" | "sv";
export interface Period<T> { validFrom: string; value: T }

/**
 * Personalakte. `employment`, `tax` und `sv` enthalten immer den heute gültigen Stand. Gibt es mehrere
 * Stände (Gehaltserhöhung, neue Steuerklasse, Kassenwechsel), stehen sie vollständig in `periods`.
 */
export interface Employee extends StoredEmployee {
  periods?: { employment?: Period<Employment>[]; tax?: Period<TaxData>[]; sv?: Period<SvData>[] };
  createdAt?: string;
  /** Interne Notiz */
  note?: string;
  /** Abweichender Urlaubsanspruch je Kalenderjahr (Server-Version: festgelegt oder anteilig bei Ein-/Austritt) */
  vacationEntitlement?: Record<string, number>;
}

// ---------------------------------------------------------------------------
// Abrechnung
// ---------------------------------------------------------------------------

export type PayslipStatus = "ENTWURF" | "ABGESCHLOSSEN" | "KORRIGIERT";
export interface Payslip {
  id: string; employeeId: string; year: number; month: number; version: number; status: PayslipStatus;
  supersedesId?: string | null; correctionReason?: string | null;
  input: { time: TimeInput; manualItems: PayItem[] };
  result?: PayrollResult | null; master?: MasterSnapshot | null; company?: CompanySnapshot | null; masterHash?: string | null;
  engineVersion?: string; calculatedAt?: string | null; finalizedAt?: string | null; pdfFile?: string | null; pdfSha256?: string | null;
  /** Beim Abschließen eingefrorene PDF-Vorlage (ältere Abrechnungen: keine = Standardvorlage) */
  template?: PayslipTemplateInput | null;
  /** Beim Abschließen eingefrorener Urlaubsstand (gilt auch, wenn die Personalakte später gelöscht wird) */
  vacation?: VacationSummary | null;
  /** Verwendete Jahresparameter (nur Server; reist im Sicherungspaket mit) */
  parameters?: unknown;
}
export interface VacationSummary { carryOver: number; entitlement: number; takenInMonth: number; taken: number; remaining: number }

// ---------------------------------------------------------------------------
// Dokumente, Abwesenheiten
// ---------------------------------------------------------------------------

export const DOCUMENT_KINDS = {
  FRAGEBOGEN: "Stammdatenfragebogen",
  ARBEITSVERTRAG: "Arbeitsvertrag",
  GEHALT: "Gehaltsänderung",
  STEUER: "Steuerbescheinigung",
  SV: "Sozialversicherungsnachweis",
  KRANKENKASSE: "Krankenkassenschreiben",
  SONSTIGES: "Sonstiges",
} as const;
export type DocumentKind = keyof typeof DOCUMENT_KINDS;

export interface DocumentEntry {
  id: string;
  /** Ursprünglicher Dateiname */
  name: string;
  /** Ablage relativ zum Datenordner, mit „/“ */
  file: string;
  mime: string;
  size: number;
  sha256: string;
  kind: DocumentKind;
  employeeId: string | null;
  insurerId: string | null;
  importId: string | null;
  uploadedAt: string;
  user: string;
  /** Vorschlag, zu wem das Dokument gehört (noch nicht bestätigt) */
  suggestion?: { employeeId: string; reason: string } | null;
  ocr?: boolean;
}

export const ABSENCE_TYPES = { URLAUB: "Urlaub", SONDERURLAUB: "Sonderurlaub", KRANK: "Krankheit", SONSTIGES: "Sonstige Fehlzeit" } as const;
export type AbsenceType = keyof typeof ABSENCE_TYPES;
export interface Absence { id: string; employeeId: string; type: AbsenceType; from: string; to: string; days: number; note?: string }

// ---------------------------------------------------------------------------
// Importvorgänge
// ---------------------------------------------------------------------------

export type RunKind = "EMPLOYEES" | "INSURERS";
export type RunFormat = "CSV" | "XLSX" | "PDF" | "JSON" | "BILD";
export const RUN_STATUS = {
  EINGELESEN: "Eingelesen",
  IN_PRUEFUNG: "In Prüfung",
  UEBERNOMMEN: "Übernommen",
  TEILWEISE: "Teilweise übernommen",
  VERWORFEN: "Verworfen",
  FEHLERHAFT: "Fehlerhaft",
} as const;
export type RunStatus = keyof typeof RUN_STATUS;

export interface RunRowResult {
  action: "neu" | "aktualisiert" | "unverändert";
  /** Mitarbeiter bzw. Krankenkasse */
  entityId: string;
  label: string;
  at: string;
  /** Felder, die übernommen wurden (Anzeige „was wurde geändert“) */
  fields: string[];
  /** Zustand vor der Übernahme und Fingerabdruck danach (für „Import rückgängig machen“) */
  before?: Employee | Insurer | null;
  afterHash?: string;
  reverted?: boolean;
}

export interface RunRow {
  line: number;
  /** Werte je Spalte in der Schreibweise der Datei bzw. nach Bearbeitung */
  values: Record<string, string>;
  include: boolean;
  /** Fundstellen der PDF-Erkennung */
  hints?: Record<string, Recognized>;
  /** Zuordnung durch den Anwender: Personalakte, `null` = ausdrücklich neu anlegen, fehlt = automatisch */
  target?: string | null;
  /** `target` stammt aus dem Ablageort bzw. der Texterkennung, nicht aus einer Entscheidung zu dieser Zeile */
  assumed?: boolean;
  /** Im Dokument erkannte Personalakte, wenn es in einer anderen abgelegt wurde */
  named?: string;
  /** Entscheidung je Feld bei Abweichungen */
  decisions?: Record<string, "take" | "keep">;
  result?: RunRowResult;
}

export interface RunCounts { recognized: number; created: number; updated: number; skipped: number; failed: number }

export interface ImportRun {
  id: string;
  fileName: string;
  /** Tabellenblatt bei Excel-Dateien mit mehreren Tabellen */
  sheet?: string;
  /** Abgelegte Originaldatei (relativ zum Datenordner); bei Dokumenten steht sie im Dokument */
  file?: string | null;
  sha256: string;
  size: number;
  at: string;
  user: string;
  kind: RunKind;
  format: RunFormat;
  status: RunStatus;
  documentId?: string | null;
  ocr?: boolean;
  notes: string[];
  ignoredColumns: string[];
  error?: string | null;
  /** Beginn der Gültigkeit geänderter Vergütungs-, Steuer- und SV-Angaben (leer = Vorgabe je Mitarbeiter) */
  validFrom?: string;
  rows: RunRow[];
  counts: RunCounts;
  appliedAt?: string | null;
}

// ---------------------------------------------------------------------------
// Verlauf und Papierkorb
// ---------------------------------------------------------------------------

export type EntityType = "employee" | "insurer" | "company" | "document" | "import" | "payslip" | "absence";
export type ChangeSource = "MANUELL" | "IMPORT" | "SYSTEM";

export interface HistoryEntry {
  id: string;
  at: string;
  user: string;
  entity: EntityType;
  entityId: string;
  /** Zugehörige Personalakte (damit z. B. Dokumente und Abwesenheiten dort erscheinen) */
  employeeId?: string | null;
  label: string;
  /** Spaltenkennung bzw. "*" für den ganzen Datensatz */
  field: string;
  header: string;
  from: string;
  to: string;
  source: ChangeSource;
  importId?: string | null;
  documentId?: string | null;
  validFrom?: string | null;
}

/** Wer/woher einer Änderung */
export interface ChangeMeta {
  user: string;
  source: ChangeSource;
  importId?: string | null;
  documentId?: string | null;
  /** Zeitpunkt (Vorgabe: jetzt) */
  at?: string;
  /** Heute, JJJJ-MM-TT (Ortszeit) */
  today?: string;
}

export interface TrashItem {
  id: string;
  type: "employee" | "insurer" | "document" | "import" | "payslip" | "absence";
  label: string;
  detail: string;
  deletedAt: string;
  user: string;
  /** Alles, was mit dem Datensatz entfernt wurde und beim Wiederherstellen zurückkehrt */
  bundle: {
    employee?: Employee; insurer?: Insurer; documents?: DocumentEntry[]; run?: ImportRun; payslips?: Payslip[]; absences?: Absence[];
    /** Krankenkasse: Personalakten (und Gültigkeitsbeginn), die ihr zugeordnet waren */
    insurerLinks?: { employeeId: string; validFrom: string | null }[];
  };
}

// ---------------------------------------------------------------------------
// Datei
// ---------------------------------------------------------------------------

export const FORMAT_VERSION = 2;

export interface Store {
  format: "sectron-lohn-artefakt"; formatVersion: number; savedAt: string | null;
  company: Company | null; logos: Record<string, string>; insurers: Insurer[]; employees: Employee[]; payslips: Payslip[];
  /** Bearbeitete PDF-Vorlage für Entwürfe und neue Abschlüsse (null = Standardvorlage) */
  template?: PayslipTemplateInput | null;
  documents: DocumentEntry[];
  absences: Absence[];
  imports: ImportRun[];
  history: HistoryEntry[];
  trash: TrashItem[];
}

export function emptyStore(): Store {
  return {
    format: "sectron-lohn-artefakt", formatVersion: FORMAT_VERSION, savedAt: null, company: null, logos: {}, insurers: [], employees: [], payslips: [], template: null,
    documents: [], absences: [], imports: [], history: [], trash: [],
  };
}

/** Prüft eine geladene Datei auf das erwartete Format und hebt ältere Stände auf die aktuelle Version. */
export function parseStore(raw: unknown): Store {
  const s = raw as Partial<Store> | null;
  if (!s || s.format !== "sectron-lohn-artefakt" || !Array.isArray(s.employees) || !Array.isArray(s.payslips) || !Array.isArray(s.insurers)) {
    throw new UserError("Die Datei ist keine Datensicherung dieser Lohnabrechnung.");
  }
  if ((s.formatVersion ?? 1) > FORMAT_VERSION) {
    throw new UserError("Die Daten wurden mit einer neueren Version des Programms gespeichert. Bitte die App aktualisieren (Strg+R).");
  }
  const list = <T>(v: T[] | undefined): T[] => (Array.isArray(v) ? v : []);
  return {
    ...emptyStore(), ...s, formatVersion: FORMAT_VERSION, logos: s.logos ?? {},
    documents: list(s.documents), absences: list(s.absences), imports: list(s.imports), history: list(s.history), trash: list(s.trash),
  } as Store;
}

// ---------------------------------------------------------------------------
// Kleine Helfer
// ---------------------------------------------------------------------------

let counter = 0;
export function newId(prefix: string): string {
  counter = (counter + 1) % 46656;
  return `${prefix}-${Date.now().toString(36)}${counter.toString(36).padStart(3, "0")}${Math.random().toString(36).slice(2, 6)}`;
}

export function isoDate(year: number, month: number, day: number): string {
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}
export const lastDayOfMonth = (year: number, month: number) => new Date(Date.UTC(year, month, 0)).getUTCDate();
export const monthStart = (year: number, month: number) => isoDate(year, month, 1);
export const monthEnd = (year: number, month: number) => isoDate(year, month, lastDayOfMonth(year, month));
export function localToday(d = new Date()): string {
  return isoDate(d.getFullYear(), d.getMonth() + 1, d.getDate());
}
export const formatDate = (iso: string | null | undefined) => (iso ? `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}` : "");

/** Kurzer Fingerabdruck eines Werts (Änderungserkennung, kein kryptografischer Schutz). */
export function fingerprint(value: unknown): string {
  const s = JSON.stringify(value);
  let h1 = 0x811c9dc5, h2 = 0x01000193;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 16777619);
    h2 = Math.imul(h2 ^ c, 2246822519);
  }
  return (h1 >>> 0).toString(16).padStart(8, "0") + (h2 >>> 0).toString(16).padStart(8, "0");
}

export const employeeName = (e: { lastName: string; firstName: string }) => [e.lastName, e.firstName].filter(Boolean).join(", ") || "(ohne Name)";

/** Name zu einer Abrechnung – auch wenn die Personalakte gelöscht wurde (aus der Momentaufnahme). */
export function payslipPerson(store: Store, p: Payslip): { name: string; personnelNumber: string; exists: boolean } {
  const e = store.employees.find((x) => x.id === p.employeeId);
  const m = p.status === "ENTWURF" ? e ?? p.master?.employee : p.master?.employee ?? e;
  return { name: m ? employeeName(m) : "(gelöschte Personalakte)", personnelNumber: m?.personnelNumber ?? "", exists: !!e };
}

/** Abrechnungsnummer, z. B. 2026-03-1001-1 (Jahr, Monat, Personalnummer, Version) */
export function payslipNumber(store: Store, p: Payslip): string {
  return `${p.year}-${String(p.month).padStart(2, "0")}-${payslipPerson(store, p).personnelNumber}-${p.version}`;
}

export type EmployeeState = "aktiv" | "ausgeschieden" | "archiviert";
export function employeeState(e: Employee, today = localToday()): EmployeeState {
  if (e.archived) return "archiviert";
  return e.exitDate && e.exitDate < today ? "ausgeschieden" : "aktiv";
}
