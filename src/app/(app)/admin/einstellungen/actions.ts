"use server";

import { clientIp, requireActionPermission } from "@/lib/auth/guard";
import { formToObject, runAction, type ActionResult } from "@/server/action";
import { saveSecuritySettings, securitySettingsSchema } from "@/server/settings";
import { deleteRatePeriod, saveInsurer } from "@/server/services/insurers";
import { deleteInsurer } from "@/server/services/deletion";
import { createParameterVersion } from "@/server/services/parameters";
import { audit } from "@/server/audit";

export async function saveSecurityAction(fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await requireActionPermission("settings.manage");
    const o = formToObject(fd);
    const value = securitySettingsSchema.parse({
      sessionTimeoutMinutes: Number(o.sessionTimeoutMinutes), sessionMaxHours: Number(o.sessionMaxHours),
      maxFailedLogins: Number(o.maxFailedLogins), lockoutMinutes: Number(o.lockoutMinutes),
      mfaRequiredRoles: fd.getAll("mfaRole").map(String),
    });
    await saveSecuritySettings(value, actor.id);
    await audit({ userId: actor.id, username: actor.username, action: "SETTINGS_SECURITY", entityType: "AppSetting", entityId: "security", summary: "Sicherheitseinstellungen geändert", details: value, ipAddress: await clientIp() });
    return { ok: true, message: "Einstellungen gespeichert." };
  });
}

export async function saveInsurerAction(id: string | null, fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await requireActionPermission("settings.manage");
    await saveInsurer(actor, id, formToObject(fd), await clientIp());
    return { ok: true, message: "Krankenkasse gespeichert." };
  });
}

export async function deleteInsurerAction(id: string, reassignToId: string | null): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await requireActionPermission("settings.manage");
    await deleteInsurer(actor, id, { reassignToId: reassignToId || null }, await clientIp());
    return { ok: true, message: "Krankenkasse gelöscht." };
  });
}

export async function deleteRatePeriodAction(periodId: string): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await requireActionPermission("settings.manage");
    await deleteRatePeriod(actor, periodId, await clientIp());
    return { ok: true, message: "Zeitraum gelöscht." };
  });
}

export async function createParameterVersionAction(year: number, fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await requireActionPermission("settings.manage");
    const v = await createParameterVersion(actor, year, String(fd.get("json") ?? ""), String(fd.get("note") ?? ""), await clientIp());
    return { ok: true, message: `Version ${v} der Jahresparameter ${year} gespeichert.` };
  });
}
