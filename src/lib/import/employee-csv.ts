/**
 * CSV-Import und -Export der Mitarbeiter-Stammdaten.
 *
 * - Eine Datei kann einen oder viele Mitarbeiter enthalten (eine Zeile je Mitarbeiter).
 * - Spalten werden über ihre Überschrift erkannt (Groß-/Kleinschreibung, Umlaute, Sonderzeichen
 *   egal; übliche Bezeichnungen wie „Steuer-IdNr“, „Versicherungsnummer“, „Bruttogehalt“ werden
 *   zugeordnet). Unbekannte Spalten werden gemeldet und ignoriert.
 * - Zuordnung zu vorhandenen Personalakten: Personalnummer → Steuer-ID → Versicherungsnummer →
 *   Name + Geburtsdatum. Gefunden = Aktualisierung (nur gefüllte Zellen werden übernommen),
 *   sonst Neuanlage.
 * - Jede Zeile wird mit denselben Regeln wie das Formular geprüft (`validateEmployeeMasterData`).
 *   Fehlerhafte Zeilen werden nicht übernommen; Unsicheres wird als Warnung angezeigt –
 *   nichts wird still „irgendwie“ übernommen.
 *
 * Ablauf: `planEmployeeImport` (Vorschau, ändert nichts) → Anwender prüft → `applyEmployeeImport`.
 */
import { parseCsv, parseCsvText, toCsv, type CsvEncoding, type ParsedCsv } from "./csv";
import {
  applyEmploymentTypeDefaults, missingMasterData, newEmployeeDefaults, validateEmployeeMasterData, isIsoDate,
  type EmployeeMasterData, type InsurerData, type MissingField, type StoredEmployee,
} from "./employee-master";
import { AV_KEYS, DENOMINATIONS, EMPLOYMENT_TYPES, KV_KEYS, PERSON_GROUPS, PV_KEYS, RV_KEYS, type EmploymentType } from "@/lib/payroll/sv-keys";
import { FEDERAL_STATES } from "@/lib/payroll/params/types";
import { isValidSvNumber } from "@/lib/validation/identifiers";

// ---------------------------------------------------------------------------
// Werte lesen (deutsche Schreibweisen)
// ---------------------------------------------------------------------------

type Parsed<T> = { ok: true; value: T; note?: string } | { ok: false; error: string };
const ok = <T>(value: T, note?: string): Parsed<T> => ({ ok: true, value, note });
const fail = (error: string): Parsed<never> => ({ ok: false, error });

/** Vereinheitlicht Überschriften und Auswahlwerte: klein, Umlaute ausgeschrieben, nur Buchstaben/Ziffern. */
export function normalizeKey(s: string): string {
  return s
    .toLowerCase()
    .replace(/\(.*?\)/g, " ")
    .replace(/\bin\s*(%|€|eur|euro|prozent)/g, " ")
    .replace(/\b(eur|euro)\b/g, " ")
    .replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss")
    .replace(/[^a-z0-9]/g, "");
}

/** Zahl aus „4.200,00“, „4200,5“, „38.5“, „2,9 %“, „1.500 €“. Mehrdeutiges („1,234.56“) wird abgelehnt. */
export function parseGermanNumber(raw: string): number | undefined {
  let t = raw.replace(/[\s\u00a0€%]/g, "").replace(/(eur|euro)$/i, "");
  if (t === "") return undefined;
  if (t.includes(",")) {
    if (!/^-?(\d{1,3}(\.\d{3})+|\d+)(,\d+)?$/.test(t)) return NaN;
    t = t.replace(/\./g, "").replace(",", ".");
  } else if (/^-?[1-9]\d{0,2}(\.\d{3})+$/.test(t)) {
    t = t.replace(/\./g, ""); // Tausenderpunkte: „4.200“ = 4200
  } else if (!/^-?\d+(\.\d+)?$/.test(t)) {
    return NaN;
  }
  return Number(t);
}

/** Datum aus TT.MM.JJJJ, T.M.JJ oder JJJJ-MM-TT (auch mit „00:00“ aus Excel) → JJJJ-MM-TT. */
export function parseGermanDate(raw: string, today = new Date()): Parsed<string> {
  const s = raw.trim().replace(/\s+0?0:00(:00)?$/, "");
  let y: number, m: number, d: number;
  let note: string | undefined;
  let mm: RegExpExecArray | null;
  if ((mm = /^(\d{1,2})\.(\d{1,2})\.(\d{4}|\d{2})$/.exec(s))) {
    d = Number(mm[1]); m = Number(mm[2]); y = Number(mm[3]);
    if (mm[3]!.length === 2) {
      const century = 2000 + y <= today.getFullYear() + 1 ? 2000 : 1900;
      y += century;
      note = `zweistellige Jahreszahl als ${y} gelesen`;
    }
  } else if ((mm = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s))) {
    y = Number(mm[1]); m = Number(mm[2]); d = Number(mm[3]);
  } else if (/^\d{1,2}\/\d{1,2}\/\d{2,4}$/.test(s)) {
    return fail(`»${raw}« ist mehrdeutig (Monat/Tag) – bitte als TT.MM.JJJJ angeben.`);
  } else {
    return fail(`»${raw}« ist kein Datum (TT.MM.JJJJ).`);
  }
  const iso = `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  if (!isIsoDate(iso)) return fail(`»${raw}« ist kein gültiges Kalenderdatum.`);
  return ok(iso, note);
}

function parseBool(raw: string): Parsed<boolean> {
  const k = normalizeKey(raw);
  if (["ja", "j", "x", "1", "true", "wahr", "yes", "y"].includes(k)) return ok(true);
  if (["nein", "n", "0", "false", "falsch", "no", ""].includes(k) || raw.trim() === "-") return ok(false);
  return fail(`»${raw}« – bitte ja oder nein.`);
}

const text = (max: number) => (raw: string): Parsed<string> => (raw.length > max ? fail(`höchstens ${max} Zeichen.`) : ok(raw));
const num = (min: number, max: number, int = false) => (raw: string): Parsed<number> => {
  const n = parseGermanNumber(raw);
  if (n === undefined || !Number.isFinite(n)) return fail(`»${raw}« ist keine Zahl.`);
  if (n < min || n > max) return fail(`${fmtNum(n)} liegt nicht zwischen ${fmtNum(min)} und ${fmtNum(max)}.`);
  if (int && !Number.isInteger(n)) return fail(`»${raw}« – bitte eine ganze Zahl.`);
  return ok(n);
};
const date = (raw: string) => parseGermanDate(raw);

function parseSalutation(raw: string): Parsed<string> {
  const k = normalizeKey(raw);
  if (["herr", "hr", "herrn"].includes(k)) return ok("Herr");
  if (["frau", "fr"].includes(k)) return ok("Frau");
  if (["divers", "div", "d"].includes(k)) return ok("Divers");
  return fail(`»${raw}« – erlaubt: Herr, Frau, divers.`);
}

export function parseEmploymentType(raw: string): Parsed<EmploymentType> {
  const k = normalizeKey(raw);
  const upper = raw.trim().toUpperCase();
  if (upper in EMPLOYMENT_TYPES) return ok(upper as EmploymentType);
  if (k.includes("kurzfrist")) return ok("KURZFRISTIG");
  if (k.includes("minijob") || k.includes("gering") || /^(450|520|538|556)/.test(k)) return ok("MINIJOB");
  if (k.includes("midi") || k.includes("uebergangsbereich")) return ok("MIDIJOB");
  if (k.includes("azubi") || k.includes("auszubild") || k.includes("ausbildung")) return ok("AUSZUBILDENDER");
  if (k.includes("werkstud")) return ok("WERKSTUDENT");
  if (k.includes("aushilf")) return ok("AUSHILFE");
  if (k.includes("teilzeit")) return ok("TEILZEIT");
  if (k.includes("vollzeit")) return ok("VOLLZEIT");
  return fail(`»${raw}« – erlaubt: ${Object.values(EMPLOYMENT_TYPES).map((v) => v.split(" (")[0]).join(", ")}.`);
}

function parsePayType(raw: string): Parsed<"HOURLY" | "SALARY"> {
  const k = normalizeKey(raw);
  if (k.includes("stund") || k === "hourly") return ok("HOURLY");
  if (k.includes("gehalt") || k.includes("monat") || k === "salary" || k === "fest") return ok("SALARY");
  return fail(`»${raw}« – erlaubt: Monatsgehalt, Stundenlohn.`);
}

const DENOMINATION_WORDS: [string, string][] = [
  ["franzoesischreformiert", "fr"], ["roemischkatholisch", "rk"], ["altkatholisch", "ak"], ["evangelischlutherisch", "lt"],
  ["evangelischreformiert", "rf"], ["katholisch", "rk"], ["kath", "rk"], ["evangelisch", "ev"], ["evang", "ev"], ["lutherisch", "lt"],
  ["reformiert", "rf"], ["israelitisch", "is"], ["juedisch", "jd"], ["freireligioes", "fa"],
];
function parseDenomination(raw: string): Parsed<string> {
  const k = normalizeKey(raw);
  if (["", "keine", "kein", "ohne", "nein", "0", "konfessionslos", "vd"].includes(k) || /^-+$/.test(raw.trim())) return ok("--");
  if (k in DENOMINATIONS) return ok(k);
  const hit = DENOMINATION_WORDS.find(([w]) => k === w);
  if (hit) return ok(hit[1]);
  return fail(`»${raw}« – erlaubt: keine, ${Object.keys(DENOMINATIONS).filter((d) => d !== "--").join(", ")} (oder ausgeschrieben, z. B. evangelisch).`);
}

const STATE_ALIASES: Record<string, string> = { nrw: "NW", bawue: "BW", rlp: "RP", mvp: "MV" };
function parseFederalState(raw: string): Parsed<string> {
  const upper = raw.trim().toUpperCase();
  if (upper in FEDERAL_STATES) return ok(upper);
  const k = normalizeKey(raw);
  const byName = Object.entries(FEDERAL_STATES).find(([, name]) => normalizeKey(name) === k);
  if (byName) return ok(byName[0]);
  if (STATE_ALIASES[k]) return ok(STATE_ALIASES[k]!);
  return fail(`»${raw}« – bitte Kürzel (z. B. HE) oder Name des Bundeslandes.`);
}

function parseTaxClass(raw: string): Parsed<number> {
  const k = normalizeKey(raw).replace(/^(stkl|steuerklasse)/, "");
  const roman: Record<string, number> = { i: 1, ii: 2, iii: 3, iv: 4, v: 5, vi: 6 };
  const n = /^[1-6]$/.test(k) ? Number(k) : roman[k];
  return n ? ok(n) : fail(`»${raw}« – Steuerklasse 1 bis 6.`);
}

function parsePersonGroup(raw: string): Parsed<string> {
  const m = /^\s*(\d{3})/.exec(raw);
  if (m && m[1]! in PERSON_GROUPS) return ok(m[1]!);
  return fail(`»${raw}« – erlaubt: ${Object.keys(PERSON_GROUPS).join(", ")}.`);
}

/** Beitragsgruppenschlüssel „1111“ (KV RV AV PV); von Excel entfernte führende Nullen werden ergänzt. */
function parseBgrs(raw: string): Parsed<{ kvKey: string; rvKey: string; avKey: string; pvKey: string }> {
  const digits = raw.replace(/[\s.\-/|]/g, "");
  if (!/^\d{1,4}$/.test(digits)) return fail(`»${raw}« – 4 Ziffern (KV RV AV PV), z. B. 1111.`);
  const k = digits.padStart(4, "0");
  const [kv, rv, av, pv] = k.split("") as [string, string, string, string];
  if (!(kv in KV_KEYS) || !(rv in RV_KEYS) || !(av in AV_KEYS) || !(pv in PV_KEYS)) return fail(`»${raw}« ist kein unterstützter Beitragsgruppenschlüssel.`);
  return ok({ kvKey: kv, rvKey: rv, avKey: av, pvKey: pv }, digits.length < 4 ? `führende Null ergänzt (${k})` : undefined);
}

type FlatTax = "NONE" | "MINIJOB" | "SHORT_TERM" | "YES";
function parseFlatTax(raw: string): Parsed<FlatTax> {
  const k = normalizeKey(raw);
  if (["nein", "keine", "kein", "0", "n", ""].includes(k) || raw.trim() === "-") return ok("NONE");
  if (k === "25" || k.includes("kurzfrist")) return ok("SHORT_TERM");
  if (k === "2" || k.includes("minijob") || k.includes("gering")) return ok("MINIJOB");
  if (["ja", "j", "x", "1"].includes(k)) return ok("YES");
  return fail(`»${raw}« – erlaubt: nein, 2 % (Minijob), 25 % (kurzfristig).`);
}

function parseTaxId(raw: string): Parsed<string> {
  if (/e\+/i.test(raw)) return fail(`»${raw}« wurde von Excel als Zahl gekürzt – Spalte als Text formatieren und neu exportieren.`);
  return ok(raw.replace(/[\s./-]/g, ""));
}
function parseSvNumber(raw: string): Parsed<string> {
  return ok(raw.replace(/\s+/g, "").toUpperCase());
}
function parseZip(raw: string): Parsed<string> {
  const z = raw.replace(/\s+/g, "");
  if (/^\d{4}$/.test(z)) return ok(`0${z}`, `führende Null ergänzt (0${z})`);
  return ok(z);
}
const upperNoSpace = (raw: string): Parsed<string> => ok(raw.replace(/\s+/g, "").toUpperCase());

/** Krankenkasse: Name oder „keine/privat“ (→ ohne gesetzliche Kasse) */
function parseInsurerName(raw: string): Parsed<string | null> {
  const k = normalizeKey(raw);
  if (["keine", "kein", "privat", "pkv", "ohne", "privatversichert"].includes(k) || /^-+$/.test(raw.trim())) return ok(null);
  return raw.length > 120 ? fail("höchstens 120 Zeichen.") : ok(raw);
}

// ---------------------------------------------------------------------------
// Ausgabe (Export, Anzeige von Änderungen)
// ---------------------------------------------------------------------------

export function fmtNum(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return "";
  return n.toLocaleString("de-DE", { useGrouping: false, maximumFractionDigits: 4 });
}
const fmtDate = (iso: string | null | undefined) => (iso ? `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}` : "");
const fmtBool = (b: boolean | undefined) => (b ? "ja" : "nein");

// ---------------------------------------------------------------------------
// Spalten
// ---------------------------------------------------------------------------

export type ColumnGroup = "Person" | "Beschäftigung" | "Steuer" | "Sozialversicherung" | "Krankenkasse" | "Bank";

interface FormatContext { insurer?: InsurerData; carryOverYear: number }

interface Column {
  id: string;
  header: string;
  aliases: string[];
  group: ColumnGroup;
  requiredForNew?: boolean;
  /** Format / erlaubte Werte (Hilfe in der App) */
  help: string;
  parse: (raw: string) => Parsed<unknown>;
  /** Wert der Personalakte als CSV-Text (Export, Änderungsanzeige) */
  format: (e: EmployeeMasterData, c: FormatContext) => string;
  /** Übernahme eines geprüften Werts (nicht bei Spalten mit Sonderlogik) */
  set?: (e: EmployeeMasterData, v: never) => void;
}

const col = <T>(c: Omit<Column, "parse" | "set"> & { parse: (raw: string) => Parsed<T>; set?: (e: EmployeeMasterData, v: T) => void }): Column => c as unknown as Column;

export const EMPLOYEE_CSV_COLUMNS: readonly Column[] = [
  // ------------------------------------------------------------------ Person
  col({ id: "personnelNumber", header: "Personalnummer", aliases: ["Pers.-Nr.", "PersNr", "Personal-Nr", "Personalnr", "Mitarbeiternummer", "MA-Nr", "Pers Nr"], group: "Person",
    help: "Eindeutig. Leer = wird automatisch vergeben. Vorhandene Nummer = Personalakte wird aktualisiert.", parse: text(20), format: (e) => e.personnelNumber, set: (e, v: string) => { e.personnelNumber = v; } }),
  col({ id: "salutation", header: "Anrede", aliases: [], group: "Person", help: "Herr, Frau oder divers", parse: parseSalutation, format: (e) => e.salutation ?? "", set: (e, v: string) => { e.salutation = v; } }),
  col({ id: "firstName", header: "Vorname", aliases: ["Rufname"], group: "Person", requiredForNew: true, help: "Pflicht bei Neuanlage", parse: text(100), format: (e) => e.firstName, set: (e, v: string) => { e.firstName = v; } }),
  col({ id: "lastName", header: "Nachname", aliases: ["Name", "Familienname", "Zuname"], group: "Person", requiredForNew: true, help: "Pflicht bei Neuanlage", parse: text(100), format: (e) => e.lastName, set: (e, v: string) => { e.lastName = v; } }),
  col({ id: "birthDate", header: "Geburtsdatum", aliases: ["Geb.datum", "Geb.-Datum", "Geburtstag", "Geb. am"], group: "Person", requiredForNew: true, help: "TT.MM.JJJJ – Pflicht bei Neuanlage", parse: date, format: (e) => fmtDate(e.birthDate), set: (e, v: string) => { e.birthDate = v; } }),
  col({ id: "street", header: "Straße", aliases: ["Strasse", "Straße und Hausnummer", "Straße/Hausnummer", "Straße Hausnummer", "Anschrift", "Adresse"], group: "Person", help: "Straße und Hausnummer", parse: text(120), format: (e) => e.street ?? "", set: (e, v: string) => { e.street = v; } }),
  col({ id: "zip", header: "PLZ", aliases: ["Postleitzahl"], group: "Person", help: "5 Ziffern", parse: parseZip, format: (e) => e.zip ?? "", set: (e, v: string) => { e.zip = v; } }),
  col({ id: "city", header: "Ort", aliases: ["Wohnort", "Stadt"], group: "Person", help: "", parse: text(100), format: (e) => e.city ?? "", set: (e, v: string) => { e.city = v; } }),
  col({ id: "email", header: "E-Mail", aliases: ["Email", "E-Mail-Adresse"], group: "Person", help: "", parse: (raw) => (/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(raw) && raw.length <= 200 ? ok(raw) : fail(`»${raw}« ist keine E-Mail-Adresse.`)), format: (e) => e.email ?? "", set: (e, v: string) => { e.email = v; } }),
  col({ id: "phone", header: "Telefon", aliases: ["Telefonnummer", "Mobil", "Handy"], group: "Person", help: "", parse: text(40), format: (e) => e.phone ?? "", set: (e, v: string) => { e.phone = v; } }),
  col({ id: "jobTitle", header: "Tätigkeit", aliases: ["Position", "Berufsbezeichnung", "Funktion", "Stelle", "Beruf"], group: "Person", help: "", parse: text(100), format: (e) => e.jobTitle ?? "", set: (e, v: string) => { e.jobTitle = v; } }),
  col({ id: "department", header: "Abteilung", aliases: [], group: "Person", help: "", parse: text(100), format: (e) => e.department ?? "", set: (e, v: string) => { e.department = v; } }),
  col({ id: "costCenter", header: "Kostenstelle", aliases: ["Kst", "Kst.-St."], group: "Person", help: "", parse: text(40), format: (e) => e.costCenter ?? "", set: (e, v: string) => { e.costCenter = v; } }),
  col({ id: "entryDate", header: "Eintritt", aliases: ["Eintrittsdatum", "Beschäftigungsbeginn", "Beginn", "Eintritt am"], group: "Person", requiredForNew: true, help: "TT.MM.JJJJ – Pflicht bei Neuanlage", parse: date, format: (e) => fmtDate(e.entryDate), set: (e, v: string) => { e.entryDate = v; } }),
  col({ id: "exitDate", header: "Austritt", aliases: ["Austrittsdatum", "Beschäftigungsende", "Ende", "Austritt am"], group: "Person", help: "TT.MM.JJJJ, leer = unbefristet beschäftigt", parse: date, format: (e) => fmtDate(e.exitDate), set: (e, v: string) => { e.exitDate = v; } }),
  // ------------------------------------------------------------------ Beschäftigung
  col({ id: "employmentType", header: "Beschäftigungsart", aliases: ["Beschäftigung", "Art der Beschäftigung", "Arbeitsverhältnis", "Vertragsart"], group: "Beschäftigung",
    help: "Vollzeit, Teilzeit, Minijob, Midijob, Auszubildende/r, Werkstudent/in, Aushilfe, Kurzfristig – setzt SV-Schlüssel, Personengruppe und Pauschsteuer wie im Formular vor",
    parse: parseEmploymentType, format: (e) => (EMPLOYMENT_TYPES[e.employment.employmentType as EmploymentType] ?? e.employment.employmentType).split(" (")[0]! }),
  col({ id: "payType", header: "Vergütungsart", aliases: ["Vergütung", "Entlohnung", "Entlohnungsart"], group: "Beschäftigung",
    help: "Monatsgehalt oder Stundenlohn. Leer = ergibt sich aus der gefüllten Spalte Monatsgehalt bzw. Stundenlohn", parse: parsePayType, format: (e) => (e.employment.payType === "HOURLY" ? "Stundenlohn" : "Monatsgehalt") }),
  col({ id: "monthlySalary", header: "Monatsgehalt", aliases: ["Gehalt", "Bruttogehalt", "Monatsbrutto", "Grundgehalt", "Bruttomonatsgehalt"], group: "Beschäftigung", help: "Euro brutto, z. B. 3.500,00", parse: num(0, 1_000_000), format: (e) => fmtNum(e.employment.monthlySalary), set: (e, v: number) => { e.employment.monthlySalary = v; } }),
  col({ id: "hourlyWage", header: "Stundenlohn", aliases: ["Stundensatz", "Lohn pro Stunde", "Stundenlohn brutto"], group: "Beschäftigung", help: "Euro brutto, z. B. 15,00", parse: num(0, 1000), format: (e) => fmtNum(e.employment.hourlyWage), set: (e, v: number) => { e.employment.hourlyWage = v; } }),
  col({ id: "weeklyHours", header: "Wochenstunden", aliases: ["Wochenarbeitszeit", "Arbeitszeit", "Stunden pro Woche", "Std/Woche"], group: "Beschäftigung", help: "z. B. 40 oder 19,5", parse: num(0, 80), format: (e) => fmtNum(e.employment.weeklyHours), set: (e, v: number) => { e.employment.weeklyHours = v; } }),
  col({ id: "vacationDays", header: "Urlaubstage", aliases: ["Urlaubsanspruch", "Urlaubstage pro Jahr", "Jahresurlaub", "Urlaub"], group: "Beschäftigung", help: "Anspruch pro Jahr", parse: num(0, 100), format: (e) => fmtNum(e.employment.vacationDaysPerYear), set: (e, v: number) => { e.employment.vacationDaysPerYear = v; } }),
  col({ id: "carryOver", header: "Resturlaub Vorjahr", aliases: ["Resturlaub", "Urlaub Vorjahr", "Urlaubsübertrag"], group: "Beschäftigung", help: "Tage aus dem Vorjahr, gilt für das in der App gewählte Abrechnungsjahr", parse: num(0, 100), format: (e, c) => fmtNum(e.vacationCarryOver?.[String(c.carryOverYear)]) }),
  // ------------------------------------------------------------------ Steuer
  col({ id: "taxId", header: "Steuer-ID", aliases: ["Steuer-IdNr", "Steuer-IdNr.", "Steueridentifikationsnummer", "IdNr", "Steuer ID Nr.", "Identifikationsnummer", "Steuer-Identifikationsnummer"], group: "Steuer", help: "11 Ziffern (wird geprüft)", parse: parseTaxId, format: (e) => e.tax.taxId ?? "", set: (e, v: string) => { e.tax.taxId = v; } }),
  col({ id: "taxClass", header: "Steuerklasse", aliases: ["StKl", "St.Kl.", "Lohnsteuerklasse"], group: "Steuer", help: "1 bis 6 – Pflicht bei Neuanlage (außer pauschal versteuert)", parse: parseTaxClass, format: (e) => String(e.tax.taxClass), set: (e, v: number) => { e.tax.taxClass = v; } }),
  col({ id: "factor", header: "Faktor", aliases: ["Faktorverfahren"], group: "Steuer", help: "nur Steuerklasse 4, z. B. 0,954", parse: num(0.001, 0.999), format: (e) => fmtNum(e.tax.factor), set: (e, v: number) => { e.tax.factor = v; } }),
  col({ id: "childAllowances", header: "Kinderfreibeträge", aliases: ["Kinderfreibetrag", "Kinderfreibetragszähler", "Zahl der Kinderfreibeträge", "KFB"], group: "Steuer", help: "z. B. 0, 0,5, 1", parse: num(0, 20), format: (e) => fmtNum(e.tax.childAllowances), set: (e, v: number) => { e.tax.childAllowances = v; } }),
  col({ id: "denomination", header: "Konfession", aliases: ["Religion", "Kirchensteuer", "Religionszugehörigkeit", "Kirche", "Kirchensteuermerkmal", "Konfession AN"], group: "Steuer", help: "keine, ev, rk, ak, lt, rf, fr, is, jd, fa – oder ausgeschrieben (evangelisch, römisch-katholisch …)", parse: parseDenomination, format: (e) => (e.tax.denomination === "--" ? "keine" : e.tax.denomination), set: (e, v: string) => { e.tax.denomination = v; } }),
  col({ id: "federalState", header: "Bundesland", aliases: ["Bundesland Kirchensteuer", "Land"], group: "Steuer", help: "Kürzel (HE) oder Name (Hessen); leer = Bundesland der Firma", parse: parseFederalState, format: (e) => e.tax.federalState, set: (e, v: string) => { e.tax.federalState = v; } }),
  col({ id: "monthlyAllowance", header: "Freibetrag monatlich", aliases: ["Freibetrag", "Lohnsteuerfreibetrag", "Steuerfreibetrag"], group: "Steuer", help: "Euro pro Monat", parse: num(0, 1_000_000), format: (e) => fmtNum(e.tax.monthlyAllowance), set: (e, v: number) => { e.tax.monthlyAllowance = v; } }),
  col({ id: "monthlyAddition", header: "Hinzurechnung monatlich", aliases: ["Hinzurechnung", "Hinzurechnungsbetrag"], group: "Steuer", help: "Euro pro Monat", parse: num(0, 1_000_000), format: (e) => fmtNum(e.tax.monthlyAddition), set: (e, v: number) => { e.tax.monthlyAddition = v; } }),
  col({ id: "flatTax", header: "Pauschsteuer", aliases: ["Pauschalsteuer", "Pauschalversteuerung", "Pauschale Lohnsteuer"], group: "Steuer", help: "nein, 2 % (Minijob) oder 25 % (kurzfristig); leer = passend zur Beschäftigungsart", parse: parseFlatTax,
    format: (e) => (e.tax.minijobFlatTax ? "2 %" : e.tax.shortTermFlatTax ? "25 %" : "nein") }),
  // ------------------------------------------------------------------ Sozialversicherung
  col({ id: "svNumber", header: "SV-Nummer", aliases: ["Versicherungsnummer", "Rentenversicherungsnummer", "RV-Nummer", "Sozialversicherungsnummer", "SV-Nr", "RVNR", "SV Nummer"], group: "Sozialversicherung", help: "12 Stellen, z. B. 12150485M004 (wird geprüft)", parse: parseSvNumber, format: (e) => e.sv.svNumber ?? "", set: (e, v: string) => { e.sv.svNumber = v; } }),
  col({ id: "personGroup", header: "Personengruppe", aliases: ["PGR", "Personengruppenschlüssel"], group: "Sozialversicherung", help: `3 Ziffern (${Object.keys(PERSON_GROUPS).join(", ")}); leer = passend zur Beschäftigungsart`, parse: parsePersonGroup, format: (e) => e.sv.personGroup, set: (e, v: string) => { e.sv.personGroup = v; } }),
  col({ id: "bgrs", header: "Beitragsgruppe", aliases: ["BGRS", "BGR", "Beitragsgruppenschlüssel"], group: "Sozialversicherung", help: "4 Ziffern KV RV AV PV, z. B. 1111 (Minijob 6100); leer = passend zur Beschäftigungsart", parse: parseBgrs,
    format: (e) => `${e.sv.kvKey}${e.sv.rvKey}${e.sv.avKey}${e.sv.pvKey}` }),
  col({ id: "children", header: "Kinder", aliases: ["Anzahl Kinder", "Kinder PV", "Elterneigenschaft", "Kinderzahl"], group: "Sozialversicherung", help: "Anzahl Kinder (Elterneigenschaft Pflegeversicherung)", parse: num(0, 30, true), format: (e) => fmtNum(e.sv.numberOfChildren), set: (e, v: number) => { e.sv.numberOfChildren = v; } }),
  col({ id: "childrenUnder25", header: "Kinder unter 25", aliases: ["davon unter 25", "Kinder < 25", "Kinder u25"], group: "Sozialversicherung", help: "davon jünger als 25 Jahre (Abschlag PV)", parse: num(0, 30, true), format: (e) => fmtNum(e.sv.childrenUnder25), set: (e, v: number) => { e.sv.childrenUnder25 = v; } }),
  col({ id: "midijob", header: "Übergangsbereich", aliases: ["Midijob"], group: "Sozialversicherung", help: "ja/nein; leer = passend zur Beschäftigungsart", parse: parseBool, format: (e) => fmtBool(e.sv.midijob), set: (e, v: boolean) => { e.sv.midijob = v; } }),
  col({ id: "multipleEmployment", header: "Mehrfachbeschäftigung", aliases: ["MFB", "Mehrfachbeschäftigt"], group: "Sozialversicherung", help: "ja/nein", parse: parseBool, format: (e) => fmtBool(e.sv.multipleEmployment), set: (e, v: boolean) => { e.sv.multipleEmployment = v; } }),
  col({ id: "privateKv", header: "PKV-Beitrag", aliases: ["Private KV", "PKV Beitrag monatlich", "Beitrag PKV"], group: "Sozialversicherung", help: "nur privat Versicherte, Euro pro Monat", parse: num(0, 100_000), format: (e) => fmtNum(e.sv.privateKvPremium), set: (e, v: number) => { e.sv.privateKvPremium = v; } }),
  col({ id: "privatePv", header: "PPV-Beitrag", aliases: ["Private PV", "PPV Beitrag monatlich", "Beitrag PPV"], group: "Sozialversicherung", help: "nur privat Versicherte, Euro pro Monat", parse: num(0, 100_000), format: (e) => fmtNum(e.sv.privatePvPremium), set: (e, v: number) => { e.sv.privatePvPremium = v; } }),
  col({ id: "privateBasis", header: "Basis-KV/PV-Beitrag", aliases: ["Basisbeitrag", "Basiskranken- und Pflegeversicherung"], group: "Sozialversicherung", help: "für die Lohnsteuer, Euro pro Monat", parse: num(0, 100_000), format: (e) => fmtNum(e.sv.privateBasisPremium), set: (e, v: number) => { e.sv.privateBasisPremium = v; } }),
  // ------------------------------------------------------------------ Krankenkasse
  col({ id: "insurer", header: "Krankenkasse", aliases: ["Kasse", "KK", "Krankenversicherung", "Einzugsstelle", "Name Krankenkasse"], group: "Krankenkasse", help: "Name wie unter „Krankenkassen“ angelegt; keine/privat = ohne gesetzliche Kasse", parse: parseInsurerName, format: (_e, c) => c.insurer?.name ?? "" }),
  col({ id: "insurerBnr", header: "Betriebsnummer Krankenkasse", aliases: ["BBNR Krankenkasse", "Kassen-Betriebsnummer", "Betriebsnummer KK", "Betriebsnummer Kasse"], group: "Krankenkasse", help: "8 Ziffern – optional, erkennt die Kasse eindeutig", parse: (raw) => (/^\d{8}$/.test(raw.replace(/\s/g, "")) ? ok(raw.replace(/\s/g, "")) : fail(`»${raw}« – 8 Ziffern.`)), format: (_e, c) => c.insurer?.betriebsnummer ?? "" }),
  col({ id: "insurerRate", header: "Zusatzbeitrag", aliases: ["Zusatzbeitrag %", "KV-Zusatzbeitrag", "Zusatzbeitragssatz"], group: "Krankenkasse", help: "nur nötig, wenn die Kasse noch nicht angelegt ist – dann wird sie neu angelegt (Prozent, z. B. 2,9)", parse: num(0, 10), format: (_e, c) => fmtNum(c.insurer?.additionalRate) }),
  col({ id: "insurerU1", header: "Umlage U1", aliases: ["U1", "U1-Satz", "Umlagesatz U1"], group: "Krankenkasse", help: "Prozent – nur für neu anzulegende Kassen", parse: num(0, 10), format: (_e, c) => fmtNum(c.insurer?.u1Rate) }),
  col({ id: "insurerU2", header: "Umlage U2", aliases: ["U2", "U2-Satz", "Umlagesatz U2"], group: "Krankenkasse", help: "Prozent – nur für neu anzulegende Kassen", parse: num(0, 10), format: (_e, c) => fmtNum(c.insurer?.u2Rate) }),
  // ------------------------------------------------------------------ Bank
  col({ id: "accountHolder", header: "Kontoinhaber", aliases: ["Kontoinhaberin", "Inhaber"], group: "Bank", help: "", parse: text(100), format: (e) => e.bank.accountHolder ?? "", set: (e, v: string) => { e.bank.accountHolder = v; } }),
  col({ id: "iban", header: "IBAN", aliases: ["Bankverbindung IBAN"], group: "Bank", help: "wird geprüft", parse: upperNoSpace, format: (e) => e.bank.iban ?? "", set: (e, v: string) => { e.bank.iban = v; } }),
  col({ id: "bic", header: "BIC", aliases: ["SWIFT", "SWIFT-Code", "BIC-Code"], group: "Bank", help: "", parse: upperNoSpace, format: (e) => e.bank.bic ?? "", set: (e, v: string) => { e.bank.bic = v; } }),
  col({ id: "bankName", header: "Bank", aliases: ["Kreditinstitut", "Bankname", "Geldinstitut", "Name der Bank"], group: "Bank", help: "", parse: text(100), format: (e) => e.bank.bankName ?? "", set: (e, v: string) => { e.bank.bankName = v; } }),
];

const COLUMN_BY_KEY = new Map<string, Column>();
for (const c of EMPLOYEE_CSV_COLUMNS) for (const name of [c.header, ...c.aliases]) COLUMN_BY_KEY.set(normalizeKey(name), c);
const byId = (id: string) => EMPLOYEE_CSV_COLUMNS.find((c) => c.id === id)!;

/** Spaltenüberschrift → Spalte (oder undefined, wenn unbekannt). „*“ für Pflichtfelder wird ignoriert. */
export function matchColumn(header: string): Column | undefined {
  return COLUMN_BY_KEY.get(normalizeKey(header));
}

/** Für die Hilfe in der App: Spalten mit Format und erkannten Alternativ-Bezeichnungen. */
export function employeeCsvColumnHelp() {
  return EMPLOYEE_CSV_COLUMNS.map((c) => ({ header: c.header, group: c.group, requiredForNew: !!c.requiredForNew, help: c.help, aliases: c.aliases }));
}

// ---------------------------------------------------------------------------
// Vorlage und Export
// ---------------------------------------------------------------------------

/** Beispielzeilen der Vorlage (frei erfunden); werden beim Import erkannt und nicht übernommen. */
const EXAMPLES: Record<string, string>[] = [
  {
    personnelNumber: "", salutation: "Herr", firstName: "Max", lastName: "Mustermann", birthDate: "15.04.1985", street: "Musterstraße 1", zip: "65929", city: "Frankfurt am Main",
    jobTitle: "Sachbearbeiter", department: "Verwaltung", costCenter: "100", entryDate: "01.01.2024", exitDate: "", employmentType: "Vollzeit", payType: "Monatsgehalt",
    monthlySalary: "3500,00", hourlyWage: "", weeklyHours: "40", vacationDays: "30", carryOver: "", taxId: "86095742719", taxClass: "1", factor: "", childAllowances: "0,5",
    denomination: "rk", federalState: "HE", monthlyAllowance: "", monthlyAddition: "", flatTax: "", svNumber: "12150485M004", personGroup: "", bgrs: "", children: "1",
    childrenUnder25: "1", midijob: "", multipleEmployment: "nein", privateKv: "", privatePv: "", privateBasis: "", insurer: "Muster-BKK", insurerBnr: "", insurerRate: "2,9",
    insurerU1: "1,6", insurerU2: "0,22", accountHolder: "Max Mustermann", iban: "DE89370400440532013000", bic: "COBADEFFXXX", bankName: "Musterbank",
  },
  {
    personnelNumber: "", salutation: "Frau", firstName: "Erika", lastName: "Mustermann", birthDate: "02.09.1999", street: "Beispielweg 7", zip: "65812", city: "Bad Soden am Taunus",
    jobTitle: "Aushilfe Verkauf", department: "Verkauf", costCenter: "200", entryDate: "01.03.2026", exitDate: "", employmentType: "Minijob", payType: "Stundenlohn",
    monthlySalary: "", hourlyWage: "15,00", weeklyHours: "8", vacationDays: "10", carryOver: "", taxId: "", taxClass: "", factor: "", childAllowances: "", denomination: "",
    federalState: "", monthlyAllowance: "", monthlyAddition: "", flatTax: "2 %", svNumber: "", personGroup: "", bgrs: "", children: "", childrenUnder25: "", midijob: "",
    multipleEmployment: "", privateKv: "", privatePv: "", privateBasis: "", insurer: "", insurerBnr: "", insurerRate: "", insurerU1: "", insurerU2: "", accountHolder: "Erika Mustermann",
    iban: "", bic: "", bankName: "",
  },
];
const isExampleRow = (e: EmployeeMasterData) => EXAMPLES.some((x) => x.firstName === e.firstName && x.lastName === e.lastName && parseGermanDate(x.birthDate!).ok && (parseGermanDate(x.birthDate!) as { value: string }).value === e.birthDate);

/** Leere Vorlage mit allen Spalten und zwei Beispielzeilen (Excel-tauglich: Semikolon, UTF-8 mit BOM). */
export function employeeCsvTemplate(): string {
  return toCsv([EMPLOYEE_CSV_COLUMNS.map((c) => (c.requiredForNew ? `${c.header}*` : c.header)), ...EXAMPLES.map((x) => EMPLOYEE_CSV_COLUMNS.map((c) => x[c.id] ?? ""))]);
}

/** Alle (oder ausgewählte) Personalakten als CSV – zum Bearbeiten in Excel und erneuten Einlesen. */
export function employeesToCsv(employees: StoredEmployee[], insurers: InsurerData[], o: { carryOverYear: number }): string {
  const rows = employees.map((e) => {
    const ctx: FormatContext = { insurer: insurers.find((i) => i.id === e.sv.insurerId), carryOverYear: o.carryOverYear };
    return EMPLOYEE_CSV_COLUMNS.map((c) => c.format(e, ctx));
  });
  return toCsv([EMPLOYEE_CSV_COLUMNS.map((c) => c.header), ...rows]);
}

// ---------------------------------------------------------------------------
// Import planen
// ---------------------------------------------------------------------------

export interface ImportContext {
  employees: StoredEmployee[];
  insurers: InsurerData[];
  /** Bundesland der Firma (Vorgabe für neue Personalakten) */
  defaultFederalState: string;
  /** Jahr, für das „Resturlaub Vorjahr“ gilt */
  carryOverYear: number;
  today?: Date;
  /**
   * Strenge Übernahme (Server): Beschäftigungsart und Konfession werden bei Neuanlage nicht
   * angenommen, mögliche Dubletten müssen bestätigt werden, neue Kassen brauchen U1 und U2.
   */
  strict?: boolean;
  /** Zeilen, bei denen der Anwender die Identität bzw. eine Neuanlage trotz Ähnlichkeit bestätigt hat */
  confirmedLines?: ReadonlySet<number>;
  /** Darf der Import neue Krankenkassen anlegen? (Standard: ja) */
  allowNewInsurers?: boolean;
  /** Schreibweise automatisch vergebener Personalnummern */
  personnelNumberFormat?: { start: number; pad: number };
  /**
   * Feste Zuordnung je Zeile (Auswahl des Anwenders oder Mitarbeiter-ID aus einem Export):
   * Kennung der vorhandenen Personalakte oder `null` = ausdrücklich neu anlegen.
   */
  assigned?: ReadonlyMap<number, string | null>;
  /**
   * Schrittweise Vervollständigung (Artefakt-App): fehlende Angaben verhindern die Übernahme nicht,
   * sie werden in `missing` gemeldet und nie angenommen. Eine Kasse ohne Beitragssätze wird mit dem
   * Vermerk „unvollständig“ angelegt; damit ist keine Abrechnung möglich, bis die Sätze ergänzt sind.
   */
  allowMissing?: boolean;
}

export interface FieldChange { id: string; header: string; from: string; to: string }

export type ImportAction = "new" | "update" | "unchanged" | "error";

export interface ImportRowPlan {
  line: number;
  action: ImportAction;
  /** z. B. „Mustermann, Max (1001)“ */
  label: string;
  existingId: string | null;
  /** Fertige Personalakte nach Übernahme (Krankenkasse ggf. mit vorläufiger Kennung „neu:…“) */
  data: EmployeeMasterData | null;
  /** Bei Aktualisierung: „Monatsgehalt: 3500 → 3600“ */
  changes: string[];
  /** Dieselben Änderungen strukturiert (für Protokoll und Übernahme) */
  changedFields: FieldChange[];
  /** Bei Neuanlage: Werte, die nicht aus der Datei stammen (Vorgaben) */
  defaults: { header: string; value: string }[];
  /** Zeile braucht eine ausdrückliche Bestätigung (mögliche Dublette / abweichende Kennung) */
  needsConfirmation: boolean;
  errors: string[];
  /** Dieselben Fehler, soweit sie zu einer Spalte gehören */
  fieldErrors: { id: string; message: string }[];
  /** Angaben, die in der Personalakte nach der Übernahme noch fehlen (nur bei `allowMissing`) */
  missing: MissingField[];
  warnings: string[];
}

export interface ImportPlan {
  encoding: CsvEncoding;
  delimiter: string;
  columns: { header: string; column: string | null }[];
  ignoredColumns: string[];
  /** Fehler, die die ganze Datei betreffen (dann ist nichts übernehmbar) */
  fileErrors: string[];
  rows: ImportRowPlan[];
  /** Neu anzulegende Krankenkassen (vorläufige Kennung „neu:…“) */
  newInsurers: InsurerData[];
  counts: Record<ImportAction, number>;
}

const NEW_INSURER = "neu:";

/** Feld der Gesamtprüfung → CSV-Spalte, wo die Namen abweichen (sonst gilt der letzte Namensteil) */
const FIELD_COLUMN: Record<string, string> = {
  "employment.vacationDaysPerYear": "vacationDays",
  carry: "carryOver",
  "sv.numberOfChildren": "children",
  "sv.insurerId": "insurer",
  "tax.minijobFlatTax": "flatTax",
  "tax.shortTermFlatTax": "flatTax",
  "sv.kvKey": "bgrs",
  "sv.rvKey": "bgrs",
  "sv.avKey": "bgrs",
  "sv.pvKey": "bgrs",
};

function findInsurer(insurers: InsurerData[], name: string | undefined, bnr: string | undefined): { insurer?: InsurerData; note?: string; ambiguous?: string[] } {
  if (bnr) {
    const hit = insurers.find((i) => i.betriebsnummer && i.betriebsnummer === bnr);
    if (hit) return { insurer: hit };
  }
  if (!name) return {};
  // Klammerzusätze wie „(TK)“ gehören hier zum Namen
  const norm = (s: string) => s.toLowerCase().replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss").replace(/[^a-z0-9]/g, "");
  /** Anfangsbuchstaben: „Techniker Krankenkasse“ → „tk“, „Deutsche Angestellten-Krankenkasse“ → „dak“ */
  const initials = (s: string) => s.split(/[\s\-/]+/).filter((w) => /^[A-Za-zÄÖÜäöü]/.test(w)).map((w) => norm(w)[0]).join("");
  const k = norm(name);
  const exact = insurers.find((i) => norm(i.name) === k);
  if (exact) return { insurer: exact };
  const partial = insurers.filter((i) => {
    const n = norm(i.name);
    return k.length >= 2 && (n.includes(k) || k.includes(n) || initials(i.name) === k);
  });
  if (partial.length === 1) return { insurer: partial[0], note: `Krankenkasse »${name}« als »${partial[0]!.name}« erkannt.` };
  if (partial.length > 1) return { ambiguous: partial.map((i) => i.name) };
  return {};
}

const label = (e: { lastName?: string; firstName?: string; personnelNumber?: string }) =>
  `${[e.lastName, e.firstName].filter(Boolean).join(", ") || "(ohne Name)"}${e.personnelNumber ? ` (${e.personnelNumber})` : ""}`;

function stripStored(e: StoredEmployee): EmployeeMasterData {
  const copy: Partial<StoredEmployee> = structuredClone(e);
  delete copy.id;
  delete copy.archived;
  return copy as EmployeeMasterData;
}

/**
 * Liest eine CSV-Datei und ermittelt für jede Zeile, was beim Übernehmen passieren würde.
 * Ändert keine Daten.
 */
export function planEmployeeImport(input: Uint8Array | string | ParsedCsv, ctx: ImportContext): ImportPlan {
  const csv: ParsedCsv = typeof input === "string" ? parseCsvText(input) : input instanceof Uint8Array ? parseCsv(input) : input;
  const plan: ImportPlan = {
    encoding: csv.encoding, delimiter: csv.delimiter, columns: [], ignoredColumns: [], fileErrors: [], rows: [], newInsurers: [],
    counts: { new: 0, update: 0, unchanged: 0, error: 0 },
  };

  // ---------------------------------------------------------------- Spalten zuordnen
  const indexOf = new Map<string, number>();
  csv.header.forEach((h, i) => {
    const c = h ? matchColumn(h) : undefined;
    plan.columns.push({ header: h, column: c?.id ?? null });
    if (!h) return;
    if (!c) plan.ignoredColumns.push(h);
    else if (indexOf.has(c.id)) plan.fileErrors.push(`Die Spalten »${csv.header[indexOf.get(c.id)!]}« und »${h}« meinen dasselbe Feld (${c.header}). Bitte eine davon löschen.`);
    else indexOf.set(c.id, i);
  });
  if (!indexOf.has("lastName") && !indexOf.has("personnelNumber") && !indexOf.has("taxId") && !indexOf.has("svNumber")) {
    plan.fileErrors.push("Keine Spalte zur Erkennung der Mitarbeiter gefunden (Nachname, Personalnummer, Steuer-ID oder SV-Nummer). Bitte die Vorlage verwenden – die erste Zeile muss die Spaltenüberschriften enthalten.");
  }
  if (!csv.rows.length) plan.fileErrors.push("Die Datei enthält nur die Kopfzeile, aber keine Mitarbeiter.");
  if (plan.fileErrors.length) return plan;

  // ---------------------------------------------------------------- Zeilen
  const numbers = ctx.employees.map((e) => Number(e.personnelNumber)).filter((n) => Number.isInteger(n) && n > 0);
  const format = ctx.personnelNumberFormat ?? { start: 1001, pad: 0 };
  let nextNumber = numbers.length ? Math.max(...numbers) + 1 : format.start;
  const numberText = (n: number) => String(n).padStart(format.pad, "0");
  const planned: StoredEmployee[] = []; // bereits geplante Zeilen (für Dubletten innerhalb der Datei)
  const matchedLine = new Map<string, number>(); // vorhandene Akte → erste Zeile
  const pnrLine = new Map<string, number>(); // Personalnummer → erste Zeile
  const newInsurerLine = new Map<string, { insurer: InsurerData; line: number }>();

  for (const row of csv.rows) {
    const errors: string[] = [];
    const fieldErrors: { id: string; message: string }[] = [];
    const fieldError = (id: string, message: string) => {
      errors.push(message);
      fieldErrors.push({ id, message });
    };
    const warnings: string[] = [];
    const vals = new Map<string, unknown>();
    /** Spalten, deren Wert nicht lesbar war (Folgefehler der Gesamtprüfung dazu unterdrücken) */
    const unreadable = new Set<string>();
    if (row.cells.length > csv.header.length && row.cells.slice(csv.header.length).some((c) => c !== "")) {
      errors.push(`Die Zeile hat mehr Werte (${row.cells.length}) als Spalten (${csv.header.length}) – vermutlich ein Trennzeichen „${csv.delimiter === "\t" ? "Tab" : csv.delimiter}“ in einem Wert ohne Anführungszeichen.`);
    }
    for (const [id, idx] of indexOf) {
      const raw = (row.cells[idx] ?? "").trim();
      if (raw === "") continue;
      const c = byId(id);
      const r = c.parse(raw);
      if (!r.ok) {
        fieldError(id, `${c.header}: ${r.error}`);
        unreadable.add(id);
      } else {
        vals.set(id, r.value);
        if (r.note) warnings.push(`${c.header}: ${r.note}`);
      }
    }
    const v = <T>(id: string) => vals.get(id) as T | undefined;
    const has = (id: string) => vals.has(id);

    // ------------------------------------------------ vorhandene Personalakte suchen
    const pnr = v<string>("personnelNumber");
    let existing: StoredEmployee | undefined;
    let matchedBy = "";
    const fixed = ctx.assigned?.get(row.line);
    if (fixed !== undefined) {
      existing = fixed ? ctx.employees.find((e) => e.id === fixed) : undefined;
      if (fixed && !existing) errors.push("Die zugeordnete Personalakte gibt es nicht mehr.");
    } else if (pnr) {
      existing = ctx.employees.find((e) => e.personnelNumber === pnr);
      matchedBy = "Personalnummer";
    } else if (v<string>("taxId")) {
      existing = ctx.employees.find((e) => e.tax.taxId && e.tax.taxId === v<string>("taxId"));
      matchedBy = "Steuer-ID";
    }
    if (fixed === undefined && !existing && !pnr && v<string>("svNumber")) {
      existing = ctx.employees.find((e) => e.sv.svNumber && e.sv.svNumber === v<string>("svNumber"));
      matchedBy = "Versicherungsnummer";
    }
    if (fixed === undefined && !existing && !pnr && v<string>("lastName") && v<string>("firstName") && v<string>("birthDate")) {
      existing = ctx.employees.find((e) => normalizeKey(e.lastName) === normalizeKey(v<string>("lastName")!) && normalizeKey(e.firstName) === normalizeKey(v<string>("firstName")!) && e.birthDate === v<string>("birthDate"));
      matchedBy = "Name und Geburtsdatum";
    }
    if (existing && !pnr && fixed === undefined) warnings.push(`Vorhandene Personalakte ${existing.personnelNumber} über ${matchedBy} erkannt – bitte prüfen, ob es dieselbe Person ist.`);
    if (existing && matchedLine.has(existing.id)) errors.push(`Personalakte ${existing.personnelNumber} kommt bereits in Zeile ${matchedLine.get(existing.id)} vor.`);
    else if (!existing && pnr && pnrLine.has(pnr)) errors.push(`Personalnummer ${pnr} kommt bereits in Zeile ${pnrLine.get(pnr)} vor.`);
    if (existing && !matchedLine.has(existing.id)) matchedLine.set(existing.id, row.line);
    if (pnr && !pnrLine.has(pnr)) pnrLine.set(pnr, row.line);
    if (existing?.archived) warnings.push("Die Personalakte ist archiviert; Änderungen werden übernommen, sie bleibt archiviert.");

    // ------------------------------------------------ Dubletten und abweichende Kennungen
    let needsConfirmation = false;
    const confirmed = !!ctx.confirmedLines?.has(row.line) || fixed !== undefined;
    const doubt = (message: string) => {
      if (fixed !== undefined) return void warnings.push(message);
      needsConfirmation = true;
      if (ctx.strict && !confirmed) errors.push(`${message} Bitte prüfen und die Zeile ausdrücklich bestätigen.`);
      else warnings.push(message);
    };
    const sameName = (o: StoredEmployee) => normalizeKey(o.lastName) === normalizeKey(v<string>("lastName") ?? "") && normalizeKey(o.firstName) === normalizeKey(v<string>("firstName") ?? "") && o.birthDate === v<string>("birthDate");
    if (!existing && v<string>("lastName") && v<string>("firstName") && v<string>("birthDate")) {
      const twin = [...ctx.employees, ...planned].find(sameName);
      if (twin) doubt(`Mögliche Dublette: Name und Geburtsdatum stimmen mit Personalakte ${twin.personnelNumber} überein.`);
    }
    if (existing) {
      const differs = [
        v<string>("taxId") && existing.tax.taxId && existing.tax.taxId !== v<string>("taxId") ? "Steuer-ID" : null,
        v<string>("svNumber") && existing.sv.svNumber && existing.sv.svNumber !== v<string>("svNumber") ? "Versicherungsnummer" : null,
        v<string>("birthDate") && existing.birthDate !== v<string>("birthDate") ? "Geburtsdatum" : null,
      ].filter(Boolean);
      if (differs.length) doubt(`Zur Personalakte ${existing.personnelNumber} (${existing.lastName}, ${existing.firstName}) zugeordnet, aber abweichend: ${differs.join(", ")} – möglicherweise eine andere Person.`);
    }

    // ------------------------------------------------ Personalakte zusammensetzen
    const before = existing ? stripStored(existing) : null;
    const e: EmployeeMasterData = before ? structuredClone(before) : newEmployeeDefaults({ personnelNumber: "", federalState: ctx.defaultFederalState });
    if (!before) {
      // ohne Angabe nicht raten: Wochenstunden/Urlaub nur aus der Datei
      e.employment.weeklyHours = null;
      e.employment.vacationDaysPerYear = null;
      if (ctx.allowMissing) {
        // Fehlendes offen lassen statt annehmen (0 bzw. leer = unbekannt)
        e.employment.employmentType = "";
        e.tax.taxClass = 0;
        e.tax.denomination = "";
      }
    }
    const type = v<EmploymentType>("employmentType");
    if (type && (!before || type !== before.employment.employmentType)) applyEmploymentTypeDefaults(e, type);
    for (const [id, value] of vals) {
      const c = byId(id);
      if (c.set) (c.set as (e: EmployeeMasterData, v: unknown) => void)(e, value);
    }
    if (!e.personnelNumber) {
      while ([...ctx.employees, ...planned].some((x) => x.personnelNumber === numberText(nextNumber))) nextNumber++;
      e.personnelNumber = numberText(nextNumber++);
      warnings.push(`Personalnummer ${e.personnelNumber} wird automatisch vergeben.`);
    }
    // Vergütungsart: ausdrücklich oder aus der gefüllten Betragsspalte
    const pay = v<"HOURLY" | "SALARY">("payType");
    if (pay) e.employment.payType = pay;
    else if (has("monthlySalary") && has("hourlyWage")) fieldError("payType", "Monatsgehalt und Stundenlohn sind angegeben – bitte die Vergütungsart (Monatsgehalt oder Stundenlohn) angeben.");
    else if (has("monthlySalary")) e.employment.payType = "SALARY";
    else if (has("hourlyWage")) e.employment.payType = "HOURLY";
    // Pauschsteuer
    const flat = v<FlatTax>("flatTax");
    if (flat) {
      const t = e.employment.employmentType;
      const resolved = flat === "YES" ? (t === "MINIJOB" ? "MINIJOB" : t === "KURZFRISTIG" ? "SHORT_TERM" : null) : flat;
      if (!resolved) fieldError("flatTax", "Pauschsteuer: »ja« ist nur bei Minijob (2 %) oder kurzfristiger Beschäftigung (25 %) eindeutig – bitte 2 % oder 25 % angeben.");
      else {
        e.tax.minijobFlatTax = resolved === "MINIJOB";
        e.tax.shortTermFlatTax = resolved === "SHORT_TERM";
      }
    }
    const bgrs = v<{ kvKey: string; rvKey: string; avKey: string; pvKey: string }>("bgrs");
    if (bgrs) Object.assign(e.sv, bgrs);
    if (has("carryOver")) e.vacationCarryOver = { ...(e.vacationCarryOver ?? {}), [String(ctx.carryOverYear)]: v<number>("carryOver")! };

    // ------------------------------------------------ Krankenkasse
    let insurerForDisplay: InsurerData | undefined;
    if (has("insurer") || has("insurerBnr")) {
      const name = v<string | null>("insurer");
      const bnr = v<string>("insurerBnr");
      if (name === null && !bnr) {
        e.sv.insurerId = null;
      } else {
        const found = findInsurer(ctx.insurers, name ?? undefined, bnr);
        if (found.insurer) {
          e.sv.insurerId = found.insurer.id;
          insurerForDisplay = found.insurer;
          if (found.note) warnings.push(found.note);
          for (const [id, key, lbl] of [["insurerRate", "additionalRate", "Zusatzbeitrag"], ["insurerU1", "u1Rate", "U1"], ["insurerU2", "u2Rate", "U2"]] as const) {
            const fileValue = v<number>(id);
            if (fileValue !== undefined && fileValue !== found.insurer[key]) {
              warnings.push(`${lbl} der Kasse »${found.insurer.name}« weicht ab (Datei ${fmtNum(fileValue)} %, gespeichert ${fmtNum(found.insurer[key])} %). Die Kasse wird nicht geändert – bitte unter „Krankenkassen“ prüfen.`);
            }
          }
        } else if (found.ambiguous) {
          fieldError("insurer", `Krankenkasse »${name}« ist nicht eindeutig (${found.ambiguous.join(", ")}). Bitte den vollständigen Namen oder die Betriebsnummer angeben.`);
        } else if ((has("insurerRate") || ctx.allowMissing) && ctx.allowNewInsurers !== false && (!ctx.strict || (has("insurerU1") && has("insurerU2")))) {
          const newName = name ?? `Krankenkasse ${bnr}`;
          const key = bnr ? `bnr:${bnr}` : `name:${normalizeKey(newName)}`;
          const incomplete = !!ctx.allowMissing && !(has("insurerRate") && has("insurerU1") && has("insurerU2"));
          const draft: InsurerData = {
            id: `${NEW_INSURER}${key}`, name: newName, betriebsnummer: bnr, additionalRate: v<number>("insurerRate") ?? 0, u1Rate: v<number>("insurerU1") ?? 0, u2Rate: v<number>("insurerU2") ?? 0,
            ...(incomplete ? { incomplete } : {}),
          };
          const prev = newInsurerLine.get(key);
          if (prev && has("insurerRate") && (prev.insurer.additionalRate !== draft.additionalRate || (has("insurerU1") && prev.insurer.u1Rate !== draft.u1Rate) || (has("insurerU2") && prev.insurer.u2Rate !== draft.u2Rate))) {
            errors.push(`Krankenkasse »${newName}«: andere Beitragssätze als in Zeile ${prev.line}.`);
          } else if (!prev) {
            newInsurerLine.set(key, { insurer: draft, line: row.line });
            if (incomplete) warnings.push(`Krankenkasse »${newName}« ist noch nicht angelegt. Sie wird angelegt; Zusatzbeitrag und Umlagesätze bitte unter „Krankenkassen“ ergänzen, bevor abgerechnet wird.`);
            else if (!has("insurerU1") || !has("insurerU2")) warnings.push(`Neue Krankenkasse »${newName}« ohne Umlagesatz ${[!has("insurerU1") && "U1", !has("insurerU2") && "U2"].filter(Boolean).join("/")} – wird mit 0 % angelegt. Bitte unter „Krankenkassen“ ergänzen (betrifft nur die Arbeitgeberkosten).`);
          }
          e.sv.insurerId = draft.id;
          insurerForDisplay = prev?.insurer ?? draft;
          if (!incomplete) warnings.push(`Krankenkasse »${newName}« wird neu angelegt (Zusatzbeitrag ${fmtNum(draft.additionalRate)} %).`);
        } else {
          fieldError("insurer", ctx.allowNewInsurers === false
            ? `Krankenkasse »${name ?? bnr}« ist nicht angelegt. Bitte zuerst unter „Datenimport“ bzw. „Krankenkassen“ anlegen.`
            : `Krankenkasse »${name ?? bnr}« ist nicht angelegt. Bitte zuerst die Kasse anlegen (Datenimport oder „Krankenkassen“). In einer CSV-Datei genügen auch die Spalten „Zusatzbeitrag“, „Umlage U1“ und „Umlage U2“.`);
        }
      }
    } else if (e.sv.insurerId) {
      insurerForDisplay = ctx.insurers.find((i) => i.id === e.sv.insurerId);
    }

    // ------------------------------------------------ Vollständigkeit bei Neuanlage, Plausibilität
    const flatTaxed = e.tax.minijobFlatTax || e.tax.shortTermFlatTax;
    if (!before && ctx.allowMissing) {
      if (has("children") && !has("childrenUnder25") && e.sv.numberOfChildren > 0) warnings.push("„Kinder unter 25“ fehlt – bitte prüfen (Abschlag in der Pflegeversicherung).");
      if (!has("federalState")) e.tax.federalState = ctx.defaultFederalState;
      if (flatTaxed && !e.tax.taxClass) e.tax.taxClass = 1; // ohne Bedeutung bei Pauschsteuer (Vorgabe wie im Formular)
      if (flatTaxed && !e.tax.denomination) e.tax.denomination = "--";
    } else if (!before) {
      if (!has("taxClass") && !flatTaxed) errors.push("Steuerklasse fehlt (Pflicht bei Neuanlage, außer bei Pauschsteuer).");
      if (!has("denomination") && !flatTaxed) {
        if (ctx.strict) errors.push("Konfession fehlt (bitte angeben, auch „keine“) – sie wird nicht angenommen.");
        else warnings.push("Konfession fehlt – es wird „keine Kirchensteuer“ angenommen.");
      }
      if (ctx.strict) {
        if (!has("employmentType")) errors.push("Beschäftigungsart fehlt (Pflicht bei Neuanlage).");
        if (!e.tax.taxId && !flatTaxed) warnings.push("Steuer-ID fehlt – bitte nachreichen.");
        if (!e.sv.svNumber) warnings.push("Versicherungsnummer fehlt – bitte nachreichen.");
        if (!e.bank.iban) warnings.push("IBAN fehlt – ohne Bankverbindung ist keine Überweisung möglich.");
      }
      if (has("children") && !has("childrenUnder25") && e.sv.numberOfChildren > 0) warnings.push("„Kinder unter 25“ fehlt – bitte prüfen (Abschlag in der Pflegeversicherung).");
      if (!has("federalState")) e.tax.federalState = ctx.defaultFederalState;
    }
    if (isExampleRow(e)) errors.push("Beispielzeile aus der Vorlage – bitte durch echte Daten ersetzen oder löschen.");
    if (e.sv.svNumber && isValidSvNumber(e.sv.svNumber) && isIsoDate(e.birthDate)) {
      const fromSv = e.sv.svNumber.slice(2, 8);
      const fromBirth = `${e.birthDate.slice(8, 10)}${e.birthDate.slice(5, 7)}${e.birthDate.slice(2, 4)}`;
      if (fromSv !== fromBirth) warnings.push(`Das Geburtsdatum in der Versicherungsnummer (${fromSv.slice(0, 2)}.${fromSv.slice(2, 4)}.${fromSv.slice(4)}) passt nicht zum Geburtsdatum ${fmtDate(e.birthDate)} – bitte prüfen.`);
    }
    if (isIsoDate(e.birthDate) && e.birthDate > (ctx.today ?? new Date()).toISOString().slice(0, 10)) fieldError("birthDate", `Geburtsdatum ${fmtDate(e.birthDate)} liegt in der Zukunft.`);
    if (isIsoDate(e.birthDate) && isIsoDate(e.entryDate)) {
      const age = Number(e.entryDate.slice(0, 4)) - Number(e.birthDate.slice(0, 4));
      if (age < 13 || age > 90) warnings.push(`Alter bei Eintritt etwa ${age} Jahre – bitte Geburts- und Eintrittsdatum prüfen.`);
    }
    if (e.exitDate && e.exitDate < `${ctx.carryOverYear - 1}-01-01`) warnings.push(`Austritt ${fmtDate(e.exitDate)} liegt lange zurück.`);

    // ------------------------------------------------ zentrale Prüfung (wie Formular)
    const others = [
      ...ctx.employees.filter((o) => o.id !== existing?.id),
      ...planned.filter((o) => o.id !== existing?.id),
    ];
    // Mängel, die die Akte schon vor dem Import hatte, blockieren die Übernahme nicht
    const lenient = { allowMissing: !!ctx.allowMissing };
    const prior = new Set(before ? validateEmployeeMasterData(before, others, lenient).map((f) => f.message) : []);
    for (const fe of validateEmployeeMasterData(e, others, lenient)) {
      const id = FIELD_COLUMN[fe.field] ?? fe.field.split(".").pop()!;
      if (unreadable.has(id)) continue;
      if (prior.has(fe.message)) warnings.push(`Bereits in der Personalakte: ${fe.message}`);
      else if (!errors.includes(fe.message)) fieldError(id, fe.message);
    }
    const missing = ctx.allowMissing ? missingMasterData(e) : [];

    // ------------------------------------------------ Änderungen gegenüber der Personalakte
    const changedFields: FieldChange[] = [];
    if (before) {
      const ctxBefore: FormatContext = { insurer: ctx.insurers.find((i) => i.id === before.sv.insurerId), carryOverYear: ctx.carryOverYear };
      const ctxAfter: FormatContext = { insurer: insurerForDisplay, carryOverYear: ctx.carryOverYear };
      for (const c of EMPLOYEE_CSV_COLUMNS) {
        if (c.id === "insurerBnr" || c.id === "insurerRate" || c.id === "insurerU1" || c.id === "insurerU2") continue;
        const a = c.format(before, ctxBefore);
        const b = c.format(e, ctxAfter);
        if (a !== b) changedFields.push({ id: c.id, header: c.header, from: a, to: b });
      }
    }
    const changes = changedFields.map((c) => `${c.header}: ${c.from || "–"} → ${c.to || "–"}`);
    const defaults: { header: string; value: string }[] = [];
    if (!before) {
      const ctxNew: FormatContext = { insurer: insurerForDisplay, carryOverYear: ctx.carryOverYear };
      for (const c of EMPLOYEE_CSV_COLUMNS) {
        if (vals.has(c.id) || c.group === "Krankenkasse" || c.id === "salutation") continue;
        const value = c.format(e, ctxNew);
        if (value && value !== "0") defaults.push({ header: c.header, value });
      }
    }

    const action: ImportAction = errors.length ? "error" : before ? (changes.length ? "update" : "unchanged") : "new";
    plan.rows.push({ line: row.line, action, label: label(e), existingId: existing?.id ?? null, data: errors.length ? null : e, changes, changedFields, defaults, needsConfirmation, errors, fieldErrors, missing, warnings });
    plan.counts[action]++;
    if (!errors.length) planned.push({ ...e, id: existing?.id ?? `zeile:${row.line}` });
  }
  // nur Kassen, die von übernehmbaren Zeilen genutzt werden
  const used = new Set(plan.rows.filter((r) => r.data).map((r) => r.data!.sv.insurerId));
  plan.newInsurers = [...newInsurerLine.values()].map((x) => x.insurer).filter((i) => used.has(i.id));
  return plan;
}

// ---------------------------------------------------------------------------
// Import übernehmen
// ---------------------------------------------------------------------------

export interface ApplyResult {
  employees: StoredEmployee[];
  insurers: InsurerData[];
  created: number;
  updated: number;
  createdInsurers: string[];
}

/**
 * Übernimmt die geprüften Zeilen eines Plans (optional nur die per `lines` gewählten).
 * Gibt neue Listen zurück; die Eingaben bleiben unverändert.
 */
export function applyEmployeeImport(
  plan: ImportPlan,
  current: { employees: StoredEmployee[]; insurers: InsurerData[] },
  o: { makeId: (prefix: "ma" | "kk") => string; lines?: number[] },
): ApplyResult {
  if (plan.fileErrors.length) throw new Error(plan.fileErrors[0]);
  const chosen = plan.rows.filter((r) => (r.action === "new" || r.action === "update") && r.data && (!o.lines || o.lines.includes(r.line)));
  const employees = current.employees.map((e) => structuredClone(e));
  const insurers = current.insurers.map((i) => ({ ...i }));
  const insurerIds = new Map<string, string>();
  const createdInsurers: string[] = [];
  for (const draft of plan.newInsurers) {
    if (!chosen.some((r) => r.data!.sv.insurerId === draft.id)) continue;
    const id = o.makeId("kk");
    insurerIds.set(draft.id, id);
    insurers.push({ ...draft, id });
    createdInsurers.push(draft.name);
  }
  let created = 0;
  let updated = 0;
  for (const r of chosen) {
    const data = structuredClone(r.data!);
    if (data.sv.insurerId?.startsWith(NEW_INSURER)) data.sv.insurerId = insurerIds.get(data.sv.insurerId) ?? null;
    if (r.existingId) {
      const k = employees.findIndex((e) => e.id === r.existingId);
      if (k < 0) throw new Error(`Personalakte ${data.personnelNumber} wurde inzwischen gelöscht – bitte die Datei erneut einlesen.`);
      employees[k] = { ...data, id: r.existingId, archived: employees[k]!.archived };
      updated++;
    } else {
      if (employees.some((e) => e.personnelNumber === data.personnelNumber)) throw new Error(`Personalnummer ${data.personnelNumber} wurde inzwischen vergeben – bitte die Datei erneut einlesen.`);
      employees.push({ ...data, id: o.makeId("ma") });
      created++;
    }
  }
  return { employees, insurers, created, updated, createdInsurers };
}
