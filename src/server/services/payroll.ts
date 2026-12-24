import "server-only";
import { z } from "zod";
import { prisma, type Tx } from "@/lib/db";
import { decryptString, keyedHash } from "@/lib/crypto";
import { assertCan, type CurrentUser } from "@/lib/auth/guard";
import { audit } from "@/server/audit";
import { ConflictError, UserError } from "@/server/action";
import { calculatePayroll, hasBlockingIssues } from "@/lib/payroll/engine/calculate";
import { buildAutomaticItems, type CatalogEntry } from "@/lib/payroll/engine/automatic-items";
import {
  ENGINE_VERSION, payItemSchema, timeInputSchema, type PayItem, type PayrollInput, type PayrollResult, type PreviousYearData, type TimeInput, type YearToDate,
} from "@/lib/payroll/engine/types";
import type { TaxTreatment, SvTreatment, SfnKind, WageCategory } from "@/lib/payroll/wage-types";
import { activeParameterSet } from "./parameters";
import { companySnapshot } from "./company";
import { storeDocument } from "./documents";
import { effectiveRates } from "@/lib/import/insurer-csv";
import { renderPayslipPdf } from "@/lib/pdf/payslip";
import type { PayslipTemplateInput } from "@/lib/pdf/payslip-template";
import { getPayslipTemplate } from "@/server/settings";
import { monthAbsences } from "@/lib/records/absences";
import { toInsurerRecord, type Employee } from "@/lib/records/model";
import { changedInMonth, masterSnapshot, payrollGaps, referenceDate, vacationSummary, type MasterSnapshot } from "@/lib/records/snapshot";
import { deletePayslips } from "@/lib/records/trash";
import { sealMaster, toDate } from "@/server/records/mapping";
import { addHistory, changeRecords, readStore } from "@/server/records/store";
import { payslipCumulative } from "@/lib/payroll/cumulative";
import { addPreviousYearAssignments, expectedPriorMonths, sumYearToDate } from "@/lib/payroll/ytd";
import { Prisma } from "@/generated/prisma/client";

// ---------------------------------------------------------------------------
// Eingaben des Assistenten
// ---------------------------------------------------------------------------

export const manualItemSchema = payItemSchema.extend({ isAutomatic: z.literal(false).default(false) });

export const payslipInputSchema = z.object({
  time: timeInputSchema,
  manualItems: z.array(manualItemSchema).max(100).default([]),
  note: z.string().max(1000).optional(),
});
export type PayslipInput = z.infer<typeof payslipInputSchema>;

const EDITABLE: string[] = ["DRAFT", "CALCULATED", "CHECKED"];

function periodBounds(year: number, month: number) {
  return { start: new Date(Date.UTC(year, month - 1, 1)), end: new Date(Date.UTC(year, month, 0)) };
}

async function catalog(): Promise<Map<string, CatalogEntry>> {
  const rows = await prisma.wageType.findMany({ where: { active: true } });
  return new Map(
    rows.map((w) => [
      w.code,
      {
        id: w.id, code: w.code, name: w.name, category: w.category as WageCategory, unit: w.unit as CatalogEntry["unit"],
        taxTreatment: w.taxTreatment as TaxTreatment, svTreatment: w.svTreatment as SvTreatment,
        sfnKind: (w.sfnKind ?? undefined) as SfnKind | undefined, flatTaxRate: w.flatTaxRate ? Number(w.flatTaxRate) : null,
        defaultPercent: w.defaultPercent ? Number(w.defaultPercent) : null,
      },
    ]),
  );
}

// ---------------------------------------------------------------------------
// Jahreswerte
// ---------------------------------------------------------------------------

/** Summiert abgeschlossene Abrechnungen (gültige Versionen) eines Jahres vor einem Monat. */
export async function yearToDate(employeeId: string, year: number, beforeMonth: number, entryDate: Date): Promise<YearToDate> {
  const rows = await prisma.payslip.findMany({
    where: { employeeId, year, month: { lt: beforeMonth }, status: "FINALIZED" },
    select: { month: true, result: true },
  });
  const ytd = sumYearToDate(rows.map((r) => r.result as unknown as PayrollResult).filter(Boolean));
  // Vollständigkeit: alle Monate seit Eintritt (bzw. Jahresbeginn) bis Vormonat abgeschlossen?
  ytd.complete = new Set(rows.map((r) => r.month)).size >= expectedPriorMonths(entryDate.toISOString().slice(0, 10), year, beforeMonth);
  return ytd;
}

/**
 * PDF einer Abrechnung aus den gespeicherten Momentaufnahmen (Ergebnis, Stamm- und Firmendaten)
 * erzeugen – für die Entwurfsvorschau (Wasserzeichen) und beim Abschluss.
 */
export async function renderPayslipFromSnapshots(
  p: { id: string; employeeId: string; year: number; month: number; version: number; correctionReason: string | null; result: unknown; masterDataSnapshot: unknown; companySnapshot: unknown },
  opts: { finalizedAt: Date | null; draft?: boolean; template?: PayslipTemplateInput | null },
): Promise<Buffer> {
  const result = p.result as PayrollResult;
  const previous = await prisma.payslip.findMany({
    where: { employeeId: p.employeeId, year: p.year, month: { lt: p.month }, status: "FINALIZED" },
    select: { result: true },
  });
  const store = await readStore({ onlyEmployees: [p.employeeId] });
  const slip = store.payslips.find((x) => x.id === p.id);
  return renderPayslipPdf({
    payslip: { id: p.id, year: p.year, month: p.month, version: p.version, correctionReason: p.correctionReason, finalizedAt: opts.finalizedAt },
    result,
    master: p.masterDataSnapshot as MasterDataSnapshot,
    company: p.companySnapshot as Awaited<ReturnType<typeof companySnapshot>>,
    vacation: slip ? vacationSummary(store, slip) : null,
    cumulative: payslipCumulative(previous.map((x) => x.result as unknown as PayrollResult).filter(Boolean), result),
    draft: opts.draft,
    template: opts.template !== undefined ? opts.template : await getPayslipTemplate(),
  });
}

/**
 * Vorjahreswerte für die Märzklausel: abgeschlossene Abrechnungen des Vorjahres
 * zuzüglich bereits per Märzklausel dem Vorjahr zugeordneter Einmalzahlungen.
 */
export async function previousYearData(employeeId: string, year: number, month: number, entryDate: Date): Promise<PreviousYearData | null> {
  if (month > 3 || entryDate >= new Date(Date.UTC(year, 0, 1))) return null;
  const ytd = await yearToDate(employeeId, year - 1, 13, entryDate);
  const params = await activeParameterSet(year - 1);
  const assigned = await prisma.payslip.findMany({ where: { employeeId, year, month: { lt: month }, status: "FINALIZED" }, select: { result: true } });
  const withAssignments = addPreviousYearAssignments(ytd, assigned.map((a) => a.result as unknown as PayrollResult).filter(Boolean));
  const last = await prisma.payslip.findFirst({ where: { employeeId, year: year - 1, status: "FINALIZED" }, orderBy: { month: "desc" }, select: { masterDataSnapshot: true } });
  const zb = (last?.masterDataSnapshot as { sv?: { kvAdditionalRate?: number } } | null)?.sv?.kvAdditionalRate ?? null;
  return { params: params?.data ?? null, ytd: withAssignments, kvAdditionalRate: zb };
}

/** Jahreswerte-Tabelle aus allen abgeschlossenen Abrechnungen des Jahres neu berechnen. */
export async function recomputeYearTotals(tx: Tx, employeeId: string, year: number) {
  const rows = await tx.payslip.findMany({ where: { employeeId, year, status: "FINALIZED" }, select: { result: true } });
  const t = {
    months: 0, svDays: 0, grossTotal: 0, taxGross: 0, otherPayments: 0, incomeTax: 0, solidarity: 0, churchTax: 0, flatTax: 0,
    kvGross: 0, rvGross: 0, avGross: 0, pvGross: 0, svEmployee: 0, svEmployer: 0, taxFree: 0, netPay: 0, payout: 0, employerCost: 0,
  };
  for (const r of rows) {
    const res = r.result as unknown as PayrollResult;
    t.months += 1;
    t.svDays += res.period.svDays;
    t.grossTotal += res.totals.grossTotal;
    t.taxGross += res.totals.taxGross;
    t.otherPayments += res.totals.taxSonstig;
    t.incomeTax += res.tax.incomeTax + res.tax.incomeTaxOther;
    t.solidarity += res.tax.solidarity + res.tax.solidarityOther;
    t.churchTax += res.tax.churchTax + res.tax.churchTaxOther;
    t.flatTax += res.employer.flatTaxMinijob + (res.employer.flatTaxShortTerm ?? 0) + res.employer.flatTaxOther;
    t.kvGross += res.sv.kv.gross;
    t.rvGross += res.sv.rv.gross;
    t.avGross += res.sv.av.gross;
    t.pvGross += res.sv.pv.gross;
    t.svEmployee += res.sv.employeeTotal;
    t.svEmployer += res.sv.employerTotal;
    t.taxFree += res.totals.taxFree;
    t.netPay += res.net.netEarnings;
    t.payout += res.net.payout;
    t.employerCost += res.employer.totalCost;
  }
  const data = Object.fromEntries(Object.entries(t).map(([k, v]) => [k, k === "months" || k === "svDays" ? v : Math.round(v * 100) / 100]));
  await tx.employeeYearTotal.upsert({
    where: { employeeId_year: { employeeId, year } },
    create: { employeeId, year, ...data },
    update: data,
  });
}

// ---------------------------------------------------------------------------
// Kontext laden (Stammdaten zum Abrechnungszeitpunkt)
// ---------------------------------------------------------------------------

async function loadContext(employeeId: string, year: number, month: number) {
  const store = await readStore({ onlyEmployees: [employeeId] });
  const e = store.employees[0];
  if (!e) throw new UserError("Mitarbeiter nicht gefunden.");
  const gaps = payrollGaps(store, e, year, month);
  if (gaps.length) throw new UserError(`Für die Abrechnung fehlt noch: ${gaps.join(", ")}. Bitte in der Personalakte ergänzen.`);
  const params = await activeParameterSet(year);
  const company = await companySnapshot();
  const master = masterSnapshot(store, e, year, month);
  const notes: { code: string; message: string }[] = [];
  const insurer = store.insurers.find((i) => i.name === master.sv.healthInsurerName);
  if (insurer && ["1", "3", "9"].includes(master.sv.kvKey) && master.employment.employmentType !== "MINIJOB" && effectiveRates(toInsurerRecord(insurer), referenceDate(e, year, month)).expired) {
    notes.push({ code: "INSURER_RATE", message: `Für ${insurer.name} ist der gespeicherte Beitragssatz-Zeitraum abgelaufen – bitte aktuelle Kassendaten importieren.` });
  }
  if (master.employmentChangedInMonth) notes.push({ code: "EMPLOYMENT_CHANGED", message: "Der Vergütungsstand ändert sich innerhalb des Monats – es wurde der zuletzt gültige Stand verwendet. Ggf. anteilig manuell korrigieren." });
  if (changedInMonth(e, "tax", year, month)) notes.push({ code: "TAX_CHANGED", message: "Die Steuerdaten ändern sich innerhalb des Monats – es wurde der zuletzt gültige Stand verwendet." });
  if (changedInMonth(e, "sv", year, month)) notes.push({ code: "SV_CHANGED", message: "Die Sozialversicherungsdaten bzw. die Krankenkasse ändern sich innerhalb des Monats – es wurde der zuletzt gültige Stand verwendet." });
  // Vergleich über den Klartext: Das Chiffrat ändert sich bei jedem Speichern
  const masterHash = keyedHash(JSON.stringify({ master, company: { ...company, version: 0, ibanEnc: decryptString(company.ibanEnc) } }));
  return { employee: e, entryDate: toDate(e.entryDate)!, exitDate: toDate(e.exitDate), params, company, masterData: sealMaster(master), masterHash, notes };
}

/** Stammdaten in der Abrechnung (`*Enc` verschlüsselt) */
export type MasterDataSnapshot = MasterSnapshot;

// ---------------------------------------------------------------------------
// Workflow
// ---------------------------------------------------------------------------

async function bumpLock(tx: Tx, id: string, lockVersion: number, data: Prisma.PayslipUncheckedUpdateManyInput) {
  const res = await tx.payslip.updateMany({ where: { id, lockVersion }, data: { ...data, lockVersion: { increment: 1 } } });
  if (res.count !== 1) throw new ConflictError("Die Abrechnung wurde zwischenzeitlich von einem anderen Benutzer bearbeitet. Bitte die Seite neu laden.");
}

/** Assistent Schritt 1–3: Entwurf anlegen (oder bestehende offene Abrechnung öffnen). */
export async function createDraft(actor: CurrentUser, employeeId: string, year: number, month: number, ip: string | null): Promise<string> {
  assertCan(actor, "payroll.create");
  if (!Number.isInteger(year) || year < 2000 || year > 2100 || !Number.isInteger(month) || month < 1 || month > 12) throw new UserError("Ungültiger Abrechnungsmonat.");
  const store = await readStore({ onlyEmployees: [employeeId] });
  const e: Employee | undefined = store.employees[0];
  if (!e) throw new UserError("Mitarbeiter nicht gefunden.");
  if (e.archived) throw new UserError("Archivierte Mitarbeiter können nicht abgerechnet werden.");
  const entry = toDate(e.entryDate), exit = toDate(e.exitDate);
  if (!entry) throw new UserError("In der Personalakte fehlt das Eintrittsdatum. Bitte dort ergänzen.");
  const { start, end } = periodBounds(year, month);
  if (entry > end || (exit && exit < start)) throw new UserError("Der Mitarbeiter ist im gewählten Monat nicht beschäftigt.");

  const existing = await prisma.payslip.findFirst({ where: { employeeId, year, month }, orderBy: { version: "desc" } });
  if (existing) return existing.id; // Offene oder abgeschlossene Abrechnung öffnen (Korrektur nur explizit)

  const cat = await catalog();
  const absent = monthAbsences(store, employeeId, year, month);
  const time: TimeInput = timeInputSchema.parse({
    vacationDays: absent.URLAUB,
    sickDays: absent.KRANK,
    otherAbsenceDays: absent.SONSTIGES + absent.SONDERURLAUB,
    sundayPercent: cat.get("300")?.defaultPercent ?? 50,
    holidayPercent: cat.get("310")?.defaultPercent ?? 125,
    nightPercent: cat.get("320")?.defaultPercent ?? 25,
  });
  try {
    const p = await prisma.payslip.create({
      data: { employeeId, year, month, version: 1, status: "DRAFT", input: { time, manualItems: [] }, createdById: actor.id },
    });
    await audit({ userId: actor.id, username: actor.username, action: "PAYSLIP_CREATED", entityType: "Payslip", entityId: p.id, summary: `Abrechnung ${month}/${year} für ${e.personnelNumber} angelegt`, ipAddress: ip });
    return p.id;
  } catch (err) {
    // Gleichzeitiges Anlegen durch zwei Benutzer: Unique-Constraint greift → bestehende öffnen
    const again = await prisma.payslip.findFirst({ where: { employeeId, year, month }, orderBy: { version: "desc" } });
    if (again) return again.id;
    throw err;
  }
}

/** Summenspalten einer Abrechnung aus dem Berechnungsergebnis */
export const payslipAmounts = (result: PayrollResult) => ({
  grossTotal: result.totals.grossTotal,
  taxGross: result.totals.taxGross,
  incomeTax: result.tax.incomeTax + result.tax.incomeTaxOther,
  solidarity: result.tax.solidarity + result.tax.solidarityOther,
  churchTax: result.tax.churchTax + result.tax.churchTaxOther,
  svEmployee: result.sv.employeeTotal,
  svEmployer: result.sv.employerTotal,
  netPay: result.net.netEarnings,
  payout: result.net.payout,
  employerCost: result.employer.totalCost,
});

/** Schritt 4–6: Eingaben speichern und berechnen. */
export async function calculatePayslip(actor: CurrentUser, id: string, lockVersion: number, rawInput: unknown, ip: string | null): Promise<PayrollResult> {
  assertCan(actor, "payroll.create");
  const input = payslipInputSchema.parse(rawInput);
  const p = await prisma.payslip.findUnique({ where: { id } });
  if (!p) throw new UserError("Abrechnung nicht gefunden.");
  if (!EDITABLE.includes(p.status)) throw new UserError("Abgeschlossene Abrechnungen sind unveränderlich. Bitte eine Korrektur anlegen.");
  const ctx = await loadContext(p.employeeId, p.year, p.month);
  const cat = await catalog();
  // Manuelle Positionen gegen den Lohnartenkatalog prüfen (Behandlung kommt immer aus dem Katalog)
  const manual: PayItem[] = input.manualItems.map((m) => {
    const wt = cat.get(m.code);
    if (!wt) throw new UserError(`Lohnart ${m.code} ist nicht (mehr) aktiv.`);
    return {
      ...m, wageTypeId: wt.id ?? null, name: m.name || wt.name, category: wt.category, unit: wt.unit, taxTreatment: wt.taxTreatment,
      svTreatment: wt.svTreatment, flatTaxRate: wt.flatTaxRate ?? null, sfnKind: wt.sfnKind ?? null, isAutomatic: false,
    };
  });

  const { start, end } = periodBounds(p.year, p.month);
  const entry = ctx.entryDate > start ? ctx.entryDate : start;
  const exit = ctx.exitDate && ctx.exitDate < end ? ctx.exitDate : end;
  const employedDays = Math.max(0, Math.round((exit.getTime() - entry.getTime()) / 86400000) + 1);
  const isMinijob = ctx.masterData.employment.employmentType === "MINIJOB" || ctx.masterData.sv.personGroup === "109";
  const auto = buildAutomaticItems({
    employment: { employmentType: ctx.masterData.employment.employmentType, payType: ctx.masterData.employment.payType as "HOURLY" | "SALARY", hourlyWage: ctx.masterData.employment.hourlyWage, monthlySalary: ctx.masterData.employment.monthlySalary, weeklyHours: ctx.masterData.employment.weeklyHours },
    time: input.time,
    isMinijob,
    employedDays,
    calendarDays: end.getUTCDate(),
    catalog: cat,
  });

  if (!ctx.params) throw new UserError(`Für ${p.year} sind keine gesetzlichen Jahresparameter hinterlegt (Einstellungen → Jahresparameter).`);
  const ytd = await yearToDate(p.employeeId, p.year, p.month, ctx.entryDate);
  const previousYear = await previousYearData(p.employeeId, p.year, p.month, ctx.entryDate);
  const engineInput: PayrollInput = {
    year: p.year,
    month: p.month,
    params: ctx.params.data,
    employee: { birthDate: ctx.masterData.employee.birthDate, entryDate: ctx.masterData.employee.entryDate, exitDate: ctx.masterData.employee.exitDate },
    employment: { employmentType: ctx.masterData.employment.employmentType, payType: ctx.masterData.employment.payType as "HOURLY" | "SALARY", hourlyWage: ctx.masterData.employment.hourlyWage, monthlySalary: ctx.masterData.employment.monthlySalary, weeklyHours: ctx.masterData.employment.weeklyHours },
    tax: { ...ctx.masterData.tax, hasTaxId: !!ctx.masterData.tax.taxIdEnc },
    sv: ctx.masterData.sv,
    company: { u1Participation: ctx.company.u1Participation },
    items: [...auto.items, ...manual],
    ytd,
    previousYear,
  };
  const result = calculatePayroll(engineInput);
  for (const n of auto.notes) result.issues.push({ level: "WARNING", code: "AUTO_ITEMS", message: n });
  for (const n of ctx.notes) result.issues.push({ level: "WARNING", ...n });
  if (input.time.sickDays > 30) result.issues.push({ level: "WARNING", code: "SICK_LONG", message: "Mehr als 30 Krankheitstage: Entgeltfortzahlung endet nach 6 Wochen (Krankengeld) – bitte prüfen." });
  if (input.time.otherAbsenceDays > 0) result.issues.push({ level: "INFO", code: "ABSENCE", message: "Sonstige Fehlzeiten werden nur dokumentiert; unbezahlte Fehlzeiten bitte als Lohnart erfassen." });

  const blocking = result.issues.filter((i) => i.level === "BLOCKING");
  await prisma.$transaction(async (tx) => {
    await bumpLock(tx, id, lockVersion, {
      status: "CALCULATED",
      input: input as unknown as Prisma.InputJsonValue,
      result: result as unknown as Prisma.InputJsonValue,
      blockingIssues: blocking.length ? (blocking as unknown as Prisma.InputJsonValue) : Prisma.DbNull,
      parameterSetId: ctx.params!.id,
      parameterSnapshot: ctx.params!.data as unknown as Prisma.InputJsonValue,
      masterDataSnapshot: { ...ctx.masterData, hash: ctx.masterHash } as unknown as Prisma.InputJsonValue,
      companySnapshot: ctx.company as unknown as Prisma.InputJsonValue,
      engineVersion: ENGINE_VERSION,
      ...payslipAmounts(result),
      calculatedAt: new Date(),
      checkedAt: null,
      checkedById: null,
      updatedAt: new Date(),
    });
    await tx.payslipItem.deleteMany({ where: { payslipId: id } });
    await tx.payslipItem.createMany({
      data: result.lines.map((l, i) => {
        const src = [...auto.items, ...manual].find((x) => x.code === l.code && x.name === l.name);
        return {
          payslipId: id, wageTypeId: src?.wageTypeId ?? null, code: l.code, name: l.name, unit: l.unit, quantity: l.quantity, rate: l.rate, percent: l.percent,
          amount: l.amount, taxTreatment: l.taxTreatment ?? src?.taxTreatment ?? "LAUFEND", svTreatment: l.svTreatment ?? src?.svTreatment ?? "LAUFEND", flatTaxRate: src?.flatTaxRate ?? null,
          sfnKind: src?.sfnKind ?? null, isAutomatic: l.isAutomatic, sortOrder: i,
        };
      }),
    });
    await audit({ userId: actor.id, username: actor.username, action: "PAYSLIP_CALCULATED", entityType: "Payslip", entityId: id, summary: `Abrechnung ${p.month}/${p.year} berechnet${blocking.length ? " (mit blockierenden Hinweisen)" : ""}`, ipAddress: ip }, tx);
  });
  return result;
}

/** Schritt 7: Prüfen. Nur ohne blockierende Hinweise und mit aktuellen Stammdaten. */
export async function checkPayslip(actor: CurrentUser, id: string, lockVersion: number, warningsAcknowledged: boolean, ip: string | null) {
  assertCan(actor, "payroll.check");
  const p = await prisma.payslip.findUniqueOrThrow({ where: { id } });
  if (p.status !== "CALCULATED") throw new UserError("Nur berechnete Abrechnungen können geprüft werden.");
  const result = p.result as unknown as PayrollResult | null;
  if (!result) throw new UserError("Die Abrechnung wurde noch nicht berechnet.");
  if (hasBlockingIssues(result)) throw new UserError("Die Abrechnung enthält nicht unterstützte oder fehlerhafte Berechnungsfälle und kann nicht als geprüft markiert werden.");
  if (result.issues.some((i) => i.level === "WARNING") && !warningsAcknowledged) {
    throw new UserError("Bitte bestätigen Sie, dass Sie die Warnhinweise geprüft haben.", { acknowledge: "Bitte bestätigen." });
  }
  const ctx = await loadContext(p.employeeId, p.year, p.month);
  const snap = p.masterDataSnapshot as { hash?: string } | null;
  if (snap?.hash !== ctx.masterHash) throw new UserError("Stamm- oder Firmendaten wurden seit der Berechnung geändert. Bitte neu berechnen.");
  await prisma.$transaction(async (tx) => {
    await bumpLock(tx, id, lockVersion, { status: "CHECKED", checkedAt: new Date(), checkedById: actor.id });
    await audit({ userId: actor.id, username: actor.username, action: "PAYSLIP_CHECKED", entityType: "Payslip", entityId: id, summary: `Abrechnung ${p.month}/${p.year} geprüft`, ipAddress: ip }, tx);
  });
}

/** Schritt 8: Abschließen – PDF erzeugen und unveränderlich archivieren. */
export async function finalizePayslip(actor: CurrentUser, id: string, lockVersion: number, ip: string | null) {
  assertCan(actor, "payroll.finalize");
  const p = await prisma.payslip.findUniqueOrThrow({ where: { id }, include: { employee: true } });
  if (p.status !== "CHECKED") throw new UserError("Nur geprüfte Abrechnungen können abgeschlossen werden.");
  const result = p.result as unknown as PayrollResult;
  if (hasBlockingIssues(result)) throw new UserError("Blockierende Hinweise vorhanden.");
  const ctx = await loadContext(p.employeeId, p.year, p.month);
  const snap = p.masterDataSnapshot as { hash?: string } | null;
  if (snap?.hash !== ctx.masterHash) throw new UserError("Stamm- oder Firmendaten wurden seit der Berechnung geändert. Bitte neu berechnen und prüfen.");

  const finalizedAt = new Date();
  const pdf = await renderPayslipFromSnapshots(p, { finalizedAt });
  await prisma.$transaction(async (tx) => {
    const doc = await storeDocument({ kind: "PAYSLIP_PDF", filename: `Lohnabrechnung_${p.year}-${String(p.month).padStart(2, "0")}_${p.employee.personnelNumber}_v${p.version}.pdf`, mimeType: "application/pdf", data: pdf, employeeId: p.employeeId, createdById: actor.id }, tx);
    await bumpLock(tx, id, lockVersion, { status: "FINALIZED", finalizedAt, finalizedById: actor.id, pdfDocumentId: doc.id, pdfSha256: doc.sha256 });
    if (p.supersedesId) {
      await tx.payslip.update({ where: { id: p.supersedesId }, data: { status: "CORRECTED" } });
    }
    await recomputeYearTotals(tx, p.employeeId, p.year);
    const month = String(p.month).padStart(2, "0");
    await addHistory(tx, actor, {
      entity: "payslip", entityId: id, employeeId: p.employeeId, label: `${p.year}-${month}-${p.employee.personnelNumber}-${p.version}`, field: "status", header: `Abrechnung ${month}/${p.year}`, from: "Entwurf",
      to: p.version > 1 ? `Korrektur Version ${p.version} abgeschlossen` : "abgeschlossen",
    });
    await audit({ userId: actor.id, username: actor.username, action: "PAYSLIP_FINALIZED", entityType: "Payslip", entityId: id, summary: `Abrechnung ${p.month}/${p.year} (${p.employee.personnelNumber}, Version ${p.version}) abgeschlossen`, details: { pdfSha256: doc.sha256 }, ipAddress: ip }, tx);
  });
}

/** Korrektur: neue Version auf Basis der abgeschlossenen Abrechnung (Original bleibt unverändert). */
export async function createCorrection(actor: CurrentUser, id: string, reason: string, ip: string | null): Promise<string> {
  assertCan(actor, "payroll.correct");
  if (!reason || reason.trim().length < 5) throw new UserError("Bitte einen Korrekturgrund angeben.", { reason: "Mindestens 5 Zeichen." });
  const p = await prisma.payslip.findUniqueOrThrow({ where: { id } });
  if (p.status !== "FINALIZED") throw new UserError("Nur abgeschlossene, gültige Abrechnungen können korrigiert werden.");
  const newer = await prisma.payslip.findFirst({ where: { employeeId: p.employeeId, year: p.year, month: p.month, version: { gt: p.version } } });
  if (newer) return newer.id;
  try {
    const c = await prisma.$transaction(async (tx) => {
      const created = await tx.payslip.create({
        data: {
          employeeId: p.employeeId, year: p.year, month: p.month, version: p.version + 1, status: "DRAFT", supersedesId: p.id,
          correctionReason: reason.trim().slice(0, 500), input: p.input as Prisma.InputJsonValue, createdById: actor.id,
        },
      });
      await audit({ userId: actor.id, username: actor.username, action: "PAYSLIP_CORRECTION", entityType: "Payslip", entityId: created.id, summary: `Korrektur ${p.month}/${p.year} Version ${p.version + 1} angelegt`, details: { reason }, ipAddress: ip }, tx);
      return created;
    });
    return c.id;
  } catch (e) {
    const again = await prisma.payslip.findFirst({ where: { employeeId: p.employeeId, year: p.year, month: p.month, version: p.version + 1 } });
    if (again) return again.id;
    throw e;
  }
}

/** Entwürfe in den Papierkorb legen (nie abgeschlossene Abrechnungen innerhalb der Aufbewahrungsfrist). */
export async function discardDrafts(actor: CurrentUser, ids: string[], ip: string | null) {
  assertCan(actor, "payroll.create");
  await changeRecords(actor, (store, meta) => {
    // Abgeschlossenes endgültig zu entfernen ist der Bereinigung vorbehalten (Einstellungen → Datenlöschung)
    if (store.payslips.some((p) => ids.includes(p.id) && p.status !== "ENTWURF")) throw new UserError("Abgeschlossene Abrechnungen sind aufbewahrungspflichtig und können nicht gelöscht werden. Für Änderungen bitte eine Korrektur anlegen.");
    return deletePayslips(store, ids, meta);
  }, {
    after: async (tx, { result }) => {
      for (const t of result) for (const p of t.bundle.payslips ?? []) await audit({ userId: actor.id, username: actor.username, action: "PAYSLIP_DISCARDED", entityType: "Payslip", entityId: p.id, summary: `Entwurf ${p.month}/${p.year} Version ${p.version} in den Papierkorb gelegt`, ipAddress: ip }, tx);
    },
  });
}

/** Spätere Monate bereits abgeschlossen? (Hinweis bei Korrekturen) */
export async function laterFinalizedMonths(employeeId: string, year: number, month: number) {
  return prisma.payslip.count({ where: { employeeId, status: "FINALIZED", OR: [{ year: { gt: year } }, { year, month: { gt: month } }] } });
}
