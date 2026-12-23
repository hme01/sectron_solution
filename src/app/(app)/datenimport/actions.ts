"use server";

import { z } from "zod";
import { clientIp, requireActionPermission } from "@/lib/auth/guard";
import { runAction, UserError, type ActionResult } from "@/server/action";
import { applyImport, createImportRun, deleteImportFile, discardImport, updateImportDraft } from "@/server/services/imports";
import type { ImportKind } from "@/lib/import/draft";

const MAX_BYTES = 10 * 1024 * 1024;
const kindSchema = z.enum(["EMPLOYEES", "INSURERS"]).nullable();
const formatSchema = z.enum(["CSV", "PDF"]).nullable();

export async function uploadImportAction(kind: ImportKind | null, format: "CSV" | "PDF" | null, fd: FormData): Promise<ActionResult<{ id: string }>> {
  return runAction(async () => {
    const actor = await requireActionPermission("data.import");
    const file = fd.get("file");
    if (!(file instanceof File) || !file.size) throw new UserError("Bitte eine Datei wählen.");
    if (file.size > MAX_BYTES) throw new UserError("Die Datei ist größer als 10 MB.");
    const data = Buffer.from(await file.arrayBuffer());
    const wantedFormat = formatSchema.parse(format);
    if (wantedFormat && (data.subarray(0, 1024).includes("%PDF-") ? "PDF" : "CSV") !== wantedFormat) {
      throw new UserError(`Bitte eine ${wantedFormat}-Datei wählen.`);
    }
    const id = await createImportRun(actor, { name: file.name, data }, kindSchema.parse(kind), await clientIp());
    return { ok: true, message: "Datei eingelesen. Bitte die Vorschau prüfen.", data: { id } };
  });
}

const changesSchema = z.object({
  rows: z.array(z.object({ line: z.number().int(), values: z.record(z.string().max(60), z.string().max(2000)), include: z.boolean(), confirmed: z.boolean() })).max(600),
  validFrom: z.string().max(10).optional(),
  updateInsuredRates: z.boolean().optional(),
});

export async function saveImportDraftAction(id: string, changes: z.input<typeof changesSchema>): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await requireActionPermission("data.import");
    await updateImportDraft(actor, id, changesSchema.parse(changes));
    return { ok: true, message: "Vorschau aktualisiert." };
  });
}

export async function applyImportAction(id: string, fingerprint: string): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await requireActionPermission("data.import");
    await applyImport(actor, id, fingerprint, await clientIp());
    return { ok: true, message: "Import übernommen." };
  });
}

export async function discardImportAction(id: string): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await requireActionPermission("data.import");
    await discardImport(actor, id, await clientIp());
    return { ok: true, message: "Import verworfen. Es wurde nichts gespeichert." };
  });
}

export async function deleteImportFileAction(id: string): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await requireActionPermission("data.import");
    await deleteImportFile(actor, id, await clientIp());
    return { ok: true, message: "Importdatei gelöscht." };
  });
}
