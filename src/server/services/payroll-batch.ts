import "server-only";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { assertCan, type CurrentUser } from "@/lib/auth/guard";
import { UserError } from "@/server/action";
import { timeInputSchema, type PayrollResult } from "@/lib/payroll/engine/types";
import { calculatePayslip, checkPayslip, createDraft, finalizePayslip, type PayslipInput } from "./payroll";

/**
 * Sammelabrechnung: mehrere Mitarbeiter eines Monats in einem Schritt erfassen,
 * berechnen, prüfen und abschließen. Jede Zeile wird einzeln über die regulären
 * Workflow-Funktionen verarbeitet (gleiche Prüfungen, Rechte und Sperren);
 * Fehler einer Zeile brechen die übrigen nicht ab.
 */
export interface BatchRowResult {
  employeeId: string;
  payslipId: string | null;
  ok: boolean;
  message: string;
}

const timeFields = timeInputSchema.pick({
  regularHours: true, overtimeHours: true, sundayHours: true, holidayHours: true, nightHours: true, vacationDays: true, sickDays: true, otherAbsenceDays: true,
});

export const batchRowSchema = z.object({
  employeeId: z.string().min(1),
  payslipId: z.string().nullish(),
  lockVersion: z.number().int().nullish(),
  time: timeFields.partial(),
});

const NOT_RECURRING = new Set(["SONDERZAHLUNG", "BONUS"]);

/** Wiederkehrende manuelle Lohnarten des Vormonats (ohne Einmalzahlungen und Vorschüsse). */
export async function previousRecurringItems(employeeId: string, year: number, month: number): Promise<PayslipInput["manualItems"]> {
  const py = month === 1 ? year - 1 : year;
  const pm = month === 1 ? 12 : month - 1;
  const prev = await prisma.payslip.findFirst({ where: { employeeId, year: py, month: pm, status: { not: "CORRECTED" } }, orderBy: { version: "desc" } });
  const items = ((prev?.input as unknown as PayslipInput | null)?.manualItems ?? []);
  return items.filter((i) => !NOT_RECURRING.has(i.category) && i.svTreatment !== "EINMALIG" && i.taxTreatment !== "SONSTIGER_BEZUG" && i.code !== "900");
}

function errorMessage(e: unknown): string {
  if (e instanceof UserError) return e.message;
  if (e instanceof Error && e.name === "ForbiddenError") return e.message;
  return "Unerwarteter Fehler – Details im Protokoll.";
}

export async function batchCalculate(actor: CurrentUser, year: number, month: number, rawRows: unknown, copyPrevious: boolean, ip: string | null): Promise<BatchRowResult[]> {
  assertCan(actor, "payroll.create");
  const rows = z.array(batchRowSchema).max(500).parse(rawRows);
  const results: BatchRowResult[] = [];
  for (const row of rows) {
    let payslipId = row.payslipId ?? null;
    try {
      let lockVersion = row.lockVersion ?? null;
      if (!payslipId) {
        payslipId = await createDraft(actor, row.employeeId, year, month, ip);
        lockVersion = null;
      }
      const p = await prisma.payslip.findUniqueOrThrow({ where: { id: payslipId } });
      if (p.employeeId !== row.employeeId || p.year !== year || p.month !== month) throw new UserError("Abrechnung passt nicht zur Zeile.");
      if (!["DRAFT", "CALCULATED", "CHECKED"].includes(p.status)) {
        results.push({ employeeId: row.employeeId, payslipId, ok: true, message: "bereits abgeschlossen – unverändert" });
        continue;
      }
      const prevInput = p.input as unknown as PayslipInput;
      let manualItems = prevInput?.manualItems ?? [];
      if (copyPrevious && manualItems.length === 0) manualItems = await previousRecurringItems(row.employeeId, year, month);
      const time = timeInputSchema.parse({ ...(prevInput?.time ?? {}), ...row.time });
      const res = await calculatePayslip(actor, payslipId, lockVersion ?? p.lockVersion, { time, manualItems }, ip);
      const blocking = res.issues.filter((i) => i.level === "BLOCKING").length;
      const warnings = res.issues.filter((i) => i.level === "WARNING").length;
      results.push({
        employeeId: row.employeeId, payslipId, ok: blocking === 0,
        message: blocking ? `berechnet – ${blocking} blockierende(r) Hinweis(e)` : `berechnet – Auszahlung ${res.net.payout.toLocaleString("de-DE", { style: "currency", currency: "EUR" })}${warnings ? `, ${warnings} Warnung(en)` : ""}`,
      });
    } catch (e) {
      results.push({ employeeId: row.employeeId, payslipId, ok: false, message: errorMessage(e) });
    }
  }
  return results;
}

export async function batchCheck(actor: CurrentUser, year: number, month: number, acknowledgeWarnings: boolean, ip: string | null): Promise<BatchRowResult[]> {
  assertCan(actor, "payroll.check");
  const list = await prisma.payslip.findMany({ where: { year, month, status: "CALCULATED" }, orderBy: { employee: { lastName: "asc" } } });
  const results: BatchRowResult[] = [];
  for (const p of list) {
    try {
      const r = p.result as unknown as PayrollResult;
      const hasWarnings = r.issues.some((i) => i.level === "WARNING");
      if (hasWarnings && !acknowledgeWarnings) {
        results.push({ employeeId: p.employeeId, payslipId: p.id, ok: false, message: "Warnhinweise vorhanden – Bestätigung erforderlich" });
        continue;
      }
      await checkPayslip(actor, p.id, p.lockVersion, acknowledgeWarnings, ip);
      results.push({ employeeId: p.employeeId, payslipId: p.id, ok: true, message: "geprüft" });
    } catch (e) {
      results.push({ employeeId: p.employeeId, payslipId: p.id, ok: false, message: errorMessage(e) });
    }
  }
  return results;
}

export async function batchFinalize(actor: CurrentUser, year: number, month: number, ip: string | null): Promise<BatchRowResult[]> {
  assertCan(actor, "payroll.finalize");
  const list = await prisma.payslip.findMany({ where: { year, month, status: "CHECKED" }, orderBy: { employee: { lastName: "asc" } } });
  const results: BatchRowResult[] = [];
  for (const p of list) {
    try {
      await finalizePayslip(actor, p.id, p.lockVersion, ip);
      results.push({ employeeId: p.employeeId, payslipId: p.id, ok: true, message: "abgeschlossen, PDF archiviert" });
    } catch (e) {
      results.push({ employeeId: p.employeeId, payslipId: p.id, ok: false, message: errorMessage(e) });
    }
  }
  return results;
}
