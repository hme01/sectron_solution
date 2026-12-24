"use server";

import { z } from "zod";
import { clientIp, requireActionPermission } from "@/lib/auth/guard";
import { runAction, type ActionResult } from "@/server/action";
import { applyImport, closeImport, editRun, reopenImport, revertImport } from "@/server/services/imports";

const id = z.string().min(1).max(100);

/** Eine Entscheidung in der Vorschau speichern (siehe `RunEdit`) */
export async function editRunAction(runId: string, edit: unknown): Promise<ActionResult> {
  return runAction(async () => { await editRun(await requireActionPermission("data.import"), id.parse(runId), edit); });
}

/** Geprüfte Zeilen übernehmen; `lines` = nur diese. Rückgabe: Personalakte, wenn es nur eine Person war. */
export async function applyImportAction(runId: string, lines?: number[]): Promise<ActionResult<{ employeeId: string | null }>> {
  return runAction(async () => {
    const actor = await requireActionPermission("data.import");
    const r = await applyImport(actor, id.parse(runId), z.array(z.number().int()).max(20_000).optional().parse(lines), await clientIp());
    const [one, many] = r.kind === "EMPLOYEES" ? ["Mitarbeiter", "Mitarbeiter"] : ["Krankenkasse", "Krankenkassen"];
    const parts = [r.created ? `${r.created} ${r.created === 1 ? one : many} angelegt` : "", r.updated ? `${r.updated} aktualisiert` : "", r.skipped ? `${r.skipped} unverändert` : "", r.open ? `${r.open} noch offen` : ""].filter(Boolean);
    return {
      ok: true, message: `${parts.join(", ") || "Nichts zu übernehmen"}.`, data: { employeeId: r.kind === "EMPLOYEES" ? r.only : null },
      ...(r.newInsurers.length ? { warning: `Neu angelegt: ${r.newInsurers.join(", ")}. Bitte die Beitragssätze in den Einstellungen ergänzen.` } : {}),
    };
  });
}

export async function closeImportAction(runId: string): Promise<ActionResult> {
  return runAction(async () => {
    await closeImport(await requireActionPermission("data.import"), id.parse(runId), await clientIp());
    return { ok: true, message: "Offene Datensätze verworfen." };
  });
}

export async function reopenImportAction(runId: string): Promise<ActionResult> {
  return runAction(async () => {
    await reopenImport(await requireActionPermission("data.import"), id.parse(runId));
    return { ok: true, message: "Der Import ist wieder geöffnet." };
  });
}

export async function revertImportAction(runId: string): Promise<ActionResult> {
  return runAction(async () => {
    const r = await revertImport(await requireActionPermission("data.import", "records.delete"), id.parse(runId), await clientIp());
    return {
      ok: true, message: `${r.reverted} ${r.reverted === 1 ? "Datensatz" : "Datensätze"} zurückgenommen.`,
      ...(r.kept.length ? { warning: `Unverändert geblieben, weil inzwischen bearbeitet oder abgerechnet: ${r.kept.join("; ")}.` } : {}),
    };
  });
}
