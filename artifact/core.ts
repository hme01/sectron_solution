/**
 * Kern der Artefakt-Version (Desktop-App in Claude): bündelt die unveränderte Berechnungsengine, den
 * amtlichen Lohnsteuer-PAP, die Jahresparameter, die PDF-Abrechnung und die Datenverwaltung
 * (`src/lib/records/*`, gemeinsam mit der Server-Version) für den Browser.
 *
 * Gebaut mit `npm run artifact:build` → `artifact/dist/core.js` (globale Variable `LohnCore`).
 */
import { renderLohnkontoPdf } from "@/lib/pdf/lohnkonto";
import { renderQuestionnaire } from "@/lib/pdf/questionnaire";
import { DENOMINATIONS } from "@/lib/payroll/sv-keys";
import { UserError, type Employee, type Store } from "@/lib/records/model";
import { masterSnapshot } from "@/lib/records/snapshot";
import { asOf } from "@/lib/records/periods";
import { summarizeContributions, summarizeYear } from "@/lib/payroll/summaries";

export * from "@/lib/records/model";
export * from "@/lib/records/periods";
export * from "@/lib/records/snapshot";
export * from "./lib/payroll";
export * from "@/lib/records/changes";
export * from "@/lib/records/trash";
export * from "@/lib/records/absences";
export * from "@/lib/records/overview";
export * from "@/lib/records/datasets";
export * from "@/lib/records/report-pdf";
export * from "@/lib/records/package";
export * from "@/lib/records/documents";
export * from "@/lib/records/imports";
export * from "./lib/extract";
export * from "@/lib/records/fields";
export { readXlsx, writeXlsx } from "@/lib/records/xlsx";

/** Monatssummen eines Jahres aus abgeschlossenen Abrechnungen */
export function yearOverview(store: Store, year: number) {
  return summarizeYear(store.payslips.filter((p) => p.year === year && p.status === "ABGESCHLOSSEN" && p.result).map((p) => ({ month: p.month, result: p.result! })));
}
/** Beiträge je Krankenkasse eines Monats */
export function monthContributions(store: Store, year: number, month: number) {
  return summarizeContributions(store.payslips.filter((p) => p.year === year && p.month === month && p.status === "ABGESCHLOSSEN" && p.result).map((p) => ({ result: p.result!, insurerName: p.master?.sv.healthInsurerName ?? null })));
}

/** Lohnkonto (Jahresübersicht) als PDF */
export async function lohnkontoPdf(store: Store, employeeId: string, year: number): Promise<Uint8Array> {
  const months = store.payslips.filter((p) => p.employeeId === employeeId && p.year === year && p.status === "ABGESCHLOSSEN" && p.result).sort((a, b) => a.month - b.month);
  const last = months[months.length - 1];
  if (!last) throw new UserError(`Für ${year} gibt es noch keine abgeschlossene Abrechnung.`);
  const e = store.employees.find((x) => x.id === employeeId);
  const m = last.master ?? masterSnapshot(store, asOf(e as Employee, `${year}-12-31`), year, last.month);
  const c = last.company ?? store.company;
  const pdf = await renderLohnkontoPdf({
    year, createdAt: new Date(),
    company: { name: c?.name ?? "", street: c?.street, zip: c?.zip, city: c?.city, taxNumber: c?.taxNumber, betriebsnummer: c?.betriebsnummer },
    employee: {
      personnelNumber: m.employee.personnelNumber, firstName: m.employee.firstName, lastName: m.employee.lastName, birthDate: m.employee.birthDate,
      street: m.employee.street, zip: m.employee.zip, city: m.employee.city, entryDate: m.employee.entryDate, exitDate: m.employee.exitDate,
      taxId: m.tax.taxIdEnc, taxClass: m.tax.taxClass, childAllowances: m.tax.childAllowances, denomination: DENOMINATIONS[m.tax.denomination as keyof typeof DENOMINATIONS] ?? m.tax.denomination,
      svNumber: m.sv.svNumberEnc, healthInsurer: m.sv.healthInsurerName, contributionGroupKey: `${m.sv.kvKey}${m.sv.rvKey}${m.sv.avKey}${m.sv.pvKey}`, personGroup: m.sv.personGroup,
    },
    months: months.map((p) => ({ month: p.month, version: p.version, finalizedAt: p.finalizedAt ? new Date(p.finalizedAt) : null, result: p.result! })),
  });
  return pdf as unknown as Uint8Array;
}

/** Leerer, ausfüllbarer Stammdatenfragebogen */
export async function questionnairePdf(store: Store): Promise<Uint8Array> {
  return (await renderQuestionnaire({ companyName: store.company?.name ?? "" })) as unknown as Uint8Array;
}

export async function sha256Hex(data: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", data as unknown as BufferSource);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

const euro = new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR" });
export const formatEuro = (v: number | null | undefined) => euro.format(Number(v ?? 0));

export { hasBlockingIssues } from "@/lib/payroll/engine/calculate";
export { baseHourlyRate } from "@/lib/payroll/engine/automatic-items";
export { ENGINE_VERSION } from "@/lib/payroll/engine/types";
export { FEDERAL_STATES } from "@/lib/payroll/params/types";
export { DEFAULT_WAGE_TYPES, SV_TREATMENTS, TAX_TREATMENTS, UNITS, WAGE_CATEGORIES } from "@/lib/payroll/wage-types";
export { AV_KEYS, DENOMINATIONS, EMPLOYMENT_TYPES, KV_KEYS, PAY_TYPES, PERSON_GROUPS, PV_KEYS, RV_KEYS, contributionGroupKey, defaultsForEmploymentType } from "@/lib/payroll/sv-keys";
export { PAYSLIP_SOFTWARE } from "@/lib/pdf/payslip";
export { DEFAULT_PAYSLIP_DESIGN, LINE_WIDTHS, LOGO_SIZES, PAYSLIP_FONTS, PAYSLIP_TEXTS, isWinAnsi, resolvePayslipTemplate, validatePayslipTemplate } from "@/lib/pdf/payslip-template";
export { applyEmploymentTypeDefaults, missingMasterData, newEmployeeDefaults, validateEmployeeMasterData } from "@/lib/import/employee-master";
export { EMPLOYEE_CSV_COLUMNS, employeeCsvColumnHelp, parseGermanDate, parseGermanNumber } from "@/lib/import/employee-csv";
export { INSURER_CSV_COLUMNS } from "@/lib/import/insurer-csv";
export { formatIban, isValidBetriebsnummer, isValidBic, isValidGermanZip, isValidIban, isValidSvNumber, isValidTaxId } from "@/lib/validation/identifiers";
