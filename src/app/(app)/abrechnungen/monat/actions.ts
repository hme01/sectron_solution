"use server";

import { clientIp, requireActionPermission } from "@/lib/auth/guard";
import { runAction, type ActionResult } from "@/server/action";
import { batchCalculate, batchCheck, batchFinalize, type BatchRowResult } from "@/server/services/payroll-batch";

export async function batchCalculateAction(year: number, month: number, rowsJson: string, copyPrevious: boolean): Promise<ActionResult<BatchRowResult[]>> {
  return runAction(async () => {
    const actor = await requireActionPermission("payroll.create");
    const res = await batchCalculate(actor, year, month, JSON.parse(rowsJson), copyPrevious, await clientIp());
    return { ok: true, message: `${res.filter((r) => r.ok).length} von ${res.length} Abrechnungen berechnet.`, data: res };
  });
}

export async function batchCheckAction(year: number, month: number, acknowledge: boolean): Promise<ActionResult<BatchRowResult[]>> {
  return runAction(async () => {
    const actor = await requireActionPermission("payroll.check");
    const res = await batchCheck(actor, year, month, acknowledge, await clientIp());
    return { ok: true, message: `${res.filter((r) => r.ok).length} von ${res.length} Abrechnungen geprüft.`, data: res };
  });
}

export async function batchFinalizeAction(year: number, month: number): Promise<ActionResult<BatchRowResult[]>> {
  return runAction(async () => {
    const actor = await requireActionPermission("payroll.finalize");
    const res = await batchFinalize(actor, year, month, await clientIp());
    return { ok: true, message: `${res.filter((r) => r.ok).length} von ${res.length} Abrechnungen abgeschlossen.`, data: res };
  });
}
