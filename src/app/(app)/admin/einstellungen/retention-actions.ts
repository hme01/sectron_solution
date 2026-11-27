"use server";

import { clientIp, requireActionPermission } from "@/lib/auth/guard";
import { runAction, type ActionResult } from "@/server/action";
import { purgeEmployee } from "@/server/services/retention";

export async function purgeEmployeeAction(id: string): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await requireActionPermission("settings.manage");
    await purgeEmployee(actor, id, await clientIp());
    return { ok: true, message: "Personalakte gelöscht." };
  });
}
