import "server-only";
import { decryptString, encryptString } from "@/lib/crypto";
import { parseDateInput } from "@/lib/utils";
import type { ImportDraft } from "@/lib/import/draft";
import {
  DOCUMENT_KINDS, type Absence, type AbsenceType, type BlockName, type Company, type DocumentEntry, type DocumentKind, type Employee, type HistoryEntry, type ImportRun, type Insurer,
  type Payslip, type PayslipStatus, type Period, type RunRow, type RunStatus, type SvData, type TaxData, type Employment,
} from "@/lib/records/model";
import { refreshCurrent } from "@/lib/records/periods";
import type { CompanySnapshot, MasterSnapshot } from "@/lib/records/snapshot";
import type { Prisma } from "@/generated/prisma/client";

/** Umwandlung zwischen Datenbankzeilen und dem gemeinsamen Datenmodell (`src/lib/records/model.ts`). */

export const iso = (d: Date | null | undefined): string => (d ? d.toISOString().slice(0, 10) : "");
export const toDate = (s: string | null | undefined): Date | null => (s ? parseDateInput(s) : null);
const num = (d: unknown): number | null => (d === null || d === undefined ? null : Number(d));
const nul = (s: string | null | undefined): string | null => (s ? s : null);

/** Gültigkeitsbeginn, solange kein Eintrittsdatum bekannt ist */
export const UNKNOWN_START = "1900-01-01";
const start = (d: Date): string => (iso(d) === UNKNOWN_START ? "" : iso(d));

// ---------------------------------------------------------------------------
// Eindeutige Bezeichnungen: Gelöschte Datensätze geben ihre Nummer bzw. ihren Namen frei
// ---------------------------------------------------------------------------

const RELEASED = /~[a-z0-9]{6}$/i;
export const released = (value: string, id: string) => `${value}~${id.replace(/[^a-z0-9]/gi, "").slice(-6).padStart(6, "0")}`;
export const original = (value: string) => value.replace(RELEASED, "");

/** Abrechnungen im Papierkorb tragen negative Versionen, damit der Monat neu angelegt werden kann. */
export const originalVersion = (v: number) => (v < 0 ? -v % 100 : v);

// ---------------------------------------------------------------------------
// Mitarbeiter
// ---------------------------------------------------------------------------

export const employeeInclude = {
  taxData: true, socialInsurance: true, bankAccount: true, employments: { orderBy: { validFrom: "asc" } }, dataPeriods: { orderBy: { validFrom: "asc" } }, vacationYears: true,
} satisfies Prisma.EmployeeInclude;
export type EmployeeRow = Prisma.EmployeeGetPayload<{ include: typeof employeeInclude }>;

export function employeeFromRow(r: EmployeeRow, today: string): Employee {
  const employments: Period<Employment>[] = r.employments.map((x) => ({
    validFrom: start(x.validFrom),
    value: { employmentType: x.employmentType, payType: x.payType === "HOURLY" ? "HOURLY" : "SALARY", hourlyWage: num(x.hourlyWage), monthlySalary: num(x.monthlySalary), weeklyHours: num(x.weeklyHours), vacationDaysPerYear: num(x.vacationDaysPerYear) },
  }));
  const t = r.taxData, s = r.socialInsurance, b = r.bankAccount;
  const e: Employee = {
    id: r.id, archived: r.status === "ARCHIVED", createdAt: r.createdAt.toISOString(),
    personnelNumber: original(r.personnelNumber), salutation: r.salutation ?? "", firstName: r.firstName, lastName: r.lastName, birthDate: iso(r.birthDate),
    street: r.street ?? "", zip: r.zip ?? "", city: r.city ?? "", country: r.country, email: r.email ?? "", phone: r.phone ?? "",
    department: r.department ?? "", costCenter: r.costCenter ?? "", jobTitle: r.jobTitle ?? "", entryDate: iso(r.entryDate), exitDate: iso(r.exitDate) || null,
    employment: employments[0]?.value ?? { employmentType: "", payType: "SALARY", hourlyWage: null, monthlySalary: null, weeklyHours: null, vacationDaysPerYear: null },
    tax: {
      taxId: decryptString(t?.taxIdEnc) ?? "", taxClass: t?.taxClass ?? 0, factor: num(t?.factor), childAllowances: Number(t?.childAllowances ?? 0), denomination: t?.denomination ?? "",
      federalState: t?.federalState ?? "", monthlyAllowance: Number(t?.monthlyAllowance ?? 0), monthlyAddition: Number(t?.monthlyAddition ?? 0), minijobFlatTax: t?.minijobFlatTax ?? false, shortTermFlatTax: t?.shortTermFlatTax ?? false,
    },
    sv: {
      svNumber: decryptString(s?.svNumberEnc) ?? "", insurerId: s?.healthInsurerId ?? null, kvKey: s?.kvKey ?? "1", rvKey: s?.rvKey ?? "1", avKey: s?.avKey ?? "1", pvKey: s?.pvKey ?? "1",
      personGroup: s?.personGroup ?? "101", numberOfChildren: s?.numberOfChildren ?? 0, childrenUnder25: s?.childrenUnder25 ?? 0, midijob: s?.midijob ?? false, multipleEmployment: s?.multipleEmployment ?? false,
      privateKvPremium: num(s?.privateKvPremium), privatePvPremium: num(s?.privatePvPremium), privateBasisPremium: num(s?.privateBasisPremium),
    },
    bank: { accountHolder: b?.accountHolder ?? "", iban: decryptString(b?.ibanEnc) ?? "", bic: b?.bic ?? "", bankName: b?.bankName ?? "" },
    vacationCarryOver: Object.fromEntries(r.vacationYears.filter((v) => Number(v.carryOverDays)).map((v) => [String(v.year), Number(v.carryOverDays)])),
  };
  if (r.notes) e.note = r.notes;
  const periods: NonNullable<Employee["periods"]> = {};
  if (employments.length > 1) periods.employment = employments;
  for (const block of ["tax", "sv"] as const) {
    const list = r.dataPeriods.filter((p) => p.block === block).map((p) => ({ validFrom: start(p.validFrom), value: JSON.parse(decryptString(p.dataEnc)!) }));
    if (list.length > 1) (periods as Record<BlockName, unknown>)[block] = list;
  }
  if (Object.keys(periods).length) {
    e.periods = periods;
    refreshCurrent(e, today);
  }
  return e;
}

export function employeeData(e: Employee) {
  return {
    personnelNumber: e.personnelNumber, salutation: nul(e.salutation), firstName: e.firstName, lastName: e.lastName, birthDate: toDate(e.birthDate), street: nul(e.street), zip: nul(e.zip),
    city: nul(e.city), country: e.country || "DE", email: nul(e.email), phone: nul(e.phone), department: nul(e.department), costCenter: nul(e.costCenter), jobTitle: nul(e.jobTitle),
    entryDate: toDate(e.entryDate), exitDate: toDate(e.exitDate), notes: nul(e.note),
  };
}
export function employmentData(v: Employment) {
  return { employmentType: v.employmentType, payType: v.payType, hourlyWage: v.hourlyWage ?? null, monthlySalary: v.monthlySalary ?? null, weeklyHours: v.weeklyHours ?? null, vacationDaysPerYear: v.vacationDaysPerYear ?? null };
}
export function taxRow(t: TaxData) {
  return {
    taxIdEnc: encryptString(t.taxId), taxClass: t.taxClass, factor: t.factor ?? null, childAllowances: t.childAllowances, denomination: t.denomination, federalState: t.federalState,
    monthlyAllowance: t.monthlyAllowance, monthlyAddition: t.monthlyAddition, minijobFlatTax: t.minijobFlatTax, shortTermFlatTax: t.shortTermFlatTax,
  };
}
export function svRow(s: SvData) {
  return {
    svNumberEnc: encryptString(s.svNumber), healthInsurerId: s.insurerId ?? null, kvKey: s.kvKey, rvKey: s.rvKey, avKey: s.avKey, pvKey: s.pvKey, personGroup: s.personGroup,
    numberOfChildren: s.numberOfChildren, childrenUnder25: s.childrenUnder25, midijob: s.midijob, multipleEmployment: s.multipleEmployment,
    privateKvPremium: s.privateKvPremium ?? null, privatePvPremium: s.privatePvPremium ?? null, privateBasisPremium: s.privateBasisPremium ?? null,
  };
}
export const bankRow = (b: Employee["bank"]) => ({ accountHolder: nul(b.accountHolder), ibanEnc: encryptString(b.iban), bic: nul(b.bic), bankName: nul(b.bankName) });

// ---------------------------------------------------------------------------
// Krankenkasse
// ---------------------------------------------------------------------------

export type InsurerRow = Prisma.HealthInsurerGetPayload<{ include: { rates: true } }>;
export function insurerFromRow(r: InsurerRow): Insurer {
  const i: Insurer = {
    id: r.id, name: original(r.name), betriebsnummer: r.betriebsnummer ?? undefined, ik: r.ikNumber, note: r.note, additionalRate: Number(r.additionalRate), u1Rate: Number(r.u1Rate), u2Rate: Number(r.u2Rate),
    generalRate: num(r.generalRate), insolvencyRate: num(r.insolvencyRate), u1Reimbursement: num(r.u1Reimbursement),
  };
  if (r.incomplete) i.incomplete = true;
  if (!r.active) i.inactive = true;
  if (r.rates.length) {
    i.rates = r.rates.map((p) => ({
      validFrom: iso(p.validFrom), validTo: iso(p.validTo) || null, additionalRate: Number(p.additionalRate), u1Rate: Number(p.u1Rate), u2Rate: Number(p.u2Rate),
      generalRate: num(p.generalRate), insolvencyRate: num(p.insolvencyRate), u1Reimbursement: num(p.u1Reimbursement),
    })).sort((a, b) => a.validFrom.localeCompare(b.validFrom));
  }
  return i;
}
export function insurerData(i: Insurer) {
  return {
    name: i.name, betriebsnummer: nul(i.betriebsnummer), ikNumber: nul(i.ik), note: nul(i.note), additionalRate: i.additionalRate, u1Rate: i.u1Rate, u2Rate: i.u2Rate,
    generalRate: i.generalRate ?? null, insolvencyRate: i.insolvencyRate ?? null, u1Reimbursement: i.u1Reimbursement ?? null, incomplete: !!i.incomplete, active: !i.inactive,
  };
}

// ---------------------------------------------------------------------------
// Dokumente: Der „Ablageort“ des gemeinsamen Modells enthält die Kennung der Datenbankzeile
// ---------------------------------------------------------------------------

export const isDocumentKind = (k: string): k is DocumentKind => k in DOCUMENT_KINDS;
const safeName = (s: string) => s.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, "_").slice(-120);
export const documentPath = (folder: "Dokumente" | "Importe", id: string, name: string) => `${folder}/${id}_${safeName(name)}`;
export const documentIdOf = (path: string | null | undefined): string | null => /^(?:Dokumente|Importe)\/([^_/]+)_/.exec(path ?? "")?.[1] ?? null;

export const documentSelect = {
  id: true, kind: true, filename: true, mimeType: true, sizeBytes: true, sha256: true, employeeId: true, insurerId: true, suggestion: true, ocrUsed: true, trashId: true, createdAt: true, createdByName: true,
} satisfies Prisma.DocumentSelect;
export type DocumentRow = Prisma.DocumentGetPayload<{ select: typeof documentSelect }>;
export function documentFromRow(d: DocumentRow, importId: string | null): DocumentEntry {
  return {
    id: d.id, name: d.filename, file: documentPath("Dokumente", d.id, d.filename), mime: d.mimeType, size: d.sizeBytes, sha256: d.sha256, kind: d.kind as DocumentKind, employeeId: d.employeeId, insurerId: d.insurerId,
    importId, uploadedAt: d.createdAt.toISOString(), user: d.createdByName ?? "", suggestion: (d.suggestion as DocumentEntry["suggestion"]) ?? null, ocr: d.ocrUsed,
  };
}

// ---------------------------------------------------------------------------
// Abwesenheiten
// ---------------------------------------------------------------------------

export function absenceFromRow(a: { id: string; employeeId: string; type: string; startDate: Date; endDate: Date; days: unknown; note: string | null }): Absence {
  return { id: a.id, employeeId: a.employeeId, type: a.type as AbsenceType, from: iso(a.startDate), to: iso(a.endDate), days: Number(a.days), ...(a.note ? { note: a.note } : {}) };
}

// ---------------------------------------------------------------------------
// Importvorgänge
// ---------------------------------------------------------------------------

export type RunRowDb = Prisma.ImportRunGetPayload<{ include: { items: true } }>;
export function runFromRow(r: RunRowDb, file: { id: string; kind: string; filename: string } | null, withRows: boolean): ImportRun {
  const own = file?.kind === "IMPORT_FILE", rows = withRows ? runRows(r) : [];
  return {
    id: r.id, fileName: r.filename, sheet: r.sheet ?? undefined, file: file && own ? documentPath("Importe", file.id, file.filename) : null, documentId: file && !own ? file.id : null,
    sha256: r.sha256, size: r.sizeBytes, at: r.createdAt.toISOString(), user: r.createdByName ?? "", kind: r.kind === "INSURERS" ? "INSURERS" : "EMPLOYEES", format: r.format as ImportRun["format"], status: r.status as RunStatus,
    ocr: r.ocrUsed, notes: Array.isArray(r.notes) ? (r.notes as string[]) : [], ignoredColumns: r.ignoredColumns, error: r.error, validFrom: r.validFrom, rows,
    counts: { recognized: r.recognizedCount || rows.length, created: r.createdCount, updated: r.updatedCount, skipped: r.skippedCount, failed: r.errorCount }, appliedAt: r.approvedAt?.toISOString() ?? null,
  };
}

const ACTION: Record<string, NonNullable<RunRow["result"]>["action"]> = { CREATED: "neu", UPDATED: "aktualisiert", SKIPPED: "unverändert" };
function runRows(r: RunRowDb): RunRow[] {
  const raw = decryptString(r.rowsEnc);
  if (raw) {
    const data = JSON.parse(raw) as RunRow[] | ImportDraft;
    // Vorschau einer Version 1.x
    return Array.isArray(data) ? data : data.rows.map(({ line, values, hints, include }) => ({ line, values, include, ...(hints ? { hints } : {}) }));
  }
  // Übernommener Import einer Version 1.x: nur das Ergebnis je Zeile ist gespeichert
  return r.items.filter((i) => i.entityId && ACTION[i.action]).map((i) => ({
    line: i.line, values: {}, include: false,
    result: { action: ACTION[i.action]!, entityId: i.entityId!, label: i.label, at: (r.approvedAt ?? r.createdAt).toISOString(), fields: Array.isArray(i.changes) ? (i.changes as { feld?: string }[]).map((c) => c.feld ?? "").filter(Boolean) : [] },
  }));
}

export function runData(run: ImportRun, withRows: boolean) {
  return {
    kind: run.kind, format: run.format, filename: run.fileName, sheet: run.sheet ?? null, sizeBytes: run.size, sha256: run.sha256, ocrUsed: !!run.ocr, status: run.status, documentId: run.documentId ?? documentIdOf(run.file),
    error: run.error ?? null, validFrom: run.validFrom ?? "", ignoredColumns: run.ignoredColumns, notes: run.notes as Prisma.InputJsonValue,
    recognizedCount: run.counts.recognized, createdCount: run.counts.created, updatedCount: run.counts.updated, skippedCount: run.counts.skipped, errorCount: run.counts.failed,
    ...(withRows ? {
      rowsEnc: encryptString(JSON.stringify(run.rows)),
      employeeIds: run.kind === "EMPLOYEES" ? [...new Set(run.rows.flatMap((r) => [r.result?.entityId, r.target]).filter((x): x is string => !!x))] : [],
    } : {}),
  };
}

// ---------------------------------------------------------------------------
// Abrechnungen
// ---------------------------------------------------------------------------

export const payslipStatus = (s: string): PayslipStatus => (s === "FINALIZED" ? "ABGESCHLOSSEN" : s === "CORRECTED" ? "KORRIGIERT" : "ENTWURF");

/** Momentaufnahme mit Klartext in den *Enc-Feldern (nur innerhalb des Servers bzw. im Sicherungspaket) */
export function openMaster(raw: unknown): MasterSnapshot | null {
  if (!raw) return null;
  const m = structuredClone(raw) as MasterSnapshot & { hash?: string };
  delete m.hash;
  m.tax.taxIdEnc = decryptString(m.tax.taxIdEnc);
  m.sv.svNumberEnc = decryptString(m.sv.svNumberEnc);
  m.bank.ibanEnc = decryptString(m.bank.ibanEnc);
  return m;
}
export function sealMaster<T extends MasterSnapshot>(plain: T): T {
  const m = structuredClone(plain);
  m.tax.taxIdEnc = encryptString(m.tax.taxIdEnc);
  m.sv.svNumberEnc = encryptString(m.sv.svNumberEnc);
  m.bank.ibanEnc = encryptString(m.bank.ibanEnc);
  return m;
}
export const openCompany = (raw: unknown): CompanySnapshot | null => (raw ? { ...(raw as CompanySnapshot), ibanEnc: decryptString((raw as CompanySnapshot).ibanEnc) } : null);
export const sealCompany = (c: CompanySnapshot): CompanySnapshot => ({ ...c, ibanEnc: encryptString(c.ibanEnc) });

export interface LightPayslipRow {
  id: string; employeeId: string; year: number; month: number; version: number; status: string; supersedesId: string | null; correctionReason: string | null; finalizedAt: Date | null; calculatedAt: Date | null;
  trashId: string | null; pdfDocumentId: string | null; vacationDays: number | null; person: MasterSnapshot["employee"] | null; calculated: boolean;
}
/** Abrechnung ohne Berechnungsdaten – genügt für Verknüpfungen, Urlaub, Fristen und Suche. */
export function lightPayslip(p: LightPayslipRow): Payslip {
  return {
    id: p.id, employeeId: p.employeeId, year: p.year, month: p.month, version: originalVersion(p.version), status: payslipStatus(p.status), supersedesId: p.supersedesId, correctionReason: p.correctionReason,
    input: { time: { vacationDays: Number(p.vacationDays ?? 0) }, manualItems: [] } as unknown as Payslip["input"],
    result: p.calculated ? ({} as Payslip["result"]) : null, master: p.person ? ({ employee: p.person } as MasterSnapshot) : null,
    finalizedAt: p.finalizedAt?.toISOString() ?? null, calculatedAt: p.calculatedAt?.toISOString() ?? null, pdfFile: p.pdfDocumentId,
  };
}
export type FullPayslipRow = Prisma.PayslipGetPayload<object>;
export function fullPayslip(p: FullPayslipRow): Payslip {
  return {
    id: p.id, employeeId: p.employeeId, year: p.year, month: p.month, version: originalVersion(p.version), status: payslipStatus(p.status), supersedesId: p.supersedesId, correctionReason: p.correctionReason,
    input: p.input as unknown as Payslip["input"], result: p.result as unknown as Payslip["result"], master: openMaster(p.masterDataSnapshot), company: openCompany(p.companySnapshot),
    engineVersion: p.engineVersion ?? undefined, finalizedAt: p.finalizedAt?.toISOString() ?? null, calculatedAt: p.calculatedAt?.toISOString() ?? null, pdfFile: p.pdfDocumentId, pdfSha256: p.pdfSha256, ...(p.parameterSnapshot ? { parameters: p.parameterSnapshot } : {}),
  };
}

// ---------------------------------------------------------------------------
// Firma, Verlauf
// ---------------------------------------------------------------------------

export const COMPANY_PLACEHOLDER = "Meine Firma (bitte Firmendaten erfassen)";
export function companyFromRow(c: Prisma.CompanyGetPayload<object> | null): Company | null {
  if (!c || c.name === COMPANY_PLACEHOLDER) return null;
  const u = (s: string | null) => s ?? undefined;
  return {
    name: c.name, legalForm: u(c.legalForm), managingDirector: u(c.managingDirector), street: u(c.street), zip: u(c.zip), city: u(c.city), federalState: c.federalState, taxNumber: u(c.taxNumber),
    betriebsnummer: u(c.betriebsnummer), taxOffice: u(c.taxOffice), phone: u(c.phone), email: u(c.email), iban: decryptString(c.ibanEnc) ?? undefined, bic: u(c.bic), bankName: u(c.bankName),
    u1Participation: c.u1Participation, logoId: c.logoDocumentId,
  };
}
export function companyData(c: Company) {
  return {
    name: c.name, legalForm: nul(c.legalForm), managingDirector: nul(c.managingDirector), street: nul(c.street), zip: nul(c.zip), city: nul(c.city), federalState: c.federalState, taxNumber: nul(c.taxNumber),
    betriebsnummer: nul(c.betriebsnummer), taxOffice: nul(c.taxOffice), phone: nul(c.phone), email: nul(c.email), ibanEnc: encryptString(c.iban), bic: nul(c.bic), bankName: nul(c.bankName), u1Participation: c.u1Participation,
  };
}

export type ChangeRow = Prisma.ChangeRecordGetPayload<object>;
export function historyFromRow(c: ChangeRow): HistoryEntry {
  const v = JSON.parse(decryptString(c.valuesEnc) ?? "{}") as { label?: string; from?: string; to?: string };
  return {
    id: c.id, at: c.at.toISOString(), user: c.userName, entity: c.entity as HistoryEntry["entity"], entityId: c.entityId, employeeId: c.employeeId, label: v.label ?? "", field: c.field, header: c.header,
    from: v.from ?? "", to: v.to ?? "", source: c.source as HistoryEntry["source"], importId: c.importId, documentId: c.documentId, validFrom: iso(c.validFrom) || null,
  };
}
export function historyRow(h: HistoryEntry): Prisma.ChangeRecordCreateManyInput {
  return {
    id: h.id, at: new Date(h.at), userName: h.user, entity: h.entity, entityId: h.entityId, employeeId: h.employeeId ?? null, field: h.field, header: h.header,
    valuesEnc: encryptString(JSON.stringify({ label: h.label, from: h.from, to: h.to }))!, source: h.source, importId: h.importId ?? null, documentId: h.documentId ?? null, validFrom: toDate(h.validFrom),
  };
}
