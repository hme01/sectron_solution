/**
 * Zentrale Änderungsstelle für Stammdaten: Formulare, Importe und Sammelbearbeitung speichern alle
 * hierüber. Damit landet jede Änderung mit Herkunft und Gültigkeitsdatum im Verlauf, und es gibt
 * nur eine Stelle, die Personalakten und Krankenkassen verändert.
 */
import { EMPLOYEE_CSV_COLUMNS } from "@/lib/import/employee-csv";
import { missingMasterData, validateEmployeeMasterData, type EmployeeMasterData, type FieldError, type MissingField } from "@/lib/import/employee-master";
import { INSURER_CSV_COLUMNS, effectiveRates, type InsurerRatePeriod } from "@/lib/import/insurer-csv";
import {
  DOCUMENT_KINDS, UserError, employeeName, formatDate, localToday, newId, toInsurerRecord,
  type BlockName, type ChangeMeta, type Company, type DocumentEntry, type Employee, type EntityType, type HistoryEntry, type Insurer, type Store,
} from "./model";
import { BLOCKS, asOf, blockPeriods, periodAt, refreshCurrent, removePeriod, sameValue, setBlock } from "./periods";

export function log(store: Store, meta: ChangeMeta, e: Pick<HistoryEntry, "entity" | "entityId" | "label" | "field" | "header" | "from" | "to"> & Partial<HistoryEntry>): void {
  store.history.push({
    id: newId("v"), at: meta.at ?? new Date().toISOString(), user: meta.user, source: meta.source,
    importId: meta.importId ?? null, documentId: meta.documentId ?? null, ...e,
  });
}

// ---------------------------------------------------------------------------
// Personalakte
// ---------------------------------------------------------------------------

/** Spalten, die zur Krankenkasse gehören und nicht zur Personalakte */
const INSURER_ONLY = new Set(["insurerBnr", "insurerRate", "insurerU1", "insurerU2"]);
export const EMPLOYEE_FIELDS = EMPLOYEE_CSV_COLUMNS.filter((c) => !INSURER_ONLY.has(c.id));

/** Wert eines Feldes als Text (Anzeige, Vergleich, Export). */
export function fieldText(store: Store, e: EmployeeMasterData, id: string, year = new Date().getFullYear()): string {
  const c = EMPLOYEE_CSV_COLUMNS.find((x) => x.id === id);
  if (!c) return "";
  if (id === "taxClass" && !e.tax.taxClass) return "";
  if (id === "denomination" && !e.tax.denomination) return "";
  return c.format(e, { insurer: store.insurers.find((i) => i.id === e.sv.insurerId), carryOverYear: year });
}

export interface FieldDiff { id: string; header: string; from: string; to: string }
export function diffEmployee(store: Store, before: EmployeeMasterData, after: EmployeeMasterData, year?: number): FieldDiff[] {
  const out: FieldDiff[] = [];
  for (const c of EMPLOYEE_FIELDS) {
    const from = fieldText(store, before, c.id, year), to = fieldText(store, after, c.id, year);
    if (from !== to) out.push({ id: c.id, header: c.header, from, to });
  }
  return out;
}

const BLOCK_OF_GROUP: Record<string, boolean> = { Beschäftigung: true, Steuer: true, Sozialversicherung: true, Krankenkasse: true };
/** Hat das Feld ein Gültigkeitsdatum? (Person und Bank gelten immer ab sofort) */
export const hasValidity = (id: string) => id !== "carryOver" && !!BLOCK_OF_GROUP[EMPLOYEE_CSV_COLUMNS.find((c) => c.id === id)?.group ?? ""];

export function nextPersonnelNumber(store: Store): string {
  const taken = new Set([...store.employees.map((e) => e.personnelNumber), ...store.trash.map((t) => t.bundle.employee?.personnelNumber ?? "")]);
  const list = [...taken].filter((n) => /^\d+$/.test(n));
  if (!list.length) return "1001";
  const longest = list.reduce((a, b) => (Number(b) > Number(a) ? b : a));
  let n = Number(longest) + 1;
  const text = () => String(n).padStart(longest.length, "0");
  while (taken.has(text())) n++;
  return text();
}

/** Prüfung vor dem Speichern: falsche Angaben sind Fehler, fehlende nicht. Alte Mängel blockieren nicht. */
export function checkEmployee(store: Store, next: EmployeeMasterData, id: string | null): FieldError[] {
  const others = store.employees.filter((e) => e.id !== id);
  const before = id ? store.employees.find((e) => e.id === id) : null;
  const prior = new Set(before ? validateEmployeeMasterData(before, others, { allowMissing: true }).map((f) => f.message) : []);
  const errors = validateEmployeeMasterData(next, others, { allowMissing: true }).filter((f) => !prior.has(f.message));
  if (next.birthDate && next.birthDate > localToday()) errors.push({ field: "birthDate", message: "Geburtsdatum liegt in der Zukunft." });
  return errors;
}

/**
 * Personalakte anlegen. Gibt es abgeschlossene Abrechnungen einer gelöschten Akte derselben Person
 * (Name und Geburtsdatum), bekommt die neue Akte deren Kennung – die Abrechnungen sind wieder verknüpft.
 */
export function createEmployee(store: Store, data: EmployeeMasterData, meta: ChangeMeta, o: { assumed?: string[] } = {}): Employee {
  const errors = checkEmployee(store, data, null);
  if (errors.length) throw new UserError(errors[0]!.message);
  const master = structuredClone(data) as Employee;
  delete (master as Partial<Employee>).periods;
  const employee: Employee = { ...master, id: orphanId(store, data) ?? newId("ma"), archived: false, createdAt: meta.at ?? new Date().toISOString() };
  store.employees.push(employee);
  log(store, meta, {
    entity: "employee", entityId: employee.id, employeeId: employee.id, label: employeeName(employee), field: "*", header: "Personalakte", from: "",
    to: o.assumed?.length ? `angelegt (Vorgaben der App: ${o.assumed.join(", ")})` : "angelegt",
  });
  return employee;
}

function orphanId(store: Store, data: EmployeeMasterData): string | null {
  if (!data.birthDate) return null;
  const used = new Set([...store.employees.map((e) => e.id), ...store.trash.map((t) => t.bundle.employee?.id ?? "")]);
  const hit = store.payslips.find((p) => {
    const m = p.master?.employee;
    return m && !used.has(p.employeeId) && m.birthDate === data.birthDate && m.lastName === data.lastName && m.firstName === data.firstName;
  });
  return hit?.employeeId ?? null;
}

/**
 * Personalakte ändern. `next` ist der vollständige gewünschte Stand ab `validFrom` (leer = Korrektur
 * von Beginn an). Zurück kommen die tatsächlich geänderten Felder. Abrechnungen werden nie angefasst:
 * Entwürfe zeigen danach „neu berechnen“, abgeschlossene behalten ihre Momentaufnahme.
 */
export function updateEmployee(store: Store, id: string, next: EmployeeMasterData, meta: ChangeMeta, o: { validFrom?: string } = {}): FieldDiff[] {
  const e = store.employees.find((x) => x.id === id);
  if (!e) throw new UserError("Die Personalakte gibt es nicht mehr.");
  const today = meta.today ?? localToday();
  const from = o.validFrom ?? "";
  const base = asOf(e, from || today);
  const errors = checkEmployee(store, next, id);
  if (errors.length) throw new UserError(errors[0]!.message);
  const year = Number((from || today).slice(0, 4));
  const diffs = diffEmployee(store, base, next, year);
  const validity: Record<string, string | null> = {};
  for (const block of BLOCKS) {
    if (sameValue(base[block], next[block])) continue;
    // ohne Datum wird der heute gültige Stand berichtigt (nicht ein früherer)
    setBlock(e, block, next[block], from || periodAt(e, block, today).validFrom, today);
    validity[block] = from || null;
  }
  const person: Partial<Employee> = structuredClone(next);
  for (const k of [...BLOCKS, "periods"] as const) delete person[k];
  Object.assign(e, person, { id: e.id, archived: e.archived, createdAt: e.createdAt });
  refreshCurrent(e, today);
  for (const d of diffs) {
    log(store, meta, { entity: "employee", entityId: id, employeeId: id, label: employeeName(e), field: d.id, header: d.header, from: d.from, to: d.to, validFrom: hasValidity(d.id) ? from || null : null });
  }
  return diffs;
}

const BLOCK_LABEL: Record<BlockName, string> = { employment: "Vergütung und Beschäftigung", tax: "Steuerdaten", sv: "Sozialversicherung" };
/** Einen späteren Stand entfernen – danach gilt wieder der vorherige. */
export function deletePeriod(store: Store, id: string, block: BlockName, validFrom: string, text: string, meta: ChangeMeta): void {
  const e = store.employees.find((x) => x.id === id);
  if (!e || !blockPeriods(e, block).some((p) => p.validFrom === validFrom)) throw new UserError("Diesen Stand gibt es nicht mehr.");
  if (!removePeriod(e, block, validFrom, meta.today ?? localToday())) throw new UserError("Der erste Stand kann nicht entfernt werden.");
  log(store, meta, { entity: "employee", entityId: id, employeeId: id, label: employeeName(e), field: block, header: BLOCK_LABEL[block], from: `ab ${formatDate(validFrom)}: ${text}`, to: "Stand entfernt" });
}

export function setArchived(store: Store, ids: string[], archived: boolean, meta: ChangeMeta): number {
  let n = 0;
  for (const e of store.employees) {
    if (!ids.includes(e.id) || !!e.archived === archived) continue;
    e.archived = archived;
    n++;
    log(store, meta, { entity: "employee", entityId: e.id, employeeId: e.id, label: employeeName(e), field: "status", header: "Status", from: archived ? "aktiv" : "archiviert", to: archived ? "archiviert" : "aktiv" });
  }
  return n;
}

export interface GapInfo extends MissingField { area: string }
const AREA_OF_FIELD = (field: string) => (field.startsWith("employment.") || field === "entryDate" ? "beschaeftigung" : field.startsWith("tax.") ? "steuer" : field === "sv.insurerId" ? "kasse" : field.startsWith("sv.") ? "sv" : field.startsWith("bank.") ? "bank" : "person");

/** Fehlende Angaben einer Personalakte (heutiger Stand). */
export function employeeGaps(store: Store, e: Employee): GapInfo[] {
  const gaps: GapInfo[] = missingMasterData(e).map((m) => ({ ...m, area: AREA_OF_FIELD(m.field) }));
  const insurer = store.insurers.find((i) => i.id === e.sv.insurerId);
  if (insurer?.incomplete) gaps.push({ field: "insurer.rates", label: `Beitragssätze der ${insurer.name}`, level: "ABRECHNUNG", area: "kasse" });
  if (e.employment.vacationDaysPerYear === null || e.employment.vacationDaysPerYear === undefined) gaps.push({ field: "employment.vacationDaysPerYear", label: "Urlaubstage pro Jahr", level: "WICHTIG", area: "beschaeftigung" });
  return gaps;
}

/** Falsche oder widersprüchliche Angaben, die schon gespeichert sind („Daten prüfen“). */
export function employeeProblems(store: Store, e: Employee): FieldError[] {
  const out = validateEmployeeMasterData(e, store.employees.filter((o) => o.id !== e.id), { allowMissing: true });
  if (e.birthDate && e.birthDate > localToday()) out.push({ field: "birthDate", message: "Geburtsdatum liegt in der Zukunft." });
  const twin = store.employees.find((o) => o.id !== e.id && !o.archived && !e.archived && o.birthDate === e.birthDate && !!e.birthDate && o.lastName.toLowerCase() === e.lastName.toLowerCase() && o.firstName.toLowerCase() === e.firstName.toLowerCase());
  if (twin) out.push({ field: "lastName", message: `Mögliche Dublette: Personalakte ${twin.personnelNumber} hat denselben Namen und dasselbe Geburtsdatum.` });
  return out;
}

/** Herkunft des aktuellen Werts eines Feldes. */
export function fieldSource(store: Store, employeeId: string, field: string): HistoryEntry | null {
  let hit: HistoryEntry | null = null;
  for (const h of store.history) if (h.entity === "employee" && h.entityId === employeeId && (h.field === field || h.field === "*") && (!hit || h.at >= hit.at)) hit = h;
  return hit;
}

// ---------------------------------------------------------------------------
// Krankenkasse
// ---------------------------------------------------------------------------

const RATE_IDS = ["additionalRate", "u1Rate", "u2Rate", "generalRate", "insolvencyRate", "u1Reimbursement"] as const;
const num = (n: number | null | undefined) => (n === null || n === undefined ? "" : n.toLocaleString("de-DE", { useGrouping: false, maximumFractionDigits: 4 }));

function insurerText(i: Insurer, id: string): string {
  const v = (i as unknown as Record<string, unknown>)[id];
  return typeof v === "number" ? num(v) : v ? String(v) : "";
}

/** Krankenkasse anlegen oder ändern (vollständiger Datensatz). */
export function saveInsurer(store: Store, next: Insurer, meta: ChangeMeta): Insurer {
  const name = next.name.trim();
  if (!name) throw new UserError("Name der Krankenkasse fehlt.");
  const key = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();
  const twin = store.insurers.find((i) => i.id !== next.id && (key(i.name) === key(name) || (!!next.betriebsnummer && i.betriebsnummer === next.betriebsnummer)));
  if (twin) throw new UserError(`Die Krankenkasse »${twin.name}« ist bereits angelegt.`);
  const k = store.insurers.findIndex((i) => i.id === next.id);
  const saved: Insurer = { ...structuredClone(next), name, id: next.id || newId("kk") };
  if (!saved.incomplete) delete saved.incomplete;
  if (!saved.rates?.length) delete saved.rates;
  if (k < 0) {
    store.insurers.push(saved);
    log(store, meta, { entity: "insurer", entityId: saved.id, label: name, field: "*", header: "Krankenkasse", from: "", to: "angelegt" });
    return saved;
  }
  const before = store.insurers[k]!;
  for (const c of INSURER_CSV_COLUMNS) {
    if (c.id === "validFrom" || c.id === "validTo") continue;
    const from = before.incomplete && (RATE_IDS as readonly string[]).includes(c.id) ? "" : insurerText(before, c.id), to = insurerText(saved, c.id);
    if (from !== to) log(store, meta, { entity: "insurer", entityId: saved.id, label: name, field: c.id, header: c.header, from, to });
  }
  const text = (list: InsurerRatePeriod[] | undefined) => (list ?? []).map((r) => `ab ${formatDate(r.validFrom)}: ${num(r.additionalRate)} % / U1 ${num(r.u1Rate)} % / U2 ${num(r.u2Rate)} %`).join("; ");
  if (text(before.rates) !== text(saved.rates)) log(store, meta, { entity: "insurer", entityId: saved.id, label: name, field: "rates", header: "Beitragszeiträume", from: text(before.rates), to: text(saved.rates) });
  store.insurers[k] = saved;
  return saved;
}

/** Heute gültige Sätze der Kasse. */
export function currentRates(i: Insurer, date = localToday()) {
  return effectiveRates(toInsurerRecord(i), date);
}

// ---------------------------------------------------------------------------
// Firma, Dokumente
// ---------------------------------------------------------------------------

const COMPANY_LABELS: Partial<Record<keyof Company, string>> = {
  name: "Firmenname", legalForm: "Rechtsform", managingDirector: "Geschäftsführung", street: "Straße", zip: "PLZ", city: "Ort", federalState: "Bundesland", taxNumber: "Steuernummer",
  betriebsnummer: "Betriebsnummer", taxOffice: "Finanzamt", phone: "Telefon", email: "E-Mail", iban: "IBAN", bic: "BIC", bankName: "Bank", u1Participation: "Umlage U1", logoId: "Logo",
};
export function saveCompany(store: Store, next: Company, meta: ChangeMeta): void {
  const before = store.company;
  if (!before) log(store, meta, { entity: "company", entityId: "firma", label: next.name, field: "*", header: "Firmendaten", from: "", to: "angelegt" });
  else {
    const text = (v: unknown) => (v === true ? "ja" : v === false ? "nein" : v ? String(v) : "");
    for (const [k, header] of Object.entries(COMPANY_LABELS) as [keyof Company, string][]) {
      const from = k === "logoId" ? (before[k] ? "vorhanden" : "") : text(before[k]), to = k === "logoId" ? (next[k] ? (next[k] === before[k] ? from : "neu") : "") : text(next[k]);
      if (from !== to) log(store, meta, { entity: "company", entityId: "firma", label: next.name, field: k, header, from, to });
    }
  }
  store.company = next;
}

export function addDocument(store: Store, doc: DocumentEntry, meta: ChangeMeta): void {
  store.documents.push(doc);
  const e = doc.employeeId ? store.employees.find((x) => x.id === doc.employeeId) : null;
  log(store, { ...meta, documentId: doc.id }, {
    entity: "document", entityId: doc.id, employeeId: doc.employeeId, label: doc.name, field: "*", header: "Dokument", from: "",
    to: `${DOCUMENT_KINDS[doc.kind]} abgelegt${e ? ` bei ${employeeName(e)}` : ""}`,
  });
}

/** Dokument einem Mitarbeiter oder einer Krankenkasse zuordnen (oder die Zuordnung aufheben). */
export function assignDocument(store: Store, id: string, to: { employeeId?: string | null; insurerId?: string | null; kind?: DocumentEntry["kind"] }, meta: ChangeMeta): void {
  const d = store.documents.find((x) => x.id === id);
  if (!d) throw new UserError("Das Dokument gibt es nicht mehr.");
  const who = (doc: DocumentEntry) => {
    const e = doc.employeeId ? store.employees.find((x) => x.id === doc.employeeId) : null;
    const i = doc.insurerId ? store.insurers.find((x) => x.id === doc.insurerId) : null;
    return e ? employeeName(e) : i ? i.name : "nicht zugeordnet";
  };
  const before = who(d), kind = d.kind;
  if (to.employeeId !== undefined) d.employeeId = to.employeeId;
  if (to.insurerId !== undefined) d.insurerId = to.insurerId;
  if (to.kind) d.kind = to.kind;
  if (d.employeeId || d.insurerId) d.suggestion = null;
  const after = who(d);
  const m = { ...meta, documentId: d.id };
  if (before !== after) log(store, m, { entity: "document", entityId: d.id, employeeId: d.employeeId, label: d.name, field: "employeeId", header: "Zuordnung", from: before, to: after });
  if (kind !== d.kind) log(store, m, { entity: "document", entityId: d.id, employeeId: d.employeeId, label: d.name, field: "kind", header: "Dokumentart", from: DOCUMENT_KINDS[kind], to: DOCUMENT_KINDS[d.kind] });
}

/** Verlauf eines Datensatzes, neueste zuerst. Bei Personalakten einschließlich Dokumenten und Abwesenheiten. */
export function historyOf(store: Store, entity: EntityType, id: string): HistoryEntry[] {
  return store.history.filter((h) => (h.entity === entity && h.entityId === id) || (entity === "employee" && h.employeeId === id)).sort((a, b) => b.at.localeCompare(a.at) || b.id.localeCompare(a.id));
}
