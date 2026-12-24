/**
 * Stammdaten, wie sie für einen Abrechnungsmonat gelten: Momentaufnahme für die Abrechnung,
 * Urlaubsstand und fehlende Angaben. Enthält KEINE Berechnungslogik.
 */
import { effectiveRates } from "@/lib/import/insurer-csv";
import { missingMasterData } from "@/lib/import/employee-master";
import { fingerprint, monthEnd, monthStart, toInsurerRecord, type Company, type Employee, type Payslip, type Store, type VacationSummary } from "./model";
import { blockPeriods, periodAt } from "./periods";

// ---------------------------------------------------------------------------
// Momentaufnahmen (*Enc-Felder enthalten hier Klartext: Die Artefakt-Datei liegt ausschließlich
// lokal auf dem Rechner, die Server-Version verschlüsselt beim Speichern in der Datenbank)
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
export function referenceDate(e: Employee, year: number, month: number): string {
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
export function changedInMonth(e: Employee, block: "employment" | "tax" | "sv", year: number, month: number): boolean {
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
// Urlaub, fehlende Angaben
// ---------------------------------------------------------------------------

/** Abgeschlossene, gültige Abrechnungen des Jahres vor diesem Monat. */
export function finalizedPayslips(store: Store, employeeId: string, year: number, beforeMonth: number) {
  return store.payslips.filter((p) => p.employeeId === employeeId && p.year === year && p.month < beforeMonth && p.status === "ABGESCHLOSSEN" && p.result);
}

/** Urlaubsstand zum Monatsende: Anspruch aus der Personalakte, genommene Tage aus den Abrechnungen. */
export function vacationSummary(store: Store, p: Payslip): VacationSummary | null {
  if (p.vacation !== undefined && p.status !== "ENTWURF") return p.vacation;
  const e = store.employees.find((x) => x.id === p.employeeId);
  if (!e) return null;
  const entitlement = e.vacationEntitlement?.[String(p.year)] ?? (periodAt(e, "employment", referenceDate(e, p.year, p.month)).value as Employee["employment"]).vacationDaysPerYear ?? 0;
  const carryOver = e.vacationCarryOver?.[String(p.year)] ?? 0;
  const earlier = finalizedPayslips(store, e.id, p.year, p.month).reduce((s, x) => s + (x.input.time.vacationDays ?? 0), 0);
  const takenInMonth = p.input.time.vacationDays ?? 0;
  const taken = earlier + takenInMonth;
  if (!entitlement && !carryOver && !taken) return null;
  return { carryOver, entitlement, takenInMonth, taken, remaining: entitlement + carryOver - taken };
}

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
