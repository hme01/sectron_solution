"use server";

import { z } from "zod";
import { clientIp, requireActionPermission } from "@/lib/auth/guard";
import { formToObject, runAction, type ActionResult } from "@/server/action";
import { deleteRatePeriod, moveInsured, saveInsurer } from "@/server/services/insurers";

const id = z.string().min(1).max(100);

export async function saveInsurerAction(insurerId: string | null, fd: FormData): Promise<ActionResult<{ id: string }>> {
  return runAction(async () => {
    const actor = await requireActionPermission("settings.manage");
    return { ok: true, message: "Krankenkasse gespeichert.", data: { id: await saveInsurer(actor, id.nullable().parse(insurerId), formToObject(fd), await clientIp()) } };
  });
}

export async function deleteRatePeriodAction(insurerId: string, validFrom: string): Promise<ActionResult> {
  return runAction(async () => {
    await deleteRatePeriod(await requireActionPermission("settings.manage"), id.parse(insurerId), z.iso.date().parse(validFrom), await clientIp());
    return { ok: true, message: "Zeitraum gelöscht." };
  });
}

/** Alle Versicherten auf eine andere Kasse umstellen */
export async function moveInsuredAction(fromId: string, fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await requireActionPermission("settings.manage"), to = String(fd.get("to") ?? "");
    if (!to) return { ok: false, error: "Bitte die neue Krankenkasse wählen.", fieldErrors: { to: "Bitte wählen." } };
    const n = await moveInsured(actor, id.parse(fromId), id.parse(to), await clientIp());
    return { ok: true, message: `${n} Mitarbeiter umgestellt.` };
  });
}
