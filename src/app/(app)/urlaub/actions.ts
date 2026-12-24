"use server";

import { z } from "zod";
import { clientIp, requireActionPermission } from "@/lib/auth/guard";
import { formToObject, runAction, type ActionResult } from "@/server/action";
import { saveAbsence, saveVacationYear } from "@/server/services/vacation";

export async function saveAbsenceAction(fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await requireActionPermission("vacation.edit"), { id, ...raw } = formToObject(fd);
    const r = await saveAbsence(actor, { ...raw, id: id ?? "", to: raw.to ?? raw.from }, await clientIp());
    return { ok: true, message: "Gespeichert.", ...(r.settled ? { warning: "Für diesen Zeitraum ist bereits abgerechnet. Die abgeschlossene Abrechnung bleibt unverändert; falls nötig, legen Sie dort eine Korrektur an." } : {}) };
  });
}

/** Anspruch und Übertrag eines Jahres */
export async function saveVacationYearAction(employeeId: string, year: number, fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await requireActionPermission("vacation.edit"), o = formToObject(fd);
    await saveVacationYear(actor, z.string().min(1).max(100).parse(employeeId), z.number().int().parse(year), { ...o, carryOverDays: o.carryOverDays ?? "0" }, await clientIp());
    return { ok: true, message: "Gespeichert." };
  });
}
