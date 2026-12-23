/**
 * Abrechnung in der Artefakt-Version: ordnet die lokal gespeicherten Stammdaten den Eingaben der
 * gemeinsamen Engine zu (wie `src/server/services/payroll.ts` für die Datenbank). Enthält KEINE
 * eigene Berechnungslogik.
 */
import { calculatePayroll } from "@/lib/payroll/engine/calculate";
import { buildAutomaticItems, type CatalogEntry } from "@/lib/payroll/engine/automatic-items";
import { ENGINE_VERSION, payItemSchema, timeInputSchema, type PayItem, type PayrollInput, type TimeInput } from "@/lib/payroll/engine/types";
import { BUILTIN_PARAMETERS } from "@/lib/payroll/params";
import { DEFAULT_WAGE_TYPES, SYSTEM_WAGE_CODES } from "@/lib/payroll/wage-types";
import { payslipCumulative } from "@/lib/payroll/cumulative";
import { addPreviousYearAssignments, expectedPriorMonths, sumYearToDate } from "@/lib/payroll/ytd";
import { renderPayslipPdf } from "@/lib/pdf/payslip";
import type { PayslipTemplateInput } from "@/lib/pdf/payslip-template";
import { missingMasterData, newEmployeeDefaults } from "@/lib/import/employee-master";
import { effectiveRates } from "@/lib/import/insurer-csv";
import { setLogos } from "../shims/logo";
import {
  UserError, emptyStore, fingerprint, isoDate as iso, lastDayOfMonth as lastDay, monthEnd, monthStart, toInsurerRecord,
  type Company, type Employee, type Insurer, type Payslip, type Store, type VacationSummary,
} from "./model";
import { blockPeriods, periodAt } from "./periods";

// ---------------------------------------------------------------------------
// Momentaufnahmen (wie die Server-Version; *Enc-Felder enthalten hier Klartext,
// denn die Datei liegt ausschließlich lokal auf dem Rechner)
// ---------------------------------------------------------------------------

export function companySnapshot(c: Company) {
  return {
    id: "firma", name: c.name, legalForm: c.legalForm ?? null, managingDirector: c.managingDirector ?? null, street: c.street ?? null, zip: c.zip ?? null,
    city: c.city ?? null, federalState: c.federalState, taxNumber: c.taxNumber ?? null, betriebsnummer: c.betriebsnummer ?? null, taxOffice: c.taxOffice ?? null,
    phone: c.phone ?? null, email: c.email ?? null, ibanEnc: c.iban ?? null, bic: c.bic ?? null, bankName: c.bankName ?? null,
    u1Participation: c.u1Participation, logoDocumentId: c.logoId ?? null, version: 1,
  };
}
export type CompanySnapshot = ReturnType<typeof companySnapshot>;

/** Stichtag eines Abrechnungsmonats: Monatsende bzw. Austritt im Monat. */
function referenceDate(e: Employee, year: number, month: number): string {
  const end = monthEnd(year, month);
  return e.exitDate && e.exitDate < end && e.exitDate >= monthStart(year, month) ? e.exitDate : end;
}

/** Stammdaten, wie sie für den Abrechnungsmonat gelten (Stände nach Gültigkeitsdatum, Sätze der Kasse). */
export function masterSnapshot(store: Store, person: Employee, year: number, month: number) {
  const date = referenceDate(person, year, month);
  const period = periodAt(person, "employment", date);
  const e = { ...person, employment: period.value as Employee["employment"], tax: periodAt(person, "tax", date).value as Employee["tax"], sv: periodAt(person, "sv", date).value as Employee["sv"] };
  const insurer = e.sv.insurerId ? store.insurers.find((i) => i.id === e.sv.insurerId) ?? null : null;
  const rates = insurer ? effectiveRates(toInsurerRecord(insurer), date) : null;
  const ins = insurer && rates ? { name: insurer.name, betriebsnummer: insurer.betriebsnummer, additionalRate: rates.additionalRate, u1Rate: rates.u1Rate, u2Rate: rates.u2Rate } : null;
  return {
    employee: {
      id: e.id, personnelNumber: e.personnelNumber, salutation: e.salutation ?? null, firstName: e.firstName, lastName: e.lastName, birthDate: e.birthDate,
      street: e.street ?? null, zip: e.zip ?? null, city: e.city ?? null, country: e.country ?? "DE", department: e.department ?? null,
      costCenter: e.costCenter ?? null, jobTitle: e.jobTitle ?? null, entryDate: e.entryDate, exitDate: e.exitDate ?? null,
    },
    employment: {
      id: "aktuell", validFrom: period.validFrom || e.entryDate, employmentType: e.employment.employmentType, payType: e.employment.payType,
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
    employmentChangedInMonth: changedInMonth(person, "employment", year, month),
  };
}
export type MasterSnapshot = ReturnType<typeof masterSnapshot>;

/** Beginnt innerhalb des Monats (nicht am Ersten) ein neuer Stand? */
function changedInMonth(e: Employee, block: "employment" | "tax" | "sv", year: number, month: number): boolean {
  const start = monthStart(year, month), end = referenceDate(e, year, month);
  return blockPeriods(e, block).slice(1).some((p) => p.validFrom > start && p.validFrom <= end);
}

export function currentMasterHash(store: Store, p: Payslip): string | null {
  const e = store.employees.find((x) => x.id === p.employeeId);
  if (!e || !store.company) return null;
  return fingerprint({ m: masterSnapshot(store, e, p.year, p.month), c: companySnapshot(store.company), logo: store.company.logoId ? store.logos[store.company.logoId]?.length : 0 });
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
export function vacationSummary(store: Store, p: Payslip): VacationSummary | null {
  if (p.vacation !== undefined && p.status !== "ENTWURF") return p.vacation;
  const e = store.employees.find((x) => x.id === p.employeeId);
  if (!e) return null;
  const entitlement = (periodAt(e, "employment", referenceDate(e, p.year, p.month)).value as Employee["employment"]).vacationDaysPerYear ?? 0;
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

/** Angaben, ohne die für diesen Mitarbeiter im Monat nicht abgerechnet werden kann. */
export function payrollGaps(store: Store, e: Employee, year: number, month: number): string[] {
  const date = referenceDate(e, year, month);
  const at = { ...e, employment: periodAt(e, "employment", date).value as Employee["employment"], tax: periodAt(e, "tax", date).value as Employee["tax"], sv: periodAt(e, "sv", date).value as Employee["sv"] };
  const gaps = missingMasterData(at).filter((m) => m.level === "ABRECHNUNG").map((m) => m.label);
  const insurer = at.sv.insurerId ? store.insurers.find((i) => i.id === at.sv.insurerId) : null;
  if (at.sv.insurerId && !insurer) gaps.push("Krankenkasse (die gespeicherte Kasse gibt es nicht mehr)");
  if (insurer?.incomplete) gaps.push(`Beitragssätze der Krankenkasse ${insurer.name}`);
  return gaps;
}

export function calculate(store: Store, p: Payslip): Payslip {
  if (p.status !== "ENTWURF") throw new UserError("Abgeschlossene Abrechnungen sind unveränderlich. Bitte eine Korrektur anlegen.");
  if (!store.company) throw new UserError("Bitte zuerst die Firmendaten erfassen.");
  const e = store.employees.find((x) => x.id === p.employeeId);
  if (!e) throw new UserError("Mitarbeiter nicht gefunden.");
  const params = BUILTIN_PARAMETERS[p.year];
  if (!params) throw new UserError(`Für ${p.year} sind keine gesetzlichen Jahresparameter enthalten (verfügbar: ${PARAM_YEARS.join(", ")}).`);
  const start = iso(p.year, p.month, 1);
  const end = iso(p.year, p.month, lastDay(p.year, p.month));
  const gaps = payrollGaps(store, e, p.year, p.month);
  if (gaps.length) throw new UserError(`Noch nicht abrechenbar – es fehlt: ${gaps.join(", ")}. Bitte in der Personalakte ergänzen.`);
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

  const master = masterSnapshot(store, e, p.year, p.month);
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
  if (master.employmentChangedInMonth) result.issues.push({ level: "WARNING", code: "EMPLOYMENT_CHANGED", message: "Der Vergütungsstand ändert sich innerhalb des Monats – es wurde der zuletzt gültige Stand verwendet. Ggf. anteilig manuell korrigieren." });
  if (changedInMonth(e, "tax", p.year, p.month)) result.issues.push({ level: "WARNING", code: "TAX_CHANGED", message: "Die Steuermerkmale ändern sich innerhalb des Monats – es wurde der zuletzt gültige Stand verwendet. Bitte prüfen." });
  if (changedInMonth(e, "sv", p.year, p.month)) result.issues.push({ level: "WARNING", code: "SV_CHANGED", message: "Die Angaben zur Sozialversicherung (z. B. Krankenkasse) ändern sich innerhalb des Monats – es wurde der zuletzt gültige Stand verwendet. Bitte prüfen." });
  const insurer = store.insurers.find((i) => i.name === master.sv.healthInsurerName);
  if (insurer && effectiveRates(toInsurerRecord(insurer), referenceDate(e, p.year, p.month)).expired) result.issues.push({ level: "WARNING", code: "INSURER_RATE", message: `Für ${insurer.name} ist der gespeicherte Beitragssatz-Zeitraum abgelaufen – bitte aktuelle Kassendaten eintragen.` });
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
