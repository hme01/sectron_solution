/**
 * Kern der Artefakt-Version (Desktop-App in Claude): bündelt die unveränderte Berechnungsengine,
 * den amtlichen Lohnsteuer-PAP, die Jahresparameter und die PDF-Abrechnung für den Browser.
 *
 * Diese Datei enthält KEINE eigene Berechnungslogik – nur die Zuordnung der lokal gespeicherten
 * Stammdaten auf die Eingaben der Engine (wie `src/server/services/payroll.ts` für die Datenbank).
 * Gebaut mit `npm run artifact:build` → `artifact/dist/core.js` (globale Variable `LohnCore`).
 */
import { calculatePayroll, hasBlockingIssues } from "@/lib/payroll/engine/calculate";
import { buildAutomaticItems, baseHourlyRate, type CatalogEntry } from "@/lib/payroll/engine/automatic-items";
import { ENGINE_VERSION, payItemSchema, timeInputSchema, type PayItem, type PayrollInput, type PayrollResult, type TimeInput } from "@/lib/payroll/engine/types";
import { BUILTIN_PARAMETERS, FEDERAL_STATES } from "@/lib/payroll/params";
import { DEFAULT_WAGE_TYPES, SYSTEM_WAGE_CODES, UNITS, WAGE_CATEGORIES, TAX_TREATMENTS, SV_TREATMENTS } from "@/lib/payroll/wage-types";
import { AV_KEYS, DENOMINATIONS, EMPLOYMENT_TYPES, KV_KEYS, PAY_TYPES, PERSON_GROUPS, PV_KEYS, RV_KEYS, contributionGroupKey, defaultsForEmploymentType } from "@/lib/payroll/sv-keys";
import { payslipCumulative } from "@/lib/payroll/cumulative";
import { addPreviousYearAssignments, expectedPriorMonths, sumYearToDate } from "@/lib/payroll/ytd";
import { renderPayslipPdf, PAYSLIP_SOFTWARE } from "@/lib/pdf/payslip";
import {
  DEFAULT_PAYSLIP_DESIGN, LINE_WIDTHS, LOGO_SIZES, PAYSLIP_FONTS, PAYSLIP_TEXTS, isWinAnsi, resolvePayslipTemplate, validatePayslipTemplate,
  type PayslipTemplateInput,
} from "@/lib/pdf/payslip-template";
import {
  applyEmploymentTypeDefaults, newEmployeeDefaults, validateEmployeeMasterData, type InsurerData, type StoredEmployee,
} from "@/lib/import/employee-master";
import { applyEmployeeImport, employeeCsvColumnHelp, employeeCsvTemplate, employeesToCsv, planEmployeeImport } from "@/lib/import/employee-csv";
import { formatIban, isValidBetriebsnummer, isValidBic, isValidGermanZip, isValidIban, isValidSvNumber, isValidTaxId } from "@/lib/validation/identifiers";
import { setLogos } from "./shims/logo";

// ---------------------------------------------------------------------------
// Datenmodell der lokalen Datei
// ---------------------------------------------------------------------------

export interface Company {
  name: string; legalForm?: string; managingDirector?: string; street?: string; zip?: string; city?: string; federalState: string;
  taxNumber?: string; betriebsnummer?: string; taxOffice?: string; phone?: string; email?: string;
  iban?: string; bic?: string; bankName?: string; u1Participation: boolean; logoId?: string | null;
}
/** Krankenkasse (gemeinsamer Typ mit dem CSV-Import) */
export type Insurer = InsurerData;
/** Personalakte (gemeinsamer Typ mit dem CSV-Import, Prüfung in `validateEmployeeMasterData`) */
export type Employee = StoredEmployee;
export type PayslipStatus = "ENTWURF" | "ABGESCHLOSSEN" | "KORRIGIERT";
export interface Payslip {
  id: string; employeeId: string; year: number; month: number; version: number; status: PayslipStatus;
  supersedesId?: string | null; correctionReason?: string | null;
  input: { time: TimeInput; manualItems: PayItem[] };
  result?: PayrollResult | null; master?: MasterSnapshot | null; company?: CompanySnapshot | null; masterHash?: string | null;
  engineVersion?: string; calculatedAt?: string | null; finalizedAt?: string | null; pdfFile?: string | null; pdfSha256?: string | null;
  /** Beim Abschließen eingefrorene PDF-Vorlage (ältere Abrechnungen: keine = Standardvorlage) */
  template?: PayslipTemplateInput | null;
}
export interface Store {
  format: "sectron-lohn-artefakt"; formatVersion: 1; savedAt: string | null;
  company: Company | null; logos: Record<string, string>; insurers: Insurer[]; employees: Employee[]; payslips: Payslip[];
  /** Bearbeitete PDF-Vorlage für Entwürfe und neue Abschlüsse (null = Standardvorlage) */
  template?: PayslipTemplateInput | null;
}

export function emptyStore(): Store {
  return { format: "sectron-lohn-artefakt", formatVersion: 1, savedAt: null, company: null, logos: {}, insurers: [], employees: [], payslips: [], template: null };
}

/** Prüft eine geladene Datei grob auf das erwartete Format (Import/Start). */
export function parseStore(raw: unknown): Store {
  const s = raw as Partial<Store> | null;
  if (!s || s.format !== "sectron-lohn-artefakt" || !Array.isArray(s.employees) || !Array.isArray(s.payslips) || !Array.isArray(s.insurers)) {
    throw new Error("Die Datei ist keine Datensicherung dieser Lohnabrechnung.");
  }
  return { ...emptyStore(), ...s, logos: s.logos ?? {} } as Store;
}

// ---------------------------------------------------------------------------
// Momentaufnahmen (wie die Server-Version; *Enc-Felder enthalten hier Klartext,
// denn die Datei liegt ausschließlich lokal auf dem Rechner)
// ---------------------------------------------------------------------------

function iso(year: number, month: number, day: number) {
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}
function lastDay(year: number, month: number) {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export function companySnapshot(c: Company) {
  return {
    id: "firma", name: c.name, legalForm: c.legalForm ?? null, managingDirector: c.managingDirector ?? null, street: c.street ?? null, zip: c.zip ?? null,
    city: c.city ?? null, federalState: c.federalState, taxNumber: c.taxNumber ?? null, betriebsnummer: c.betriebsnummer ?? null, taxOffice: c.taxOffice ?? null,
    phone: c.phone ?? null, email: c.email ?? null, ibanEnc: c.iban ?? null, bic: c.bic ?? null, bankName: c.bankName ?? null,
    u1Participation: c.u1Participation, logoDocumentId: c.logoId ?? null, version: 1,
  };
}
export type CompanySnapshot = ReturnType<typeof companySnapshot>;

export function masterSnapshot(store: Store, e: Employee) {
  const ins = e.sv.insurerId ? store.insurers.find((i) => i.id === e.sv.insurerId) ?? null : null;
  return {
    employee: {
      id: e.id, personnelNumber: e.personnelNumber, salutation: e.salutation ?? null, firstName: e.firstName, lastName: e.lastName, birthDate: e.birthDate,
      street: e.street ?? null, zip: e.zip ?? null, city: e.city ?? null, country: e.country ?? "DE", department: e.department ?? null,
      costCenter: e.costCenter ?? null, jobTitle: e.jobTitle ?? null, entryDate: e.entryDate, exitDate: e.exitDate ?? null,
    },
    employment: {
      id: "aktuell", validFrom: e.entryDate, employmentType: e.employment.employmentType, payType: e.employment.payType,
      hourlyWage: e.employment.hourlyWage ?? null, monthlySalary: e.employment.monthlySalary ?? null, weeklyHours: e.employment.weeklyHours ?? null,
      vacationDaysPerYear: e.employment.vacationDaysPerYear ?? null,
    },
    tax: {
      taxIdEnc: e.tax.taxId || null, taxClass: e.tax.taxClass, factor: e.tax.factor ?? null, childAllowances: e.tax.childAllowances, denomination: e.tax.denomination,
      federalState: e.tax.federalState, monthlyAllowance: e.tax.monthlyAllowance, monthlyAddition: e.tax.monthlyAddition, minijobFlatTax: e.tax.minijobFlatTax,
      shortTermFlatTax: e.tax.shortTermFlatTax,
    },
    sv: {
      svNumberEnc: e.sv.svNumber || null, healthInsurerName: ins?.name ?? null, healthInsurerBetriebsnummer: ins?.betriebsnummer ?? null,
      kvAdditionalRate: ins?.additionalRate ?? 0, kvKey: e.sv.kvKey, rvKey: e.sv.rvKey, avKey: e.sv.avKey, pvKey: e.sv.pvKey, personGroup: e.sv.personGroup,
      numberOfChildren: e.sv.numberOfChildren, childrenUnder25: e.sv.childrenUnder25, midijob: e.sv.midijob, multipleEmployment: e.sv.multipleEmployment,
      u1Rate: ins?.u1Rate ?? 0, u2Rate: ins?.u2Rate ?? 0,
      privateKvPremium: e.sv.privateKvPremium ?? null, privatePvPremium: e.sv.privatePvPremium ?? null, privateBasisPremium: e.sv.privateBasisPremium ?? null,
    },
    bank: { accountHolder: e.bank.accountHolder || null, ibanEnc: e.bank.iban || null, bic: e.bank.bic || null, bankName: e.bank.bankName || null },
    employmentChangedInMonth: false,
  };
}
export type MasterSnapshot = ReturnType<typeof masterSnapshot>;

/** Kurzer Fingerabdruck der Stamm- und Firmendaten (erkennt Änderungen nach der Berechnung). */
function fingerprint(value: unknown): string {
  const s = JSON.stringify(value);
  let h1 = 0x811c9dc5, h2 = 0x01000193;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 16777619);
    h2 = Math.imul(h2 ^ c, 2246822519);
  }
  return (h1 >>> 0).toString(16).padStart(8, "0") + (h2 >>> 0).toString(16).padStart(8, "0");
}

export function currentMasterHash(store: Store, p: Payslip): string | null {
  const e = store.employees.find((x) => x.id === p.employeeId);
  if (!e || !store.company) return null;
  return fingerprint({ m: masterSnapshot(store, e), c: companySnapshot(store.company), logo: store.company.logoId ? store.logos[store.company.logoId]?.length : 0 });
}

/** Wurden Stamm- oder Firmendaten nach der Berechnung geändert? */
export function isStale(store: Store, p: Payslip): boolean {
  return !!p.result && p.status === "ENTWURF" && p.masterHash !== currentMasterHash(store, p);
}

// ---------------------------------------------------------------------------
// Lohnartenkatalog, Vorgaben
// ---------------------------------------------------------------------------

export function catalog(): Map<string, CatalogEntry> {
  return new Map(DEFAULT_WAGE_TYPES.map((w) => [w.code, { ...w, id: w.code, flatTaxRate: w.flatTaxRate ?? null, defaultPercent: w.defaultPercent ?? null }]));
}

/** Manuell erfassbare Lohnarten (ohne die automatisch erzeugten Systemlohnarten). */
export function manualWageTypes() {
  const system = new Set<string>(Object.values(SYSTEM_WAGE_CODES));
  return DEFAULT_WAGE_TYPES.filter((w) => !system.has(w.code)).sort((a, b) => a.sortOrder - b.sortOrder);
}

export function defaultTime(): TimeInput {
  const cat = catalog();
  return timeInputSchema.parse({
    sundayPercent: cat.get("300")?.defaultPercent ?? 50,
    holidayPercent: cat.get("310")?.defaultPercent ?? 125,
    nightPercent: cat.get("320")?.defaultPercent ?? 25,
  });
}

export const PARAM_YEARS = Object.keys(BUILTIN_PARAMETERS).map(Number).sort();

// ---------------------------------------------------------------------------
// Jahreswerte, Urlaub
// ---------------------------------------------------------------------------

function finalized(store: Store, employeeId: string, year: number, beforeMonth: number) {
  return store.payslips.filter((p) => p.employeeId === employeeId && p.year === year && p.month < beforeMonth && p.status === "ABGESCHLOSSEN" && p.result);
}

export function yearToDate(store: Store, e: Employee, year: number, beforeMonth: number) {
  const rows = finalized(store, e.id, year, beforeMonth);
  const ytd = sumYearToDate(rows.map((r) => r.result!));
  ytd.complete = new Set(rows.map((r) => r.month)).size >= expectedPriorMonths(e.entryDate, year, beforeMonth);
  return ytd;
}

function previousYearData(store: Store, e: Employee, year: number, month: number) {
  if (month > 3 || e.entryDate >= iso(year, 1, 1)) return null;
  const ytd = yearToDate(store, e, year - 1, 13);
  const withAssignments = addPreviousYearAssignments(ytd, finalized(store, e.id, year, month).map((p) => p.result!));
  const last = store.payslips
    .filter((p) => p.employeeId === e.id && p.year === year - 1 && p.status === "ABGESCHLOSSEN")
    .sort((a, b) => b.month - a.month)[0];
  return { params: BUILTIN_PARAMETERS[year - 1] ?? null, ytd: withAssignments, kvAdditionalRate: last?.master?.sv.kvAdditionalRate ?? null };
}

/** Urlaubsstand zum Monatsende: Anspruch aus der Personalakte, genommene Tage aus den Abrechnungen. */
export function vacationSummary(store: Store, p: Payslip) {
  const e = store.employees.find((x) => x.id === p.employeeId);
  if (!e) return null;
  const entitlement = e.employment.vacationDaysPerYear ?? 0;
  const carryOver = e.vacationCarryOver?.[String(p.year)] ?? 0;
  const earlier = finalized(store, e.id, p.year, p.month).reduce((s, x) => s + (x.input.time.vacationDays ?? 0), 0);
  const takenInMonth = p.input.time.vacationDays ?? 0;
  const taken = earlier + takenInMonth;
  if (!entitlement && !carryOver && !taken) return null;
  return { carryOver, entitlement, takenInMonth, taken, remaining: entitlement + carryOver - taken };
}

// ---------------------------------------------------------------------------
// Berechnung (entspricht calculatePayslip der Server-Version)
// ---------------------------------------------------------------------------

export class UserError extends Error {}

export function calculate(store: Store, p: Payslip): Payslip {
  if (p.status !== "ENTWURF") throw new UserError("Abgeschlossene Abrechnungen sind unveränderlich. Bitte eine Korrektur anlegen.");
  if (!store.company) throw new UserError("Bitte zuerst die Firmendaten erfassen.");
  const e = store.employees.find((x) => x.id === p.employeeId);
  if (!e) throw new UserError("Mitarbeiter nicht gefunden.");
  const params = BUILTIN_PARAMETERS[p.year];
  if (!params) throw new UserError(`Für ${p.year} sind keine gesetzlichen Jahresparameter enthalten (verfügbar: ${PARAM_YEARS.join(", ")}).`);
  const start = iso(p.year, p.month, 1);
  const end = iso(p.year, p.month, lastDay(p.year, p.month));
  if (e.entryDate > end || (e.exitDate && e.exitDate < start)) throw new UserError("Der Mitarbeiter ist im gewählten Monat nicht beschäftigt.");

  const time = timeInputSchema.parse(p.input.time);
  const cat = catalog();
  const manual: PayItem[] = (p.input.manualItems ?? []).map((m) => {
    const wt = cat.get(m.code);
    if (!wt) throw new UserError(`Lohnart ${m.code} ist nicht bekannt.`);
    return payItemSchema.parse({
      ...m, wageTypeId: wt.code, name: m.name || wt.name, category: wt.category, unit: wt.unit, taxTreatment: wt.taxTreatment,
      svTreatment: wt.svTreatment, flatTaxRate: wt.flatTaxRate ?? null, sfnKind: wt.sfnKind ?? null, isAutomatic: false,
    });
  });

  const master = masterSnapshot(store, e);
  const company = companySnapshot(store.company);
  const from = e.entryDate > start ? e.entryDate : start;
  const to = e.exitDate && e.exitDate < end ? e.exitDate : end;
  const employedDays = Math.max(0, Math.round((Date.parse(to) - Date.parse(from)) / 86400000) + 1);
  const isMinijob = master.employment.employmentType === "MINIJOB" || master.sv.personGroup === "109";
  const employment = {
    employmentType: master.employment.employmentType, payType: master.employment.payType, hourlyWage: master.employment.hourlyWage,
    monthlySalary: master.employment.monthlySalary, weeklyHours: master.employment.weeklyHours,
  };
  const auto = buildAutomaticItems({ employment, time, isMinijob, employedDays, calendarDays: lastDay(p.year, p.month), catalog: cat });

  const input: PayrollInput = {
    year: p.year,
    month: p.month,
    params,
    employee: { birthDate: master.employee.birthDate, entryDate: master.employee.entryDate, exitDate: master.employee.exitDate },
    employment,
    tax: { ...master.tax, hasTaxId: !!master.tax.taxIdEnc },
    sv: master.sv,
    company: { u1Participation: company.u1Participation },
    items: [...auto.items, ...manual],
    ytd: yearToDate(store, e, p.year, p.month),
    previousYear: previousYearData(store, e, p.year, p.month),
  };
  const result = calculatePayroll(input);
  for (const n of auto.notes) result.issues.push({ level: "WARNING", code: "AUTO_ITEMS", message: n });
  if (time.sickDays > 30) result.issues.push({ level: "WARNING", code: "SICK_LONG", message: "Mehr als 30 Krankheitstage: Entgeltfortzahlung endet nach 6 Wochen (Krankengeld) – bitte prüfen." });
  if (time.otherAbsenceDays > 0) result.issues.push({ level: "INFO", code: "ABSENCE", message: "Sonstige Fehlzeiten werden nur dokumentiert; unbezahlte Fehlzeiten bitte als Lohnart erfassen." });

  return {
    ...p, input: { time, manualItems: manual }, result, master, company, masterHash: currentMasterHash(store, p),
    engineVersion: ENGINE_VERSION, calculatedAt: new Date().toISOString(),
  };
}

// ---------------------------------------------------------------------------
// PDF
// ---------------------------------------------------------------------------

/**
 * PDF einer Abrechnung. Vorlage: Entwürfe nutzen die aktuelle Vorlage der Firma, abgeschlossene
 * Abrechnungen ihre beim Abschließen eingefrorene (reproduzierbar). `opts.template` überschreibt
 * beides (Vorschau im Vorlagen-Editor).
 */
export async function renderPdf(store: Store, p: Payslip, opts: { draft: boolean; finalizedAt?: string | null; template?: PayslipTemplateInput | null }): Promise<Uint8Array> {
  if (!p.result || !p.master || !p.company) throw new UserError("Die Abrechnung wurde noch nicht berechnet.");
  setLogos(store.logos);
  const previous = finalized(store, p.employeeId, p.year, p.month).map((x) => x.result!);
  const out = await renderPayslipPdf({
    payslip: { id: p.id, year: p.year, month: p.month, version: p.version, correctionReason: p.correctionReason ?? null, finalizedAt: opts.finalizedAt ? new Date(opts.finalizedAt) : null },
    result: p.result,
    master: p.master,
    company: p.company,
    vacation: vacationSummary(store, p),
    cumulative: payslipCumulative(previous, p.result),
    draft: opts.draft,
    template: opts.template !== undefined ? opts.template : opts.draft ? store.template ?? null : p.template ?? null,
  });
  return out as unknown as Uint8Array;
}

/**
 * Beispielabrechnung für die Vorschau im Vorlagen-Editor (frei erfundene Person, echte Berechnung).
 * Nutzt Firmendaten und Logo der App, sofern vorhanden.
 */
export function samplePayslip(store: Store, year: number, month: number): { store: Store; payslip: Payslip } {
  const y = BUILTIN_PARAMETERS[year] ? year : PARAM_YEARS[PARAM_YEARS.length - 1]!;
  const company: Company = store.company ?? { name: "Muster GmbH", street: "Beispielstraße 15", zip: "65812", city: "Bad Soden am Taunus", federalState: "HE", u1Participation: true };
  const insurer: Insurer = { id: "beispiel-kk", name: "Muster-BKK", additionalRate: 2.9, u1Rate: 1.6, u2Rate: 0.22 };
  const base = newEmployeeDefaults({ personnelNumber: "1001", federalState: company.federalState, insurerId: insurer.id });
  const employee: Employee = {
    ...base, id: "beispiel-ma", salutation: "Frau", firstName: "Erika", lastName: "Mustermann", birthDate: "1990-04-15",
    street: "Musterstraße 1", zip: "65929", city: "Frankfurt am Main", department: "Verwaltung", costCenter: "100", entryDate: `${y - 2}-01-01`,
    employment: { ...base.employment, monthlySalary: 3500, weeklyHours: 40, vacationDaysPerYear: 30 },
    tax: { ...base.tax, taxId: "86095742719", denomination: "rk", childAllowances: 0.5 },
    sv: { ...base.sv, svNumber: "12150490M502", numberOfChildren: 1, childrenUnder25: 1 },
    bank: { accountHolder: "Erika Mustermann", iban: "DE89370400440532013000", bic: "COBADEFFXXX", bankName: "Musterbank" },
    vacationCarryOver: { [String(y)]: 3 },
  };
  const demo: Store = { ...emptyStore(), company, logos: store.logos, insurers: [insurer], employees: [employee], template: store.template ?? null };
  const item = (code: string, amount: number) => ({ code, name: "", quantity: null, rate: null, percent: null, amount }) as unknown as PayItem;
  const draft: Payslip = {
    id: "beispiel", employeeId: employee.id, year: y, month, version: 1, status: "ENTWURF",
    input: { time: { ...defaultTime(), overtimeHours: 4, vacationDays: 2 }, manualItems: [item("510", 58), item("900", 150)] },
  };
  return { store: demo, payslip: calculate(demo, draft) };
}

export async function sha256Hex(data: Uint8Array): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", data as unknown as ArrayBuffer);
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

// ---------------------------------------------------------------------------
// Anzeige
// ---------------------------------------------------------------------------

const euro = new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR" });
export const formatEuro = (v: number | null | undefined) => euro.format(Number(v ?? 0));

export {
  ENGINE_VERSION, PAYSLIP_SOFTWARE, hasBlockingIssues, baseHourlyRate, contributionGroupKey, defaultsForEmploymentType,
  FEDERAL_STATES, KV_KEYS, RV_KEYS, AV_KEYS, PV_KEYS, PERSON_GROUPS, EMPLOYMENT_TYPES, PAY_TYPES, DENOMINATIONS,
  DEFAULT_WAGE_TYPES, WAGE_CATEGORIES, TAX_TREATMENTS, SV_TREATMENTS, UNITS,
  isValidIban, isValidBic, isValidTaxId, isValidSvNumber, isValidGermanZip, isValidBetriebsnummer, formatIban,
  // Personalakten und CSV-Import
  newEmployeeDefaults, applyEmploymentTypeDefaults, validateEmployeeMasterData,
  planEmployeeImport, applyEmployeeImport, employeeCsvTemplate, employeesToCsv, employeeCsvColumnHelp,
  // PDF-Vorlage
  PAYSLIP_TEXTS, PAYSLIP_FONTS, LOGO_SIZES, LINE_WIDTHS, DEFAULT_PAYSLIP_DESIGN, resolvePayslipTemplate, validatePayslipTemplate, isWinAnsi,
};
