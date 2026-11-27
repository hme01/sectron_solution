"use server";

import { clientIp, requireActionPermission } from "@/lib/auth/guard";
import { formToObject, runAction, type ActionResult } from "@/server/action";
import { saveWageType } from "@/server/services/wage-types";

export async function saveWageTypeAction(id: string | null, fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await requireActionPermission("wagetypes.manage");
    await saveWageType(actor, id, formToObject(fd), await clientIp());
    return { ok: true, message: "Lohnart gespeichert." };
  });
}
