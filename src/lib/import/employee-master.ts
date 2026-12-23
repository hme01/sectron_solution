/**
 * Stammdaten eines Mitarbeiters für die Lohnabrechnung (Personalakte der Einzelplatz-Version)
 * und deren zentrale Prüfung – gemeinsam genutzt vom Formular und vom CSV-Import, damit beide
 * exakt dieselben Regeln anwenden.
 */
import { DENOMINATIONS, EMPLOYMENT_TYPES, KV_KEYS, PERSON_GROUPS, PV_KEYS, RV_KEYS, AV_KEYS, defaultsForEmploymentType, type EmploymentType } from "@/lib/payroll/sv-keys";
import { FEDERAL_STATES } from "@/lib/payroll/params/types";
import { isValidBic, isValidGermanZip, isValidIban, isValidSvNumber, isValidTaxId } from "@/lib/validation/identifiers";

export interface EmployeeMasterData {
  personnelNumber: string; salutation?: string; firstName: string; lastName: string; birthDate: string;
  street?: string; zip?: string; city?: string; country?: string; email?: string; phone?: string; department?: string; costCenter?: string; jobTitle?: string;
  entryDate: string; exitDate?: string | null;
  employment: { employmentType: string; payType: "HOURLY" | "SALARY"; hourlyWage?: number | null; monthlySalary?: number | null; weeklyHours?: number | null; vacationDaysPerYear?: number | null };
  tax: { taxId?: string; taxClass: number; factor?: number | null; childAllowances: number; denomination: string; federalState: string; monthlyAllowance: number; monthlyAddition: number; minijobFlatTax: boolean; shortTermFlatTax: boolean };
  sv: {
    svNumber?: string; insurerId?: string | null; kvKey: string; rvKey: string; avKey: string; pvKey: string; personGroup: string;
    numberOfChildren: number; childrenUnder25: number; midijob: boolean; multipleEmployment: boolean;
    privateKvPremium?: number | null; privatePvPremium?: number | null; privateBasisPremium?: number | null;
  };
  bank: { accountHolder?: string; iban?: string; bic?: string; bankName?: string };
  /** Resturlaub aus dem Vorjahr je Kalenderjahr */
  vacationCarryOver?: Record<string, number>;
}

/** Personalakte mit Kennung (lokale Datei) */
export interface StoredEmployee extends EmployeeMasterData {
  id: string;
  archived?: boolean;
}

export interface InsurerData {
  id: string; name: string; betriebsnummer?: string; additionalRate: number; u1Rate: number; u2Rate: number;
  /** Beitragssätze sind noch nicht bekannt (Kasse stammt nur aus einem Namen) – so darf nicht abgerechnet werden */
  incomplete?: boolean;
}

/** Feldname wie im Formular (z. B. "tax.taxId") und deutsche Meldung */
export interface FieldError { field: string; message: string }

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
export function isIsoDate(s: string | null | undefined): s is string {
  if (!s || !ISO_DATE.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

/** Neue, leere Personalakte mit den Vorgaben des Formulars (Vollzeit, Gehalt, StKl. 1, keine Kirchensteuer). */
export function newEmployeeDefaults(o: { personnelNumber: string; federalState: string; insurerId?: string | null }): EmployeeMasterData {
  return {
    personnelNumber: o.personnelNumber, salutation: "", firstName: "", lastName: "", birthDate: "", entryDate: "", exitDate: null, country: "DE",
    employment: { employmentType: "VOLLZEIT", payType: "SALARY", hourlyWage: null, monthlySalary: null, weeklyHours: 40, vacationDaysPerYear: 30 },
    tax: { taxId: "", taxClass: 1, factor: null, childAllowances: 0, denomination: "--", federalState: o.federalState, monthlyAllowance: 0, monthlyAddition: 0, minijobFlatTax: false, shortTermFlatTax: false },
    sv: {
      svNumber: "", insurerId: o.insurerId ?? null, kvKey: "1", rvKey: "1", avKey: "1", pvKey: "1", personGroup: "101", numberOfChildren: 0, childrenUnder25: 0,
      midijob: false, multipleEmployment: false, privateKvPremium: null, privatePvPremium: null, privateBasisPremium: null,
    },
    bank: { accountHolder: "", iban: "", bic: "", bankName: "" },
    vacationCarryOver: {},
  };
}

/**
 * Setzt die zur Beschäftigungsart passenden Vorgaben (SV-Schlüssel, Personengruppe, Übergangsbereich,
 * Pauschsteuer, Vergütungsart) – wie die Auswahl im Formular.
 */
export function applyEmploymentTypeDefaults(e: EmployeeMasterData, type: EmploymentType): void {
  const d = defaultsForEmploymentType(type);
  e.employment.employmentType = type;
  Object.assign(e.sv, { kvKey: d.kvKey, rvKey: d.rvKey, avKey: d.avKey, pvKey: d.pvKey, personGroup: d.personGroup, midijob: d.midijob });
  e.tax.minijobFlatTax = type === "MINIJOB";
  e.tax.shortTermFlatTax = type === "KURZFRISTIG";
  if (type === "MINIJOB" || type === "KURZFRISTIG" || type === "AUSHILFE") e.employment.payType = "HOURLY";
}

const inRange = (v: number | null | undefined, min: number, max: number) => v === null || v === undefined || (Number.isFinite(v) && v >= min && v <= max);

/**
 * Prüft eine Personalakte vollständig. `others` = übrige Personalakten (für Eindeutigkeit von
 * Personalnummer, Steuer-ID und Versicherungsnummer); archivierte zählen nur bei der Personalnummer.
 *
 * `allowMissing`: noch fehlende Angaben sind kein Fehler (die Akte darf schrittweise vervollständigt
 * werden, siehe `missingMasterData`). Falsche Angaben bleiben in jedem Fall Fehler.
 */
export function validateEmployeeMasterData(e: EmployeeMasterData, others: StoredEmployee[] = [], o: { allowMissing?: boolean } = {}): FieldError[] {
  const errs: FieldError[] = [];
  const open = o.allowMissing ? new Set(missingMasterData(e).map((m) => m.field)) : null;
  const add = (field: string, message: string) => {
    if (!open?.has(field)) errs.push({ field, message });
  };
  const active = others.filter((o) => !o.archived);

  if (!e.personnelNumber) add("personnelNumber", "Personalnummer fehlt.");
  else if (e.personnelNumber.length > 20) add("personnelNumber", "Personalnummer: höchstens 20 Zeichen.");
  else if (others.some((o) => o.personnelNumber === e.personnelNumber)) add("personnelNumber", `Personalnummer ${e.personnelNumber} ist bereits vergeben.`);
  if (!e.firstName) add("firstName", "Vorname fehlt.");
  if (!e.lastName) add("lastName", "Nachname fehlt.");
  if (!isIsoDate(e.birthDate)) add("birthDate", e.birthDate ? "Geburtsdatum ist kein gültiges Datum." : "Geburtsdatum fehlt.");
  if (!isIsoDate(e.entryDate)) add("entryDate", e.entryDate ? "Eintrittsdatum ist kein gültiges Datum." : "Eintrittsdatum fehlt.");
  if (e.exitDate && !isIsoDate(e.exitDate)) add("exitDate", "Austrittsdatum ist kein gültiges Datum.");
  else if (e.exitDate && e.entryDate && e.exitDate < e.entryDate) add("exitDate", "Austritt liegt vor dem Eintritt.");
  if (isIsoDate(e.birthDate) && isIsoDate(e.entryDate) && e.birthDate >= e.entryDate) add("birthDate", "Geburtsdatum liegt nicht vor dem Eintritt.");
  if (e.zip && !isValidGermanZip(e.zip)) add("zip", "PLZ: 5 Ziffern.");

  const em = e.employment;
  if (!(em.employmentType in EMPLOYMENT_TYPES)) add("employment.employmentType", "Beschäftigungsart ist unbekannt.");
  if (em.payType !== "SALARY" && em.payType !== "HOURLY") add("employment.payType", "Vergütungsart: Monatsgehalt oder Stundenlohn.");
  if (!inRange(em.monthlySalary, 0, 1_000_000)) add("employment.monthlySalary", "Monatsgehalt: zwischen 0 und 1.000.000 €.");
  if (!inRange(em.hourlyWage, 0, 1000)) add("employment.hourlyWage", "Stundenlohn: zwischen 0 und 1.000 €.");
  if (!inRange(em.weeklyHours, 0, 80)) add("employment.weeklyHours", "Wochenstunden: zwischen 0 und 80.");
  if (!inRange(em.vacationDaysPerYear, 0, 100)) add("employment.vacationDaysPerYear", "Urlaubstage: zwischen 0 und 100.");
  if (em.payType === "SALARY" && !em.monthlySalary) add("employment.monthlySalary", "Monatsgehalt fehlt (Vergütung: Monatsgehalt).");
  if (em.payType === "HOURLY" && !em.hourlyWage) add("employment.hourlyWage", "Stundenlohn fehlt (Vergütung: Stundenlohn).");
  for (const [year, days] of Object.entries(e.vacationCarryOver ?? {})) {
    if (!inRange(days, 0, 100)) add("carry", `Resturlaub ${year}: zwischen 0 und 100 Tagen.`);
  }

  const t = e.tax;
  if (!Number.isInteger(t.taxClass) || t.taxClass < 1 || t.taxClass > 6) add("tax.taxClass", "Steuerklasse: 1 bis 6.");
  if (t.taxId && !isValidTaxId(t.taxId)) add("tax.taxId", "Steuer-ID ist ungültig (11 Ziffern, Prüfziffer).");
  else if (t.taxId) {
    const dup = active.find((o) => o.tax.taxId === t.taxId);
    if (dup) add("tax.taxId", `Steuer-ID ist bereits bei Personalnummer ${dup.personnelNumber} hinterlegt.`);
  }
  if (t.factor !== null && t.factor !== undefined) {
    if (!inRange(t.factor, 0.001, 0.999)) add("tax.factor", "Faktor: zwischen 0,001 und 0,999.");
    if (t.taxClass !== 4) add("tax.factor", "Der Faktor gilt nur in Steuerklasse 4.");
  }
  if (!inRange(t.childAllowances, 0, 20) || Math.round(t.childAllowances * 2) !== t.childAllowances * 2) add("tax.childAllowances", "Kinderfreibeträge: 0 bis 20 in Schritten von 0,5.");
  if (!(t.denomination in DENOMINATIONS)) add("tax.denomination", "Konfession ist unbekannt.");
  if (!(t.federalState in FEDERAL_STATES)) add("tax.federalState", "Bundesland ist unbekannt.");
  if (!inRange(t.monthlyAllowance, 0, 1_000_000)) add("tax.monthlyAllowance", "Freibetrag: nicht negativ.");
  if (!inRange(t.monthlyAddition, 0, 1_000_000)) add("tax.monthlyAddition", "Hinzurechnung: nicht negativ.");
  if (t.minijobFlatTax && t.shortTermFlatTax) add("tax.shortTermFlatTax", "Bitte nur eine Pauschsteuer wählen.");

  const s = e.sv;
  if (s.svNumber && !isValidSvNumber(s.svNumber)) add("sv.svNumber", "Versicherungsnummer ist ungültig (Prüfziffer).");
  else if (s.svNumber) {
    const dup = active.find((o) => o.sv.svNumber === s.svNumber);
    if (dup) add("sv.svNumber", `Versicherungsnummer ist bereits bei Personalnummer ${dup.personnelNumber} hinterlegt.`);
  }
  if (!(s.kvKey in KV_KEYS)) add("sv.kvKey", "KV-Schlüssel ist unbekannt.");
  if (!(s.rvKey in RV_KEYS)) add("sv.rvKey", "RV-Schlüssel ist unbekannt.");
  if (!(s.avKey in AV_KEYS)) add("sv.avKey", "AV-Schlüssel ist unbekannt.");
  if (!(s.pvKey in PV_KEYS)) add("sv.pvKey", "PV-Schlüssel ist unbekannt.");
  if (!(s.personGroup in PERSON_GROUPS)) add("sv.personGroup", "Personengruppe ist unbekannt.");
  if (!Number.isInteger(s.numberOfChildren) || !inRange(s.numberOfChildren, 0, 30)) add("sv.numberOfChildren", "Kinder: ganze Zahl von 0 bis 30.");
  if (!Number.isInteger(s.childrenUnder25) || !inRange(s.childrenUnder25, 0, 30)) add("sv.childrenUnder25", "Kinder unter 25: ganze Zahl von 0 bis 30.");
  if (s.childrenUnder25 > s.numberOfChildren) add("sv.childrenUnder25", "Mehr Kinder unter 25 als Kinder insgesamt.");
  if (["1", "3"].includes(s.kvKey) && !s.insurerId) add("sv.insurerId", "Bei gesetzlicher KV bitte die Krankenkasse wählen.");
  for (const [k, label] of [["privateKvPremium", "PKV-Beitrag"], ["privatePvPremium", "PPV-Beitrag"], ["privateBasisPremium", "Basisbeitrag"]] as const) {
    if (!inRange(s[k], 0, 100_000)) add(`sv.${k}`, `${label}: nicht negativ.`);
  }

  const b = e.bank;
  if (b.iban && !isValidIban(b.iban)) add("bank.iban", "IBAN ist ungültig (Prüfsumme).");
  if (b.bic && !isValidBic(b.bic)) add("bank.bic", "BIC ist ungültig.");
  return errs;
}

/** Noch fehlende Angabe einer Personalakte */
export interface MissingField {
  /** Feldname wie bei `FieldError` */
  field: string;
  label: string;
  /** ABRECHNUNG = ohne diese Angabe ist keine Abrechnung möglich; WICHTIG = bitte nachreichen */
  level: "ABRECHNUNG" | "WICHTIG";
}

/** Fehlende Angaben – nur solche, die für diese Beschäftigung wirklich gebraucht werden. */
export function missingMasterData(e: EmployeeMasterData): MissingField[] {
  const out: MissingField[] = [];
  const add = (field: string, label: string, level: MissingField["level"] = "ABRECHNUNG") => out.push({ field, label, level });
  const flat = e.tax.minijobFlatTax || e.tax.shortTermFlatTax;
  if (!e.birthDate) add("birthDate", "Geburtsdatum");
  if (!e.entryDate) add("entryDate", "Eintrittsdatum");
  if (!e.employment.employmentType) add("employment.employmentType", "Beschäftigungsart");
  if (e.employment.payType === "HOURLY" ? !e.employment.hourlyWage : !e.employment.monthlySalary) {
    if (e.employment.payType === "HOURLY") add("employment.hourlyWage", "Stundenlohn");
    else add("employment.monthlySalary", "Monatsgehalt oder Stundenlohn");
  }
  if (!flat && !e.tax.taxClass) add("tax.taxClass", "Steuerklasse");
  if (!flat && !e.tax.denomination) add("tax.denomination", "Konfession (auch „keine“)");
  if (!e.tax.federalState) add("tax.federalState", "Bundesland");
  if (["1", "3"].includes(e.sv.kvKey) && !e.sv.insurerId) add("sv.insurerId", "Krankenkasse");
  if (!flat && !e.tax.taxId) add("tax.taxId", "Steuer-ID", "WICHTIG");
  if (!e.sv.svNumber) add("sv.svNumber", "SV-Nummer", "WICHTIG");
  if (!e.bank.iban) add("bank.iban", "IBAN", "WICHTIG");
  if (!e.street || !e.zip || !e.city) add(!e.street ? "street" : !e.zip ? "zip" : "city", "Anschrift", "WICHTIG");
  return out;
}
