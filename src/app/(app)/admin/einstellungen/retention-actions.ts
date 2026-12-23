"use server";

import { z } from "zod";
import { clientIp, requireActionPermission } from "@/lib/auth/guard";
import { runAction, type ActionResult } from "@/server/action";
import { purgeEmployee } from "@/server/services/retention";
import { fullReset, purgeArchivedEmployees } from "@/server/services/deletion";

export async function purgeEmployeeAction(id: string): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await requireActionPermission("settings.manage");
    await purgeEmployee(actor, id, await clientIp());
    return { ok: true, message: "Personalakte gelöscht." };
  });
}

const purgeSchema = z.object({
  employeeIds: z.array(z.string().max(100)).max(5000),
  password: z.string().max(500),
  phrase: z.string().max(100),
  declaration: z.boolean(),
});

export async function purgeArchivedAction(input: z.input<typeof purgeSchema>): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await requireActionPermission("settings.manage");
    await purgeArchivedEmployees(actor, purgeSchema.parse(input), await clientIp());
    return { ok: true, message: "Aufbewahrungsunterlagen bereinigt." };
  });
}

const resetSchema = z.object({
  phrase: z.string().max(100),
  password: z.string().max(500),
  includeRetentionBound: z.boolean(),
  declaration: z.boolean(),
  deleteUsers: z.boolean(),
  deleteBackups: z.boolean(),
  createBackup: z.boolean(),
});

export type ResetSummary = { mitarbeiter: number; abrechnungen: number; dokumente: number; krankenkassen: number; benutzer: number; aufbewahrt: number; backups: number };

export async function fullResetAction(input: z.input<typeof resetSchema>): Promise<ActionResult<ResetSummary>> {
  return runAction(async () => {
    const actor = await requireActionPermission("settings.manage");
    const summary = await fullReset(actor, resetSchema.parse(input), await clientIp());
    return { ok: true, message: "Das System wurde zurückgesetzt.", data: summary };
  });
}
