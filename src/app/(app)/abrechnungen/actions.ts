"use server";

import { clientIp, requireActionPermission } from "@/lib/auth/guard";
import { runAction, type ActionResult } from "@/server/action";
import { calculatePayslip, checkPayslip, createCorrection, createDraft, discardDrafts, finalizePayslip } from "@/server/services/payroll";

export async function createDraftAction(employeeId: string, year: number, month: number): Promise<ActionResult<{ id: string }>> {
  return runAction(async () => {
    const actor = await requireActionPermission("payroll.create");
    const id = await createDraft(actor, employeeId, year, month, await clientIp());
    return { ok: true, data: { id } };
  });
}

export async function calculateAction(id: string, lockVersion: number, inputJson: string): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await requireActionPermission("payroll.create");
    let raw: unknown;
    try {
      raw = JSON.parse(inputJson);
    } catch {
      return { ok: false, error: "Ungültige Eingaben." };
    }
    const res = await calculatePayslip(actor, id, lockVersion, raw, await clientIp());
    const blocking = res.issues.filter((i) => i.level === "BLOCKING").length;
    return { ok: true, message: blocking ? "Berechnet – es gibt blockierende Hinweise." : "Abrechnung berechnet." };
  });
}

export async function checkAction(id: string, lockVersion: number, fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await requireActionPermission("payroll.check");
    await checkPayslip(actor, id, lockVersion, fd.get("acknowledge") === "on", await clientIp());
    return { ok: true, message: "Abrechnung als geprüft markiert." };
  });
}

export async function finalizeAction(id: string, lockVersion: number): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await requireActionPermission("payroll.finalize");
    await finalizePayslip(actor, id, lockVersion, await clientIp());
    return { ok: true, message: "Abrechnung abgeschlossen und PDF archiviert." };
  });
}

export async function correctionAction(id: string, fd: FormData): Promise<ActionResult<{ id: string }>> {
  return runAction(async () => {
    const actor = await requireActionPermission("payroll.correct");
    const newId = await createCorrection(actor, id, String(fd.get("reason") ?? ""), await clientIp());
    return { ok: true, message: "Korrekturversion angelegt.", data: { id: newId } };
  });
}

export async function discardAction(id: string): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await requireActionPermission("payroll.create");
    await discardDrafts(actor, [id], await clientIp());
    return { ok: true, message: "Entwurf gelöscht." };
  });
}
