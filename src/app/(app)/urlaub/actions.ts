"use server";

import { clientIp, requireActionPermission } from "@/lib/auth/guard";
import { formToObject, runAction, type ActionResult } from "@/server/action";
import { addVacationEntry, deleteVacationEntry, saveEntitlement } from "@/server/services/vacation";

export async function saveEntitlementAction(employeeId: string, year: number, fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await requireActionPermission("vacation.edit");
    await saveEntitlement(actor, employeeId, year, formToObject(fd), await clientIp());
    return { ok: true, message: "Urlaubsanspruch gespeichert." };
  });
}

export async function addVacationAction(employeeId: string, fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await requireActionPermission("vacation.edit");
    await addVacationEntry(actor, employeeId, formToObject(fd), await clientIp());
    return { ok: true, message: "Urlaub erfasst." };
  });
}

export async function deleteVacationAction(employeeId: string, entryId: string): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await requireActionPermission("vacation.edit");
    await deleteVacationEntry(actor, employeeId, entryId, await clientIp());
    return { ok: true, message: "Eintrag gelöscht." };
  });
}
