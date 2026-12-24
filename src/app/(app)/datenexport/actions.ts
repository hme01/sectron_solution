"use server";

import { requireActionPermission } from "@/lib/auth/guard";
import { runAction, type ActionResult } from "@/server/action";
import { previewExport, type ExportPreview } from "@/server/services/export";

/** Vorschau: alle Spalten zur Auswahl und die ersten Zeilen */
export async function previewExportAction(request: unknown, key: string): Promise<ActionResult<ExportPreview>> {
  return runAction(async () => ({ ok: true, data: await previewExport(await requireActionPermission("data.export"), request, String(key)) }));
}
