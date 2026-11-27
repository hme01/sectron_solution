import { z } from "zod";
import type { LegalParameters } from "../params/types";

/** Version der Berechnungslogik – wird mit jeder Abrechnung gespeichert. */
export const ENGINE_VERSION = "1.0.0";

// ---------------------------------------------------------------------------
// Eingaben
// ---------------------------------------------------------------------------

/** Zeiterfassung des Abrechnungsmonats (Assistent Schritt 4). */
export const timeInputSchema = z.object({
  regularHours: z.number().min(0).max(744).default(0),
  overtimeHours: z.number().min(0).max(744).default(0),
  sundayHours: z.number().min(0).max(744).default(0),
  holidayHours: z.number().min(0).max(744).default(0),
  nightHours: z.number().min(0).max(744).default(0),
  vacationDays: z.number().min(0).max(31).default(0),
  sickDays: z.number().min(0).max(31).default(0),
  otherAbsenceDays: z.number().min(0).max(31).default(0),
  /** Zuschlagsprozente (Vorgabe aus Lohnart, im Assistenten änderbar) */
  sundayPercent: z.number().min(0).max(300).default(50),
  holidayPercent: z.number().min(0).max(300).default(125),
  nightPercent: z.number().min(0).max(300).default(25),
  overtimePercent: z.number().min(0).max(300).default(0),
});
export type TimeInput = z.infer<typeof timeInputSchema>;

/** Eine Abrechnungsposition (automatisch erzeugt oder manuell erfasst). */
export const payItemSchema = z.object({
  wageTypeId: z.string().nullish(),
  code: z.string().min(1).max(10),
  name: z.string().min(1).max(120),
  category: z.string(),
  unit: z.string().nullish(),
  quantity: z.number().nullish(),
  rate: z.number().nullish(),
  percent: z.number().nullish(),
  /** Betrag; wenn leer, wird quantity × rate (× percent/100) gerechnet */
  amount: z.number().nullish(),
  taxTreatment: z.enum(["LAUFEND", "SONSTIGER_BEZUG", "STEUERFREI", "PAUSCHAL", "SFN", "FREIGRENZE_50", "NETTO"]),
  svTreatment: z.enum(["LAUFEND", "EINMALIG", "FREI", "SFN", "FREIGRENZE_50", "NETTO"]),
  flatTaxRate: z.number().nullish(),
  sfnKind: z.enum(["SONNTAG", "FEIERTAG", "FEIERTAG_SPEZIAL", "NACHT", "NACHT_0_4"]).nullish(),
  isAutomatic: z.boolean().default(false),
});
export type PayItem = z.infer<typeof payItemSchema>;

export interface EmployeeData {
  birthDate: string; // YYYY-MM-DD
  entryDate: string;
  exitDate?: string | null;
}

export interface EmploymentData {
  employmentType: string;
  payType: "HOURLY" | "SALARY";
  hourlyWage?: number | null;
  monthlySalary?: number | null;
  weeklyHours?: number | null;
}

export interface TaxData {
  taxClass: number;
  factor?: number | null;
  childAllowances: number;
  denomination: string;
  federalState: string;
  monthlyAllowance: number;
  monthlyAddition: number;
  minijobFlatTax: boolean;
  /** Kurzfristige Beschäftigung: Pauschsteuer 25 % statt ELStAM */
  shortTermFlatTax?: boolean;
  hasTaxId: boolean;
}

export interface SocialInsuranceData {
  kvKey: string;
  rvKey: string;
  avKey: string;
  pvKey: string;
  personGroup: string;
  kvAdditionalRate: number;
  numberOfChildren: number;
  childrenUnder25: number;
  midijob: boolean;
  /** Umlagesätze der Krankenkasse in % */
  u1Rate: number;
  u2Rate: number;
  /** Private Kranken-/Pflegeversicherung: Monatsbeiträge in Euro */
  privateKvPremium?: number | null;
  privatePvPremium?: number | null;
  /** Basiskranken-/Pflegepflichtversicherung für die Lohnsteuer (Monatsbetrag) */
  privateBasisPremium?: number | null;
}

/** Vorjahreswerte für die Märzklausel (Einmalzahlungen Januar–März). */
export interface PreviousYearData {
  params: import("../params/types").LegalParameters | null;
  ytd: YearToDate;
  /** KV-Zusatzbeitrag im letzten Abrechnungsmonat des Vorjahres */
  kvAdditionalRate: number | null;
}

/** Kumulierte Vorwerte des Jahres (abgeschlossene Abrechnungen vor diesem Monat). */
export interface YearToDate {
  months: number;
  svDays: number;
  grossTotal: number;
  taxLaufend: number;
  taxSonstig: number;
  kvGross: number;
  rvGross: number;
  avGross: number;
  pvGross: number;
  incomeTax: number;
  solidarity: number;
  churchTax: number;
  flatTax: number;
  svEmployee: number;
  svEmployer: number;
  taxFree: number;
  netPay: number;
  payout: number;
  employerCost: number;
  /** Lückenlose Vorwerte vorhanden (alle Vormonate seit Eintritt abgerechnet)? */
  complete: boolean;
}

export const EMPTY_YTD: YearToDate = {
  months: 0, svDays: 0, grossTotal: 0, taxLaufend: 0, taxSonstig: 0, kvGross: 0, rvGross: 0, avGross: 0, pvGross: 0,
  incomeTax: 0, solidarity: 0, churchTax: 0, flatTax: 0, svEmployee: 0, svEmployer: 0, taxFree: 0, netPay: 0, payout: 0, employerCost: 0,
  complete: true,
};

export interface PayrollInput {
  year: number;
  month: number;
  params: LegalParameters;
  employee: EmployeeData;
  employment: EmploymentData;
  tax: TaxData;
  sv: SocialInsuranceData;
  company: { u1Participation: boolean };
  items: PayItem[];
  ytd: YearToDate;
  previousYear?: PreviousYearData | null;
}

// ---------------------------------------------------------------------------
// Ergebnis
// ---------------------------------------------------------------------------

export type IssueLevel = "BLOCKING" | "WARNING" | "INFO";
export interface Issue {
  level: IssueLevel;
  code: string;
  message: string;
}

export interface ResultLine {
  code: string;
  name: string;
  category: string;
  unit: string | null;
  quantity: number | null;
  rate: number | null;
  percent: number | null;
  amount: number;
  /** Steuer-/SV-rechtliche Behandlung (Lohnartenkatalog) */
  taxTreatment: string;
  svTreatment: string;
  /** Kennzeichen wie auf der Lohnabrechnung: L laufend, S sonstig, F frei, P pauschal */
  taxFlag: string;
  svFlag: string;
  /** Anteil steuerpflichtig laufend / sonstig / steuerfrei / pauschal */
  taxLaufend: number;
  taxSonstig: number;
  taxFree: number;
  taxFlat: number;
  svLaufend: number;
  svEinmal: number;
  svFree: number;
  inGross: boolean;
  isAutomatic: boolean;
}

export interface Contribution {
  gross: number;
  employee: number;
  employer: number;
  /** Beitragssätze in % (AN/AG) */
  employeeRate: number;
  employerRate: number;
}

export interface PayrollResult {
  engineVersion: string;
  regime: "REGULAR" | "MINIJOB" | "MIDIJOB" | "SHORT_TERM";
  taxMethod: "INDIVIDUAL" | "MINIJOB_FLAT" | "SHORT_TERM_FLAT";
  period: {
    year: number;
    month: number;
    from: string;
    to: string;
    calendarDays: number;
    employedDays: number;
    svDays: number;
    taxDays: number;
    partial: boolean;
  };
  lines: ResultLine[];
  totals: {
    grossTotal: number;
    taxGross: number;
    taxLaufend: number;
    taxSonstig: number;
    taxFree: number;
    flatTaxedGross: number;
    svLaufend: number;
    svEinmal: number;
    nonCashBenefits: number;
    netAdditions: number;
    netDeductions: number;
    hoursPaid: number;
  };
  tax: {
    taxClass: number;
    childAllowances: number;
    denomination: string;
    churchRate: number;
    incomeTax: number;
    solidarity: number;
    churchTax: number;
    incomeTaxOther: number;
    solidarityOther: number;
    churchTaxOther: number;
    total: number;
    papName: string | null;
    papVersion: string | null;
    jre4: number | null;
  };
  sv: {
    contributionGroupKey: string;
    personGroup: string;
    kv: Contribution;
    rv: Contribution;
    av: Contribution;
    pv: Contribution;
    employeeTotal: number;
    employerTotal: number;
    pvChildless: boolean;
    pvReductionChildren: number;
    midijob: null | { ae: number; be: number; beEmployee: number; factorF: number; lowerLimit: number; upperLimit: number };
    oneTimePayment: null | { amount: number; kv: number; rv: number; av: number; pv: number; assignedToPreviousYear?: boolean };
    /** Arbeitgeberzuschuss zur privaten Kranken-/Pflegeversicherung */
    privateInsurance: null | { kvPremium: number; pvPremium: number; kvSubsidy: number; pvSubsidy: number; basisPremium: number };
  };
  employer: {
    svEmployer: number;
    u1: number;
    u2: number;
    insolvency: number;
    flatTaxMinijob: number;
    /** Pauschale Lohnsteuer kurzfristige Beschäftigung (25 %) */
    flatTaxShortTerm: number;
    flatTaxOther: number;
    flatSoli: number;
    flatChurchTax: number;
    additionalCosts: number;
    totalCost: number;
  };
  net: {
    netEarnings: number;
    payout: number;
  };
  ytdAfter: YearToDate;
  issues: Issue[];
  explanation: string[];
}
