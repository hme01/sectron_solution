"use server";

import { z } from "zod";
import { clientIp, requireActionPermission } from "@/lib/auth/guard";
import { runAction, type ActionResult } from "@/server/action";
import { savePayslipTemplate } from "@/server/services/payslip-template";

export async function saveTemplateAction(template: unknown, expected: string | null): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await requireActionPermission("settings.manage");
    const { standard } = await savePayslipTemplate(actor, template, z.string().max(40).nullable().parse(expected), await clientIp());
    return { ok: true, message: standard ? "Standardvorlage gilt wieder." : "Vorlage übernommen. Sie gilt ab sofort für Entwürfe und neue Abschlüsse." };
  });
}
