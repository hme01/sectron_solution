"use server";

import { z } from "zod";
import { clientIp, requireActionUser } from "@/lib/auth/guard";
import { runAction, type ActionResult } from "@/server/action";
import { assignDocuments } from "@/server/services/documents";
import { deleteRecords, deletionInfo, purgeTrash, restoreTrash, type RecordType } from "@/server/services/trash";

/** Aktionen, die in mehreren Bereichen gebraucht werden: Löschen, Wiederherstellen, Dokumente zuordnen. */

const idList = z.array(z.string().min(1).max(100)).max(5000);
const recordType = z.enum(["employee", "insurer", "document", "import", "payslip", "absence"]);
const NAMES: Record<RecordType, [string, string]> = {
  employee: ["Mitarbeiter", "Mitarbeiter"], insurer: ["Krankenkasse", "Krankenkassen"], document: ["Dokument", "Dokumente"],
  import: ["Importvorgang", "Importvorgänge"], payslip: ["Entwurf", "Entwürfe"], absence: ["Eintrag", "Einträge"],
};
const count = (n: number, [one, many]: [string, string]) => `${n} ${n === 1 ? one : many}`;

/** Löschen heißt überall: in den Papierkorb. Rechte prüft `deleteRecords` je Datenart. */
export async function deleteRecordsAction(type: RecordType, ids: string[]): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await requireActionUser(), kind = recordType.parse(type);
    const n = await deleteRecords(actor, kind, idList.parse(ids), await clientIp());
    return { ok: true, message: n === 1 ? `${NAMES[kind][0]} gelöscht.` : `${count(n, NAMES[kind])} gelöscht.` };
  });
}

/** Text für die Rückfrage vor dem Löschen von Mitarbeitern: Was gehört dazu, was bleibt? */
export async function employeeDeletionText(ids: string[]): Promise<string> {
  const info = await deletionInfo(await requireActionUser(), idList.parse(ids));
  const parts = [info.drafts ? count(info.drafts, NAMES.payslip) : "", info.documents ? count(info.documents, NAMES.document) : ""].filter(Boolean);
  return `${parts.length ? `Dazugehörig: ${parts.join(" und ")}. ` : ""}Alles kommt in den Papierkorb und lässt sich dort wiederherstellen.${
    info.finalized ? ` ${info.finalized === 1 ? "Die abgeschlossene Abrechnung bleibt" : `Die ${info.finalized} abgeschlossenen Abrechnungen bleiben`} unverändert im Archiv.` : ""}`;
}

export async function restoreTrashAction(ids: string[]): Promise<ActionResult> {
  return runAction(async () => {
    const list = idList.min(1).parse(ids), notes = await restoreTrash(await requireActionUser(), list, await clientIp());
    return { ok: true, message: list.length === 1 ? "Wiederhergestellt." : `${list.length} Datensätze wiederhergestellt.`, ...(notes.length ? { warning: notes.join(" ") } : {}) };
  });
}

/** Endgültig löschen; `null` leert den ganzen Papierkorb. */
export async function purgeTrashAction(ids: string[] | null): Promise<ActionResult> {
  return runAction(async () => {
    const n = await purgeTrash(await requireActionUser(), idList.min(1).nullable().parse(ids), await clientIp());
    return { ok: true, message: ids === null ? "Papierkorb geleert." : `${n === 1 ? "Eintrag" : `${n} Einträge`} endgültig gelöscht.` };
  });
}

/** Dokumente zuordnen bzw. ihre Art ändern */
export async function assignDocumentsAction(ids: string[], to: { employeeId?: string | null; insurerId?: string | null; kind?: string }): Promise<ActionResult> {
  return runAction(async () => {
    await assignDocuments(await requireActionUser(), idList.min(1).parse(ids), to, await clientIp());
    return { ok: true, message: to.kind && to.employeeId === undefined && to.insurerId === undefined ? "Art geändert." : "Zuordnung gespeichert." };
  });
}
