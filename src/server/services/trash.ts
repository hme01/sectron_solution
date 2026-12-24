import "server-only";
import { assertCan, can, type CurrentUser } from "@/lib/auth/guard";
import type { Permission } from "@/lib/auth/permissions";
import { deleteDocuments, deleteEmployees, deleteImports, deleteInsurers, employeeDeletionInfo, purgeTrash as purgeRecords, restoreTrash as restoreRecords } from "@/lib/records/trash";
import type { ChangeMeta, Store, TrashItem } from "@/lib/records/model";
import { prisma } from "@/lib/db";
import { audit } from "@/server/audit";
import { UserError } from "@/server/action";
import { changeRecords, readStore } from "@/server/records/store";
import { discardDrafts } from "./payroll";
import { deleteAbsences } from "./vacation";

/**
 * Löschen, Wiederherstellen, endgültig Entfernen. Gelöschtes liegt mit allen Verknüpfungen im
 * Papierkorb; abgeschlossene Abrechnungen bleiben immer im Archiv.
 */

export type RecordType = TrashItem["type"];
const DELETE_PERMISSION: Record<RecordType, Permission> = { employee: "records.delete", insurer: "settings.manage", document: "documents.edit", import: "data.import", payslip: "payroll.create", absence: "vacation.edit" };
const LABEL: Record<RecordType, [string, string]> = { employee: ["Employee", "Personalakte"], insurer: ["HealthInsurer", "Krankenkasse"], document: ["Document", "Dokument"], import: ["ImportRun", "Importvorgang"], payslip: ["Payslip", "Abrechnung"], absence: ["VacationEntry", "Abwesenheit"] };
const HANDLER = { employee: deleteEmployees, insurer: deleteInsurers, document: deleteDocuments, import: deleteImports } satisfies Partial<Record<RecordType, (s: Store, ids: string[], m: ChangeMeta) => TrashItem[]>>;
export const canDelete = (actor: CurrentUser, type: RecordType) => can(actor, DELETE_PERMISSION[type]);

export async function deleteRecords(actor: CurrentUser, type: RecordType, ids: string[], ip: string | null): Promise<number> {
  assertCan(actor, DELETE_PERMISSION[type]);
  const list = [...new Set(ids)];
  if (!list.length) throw new UserError("Bitte mindestens einen Eintrag auswählen.");
  if (type === "payslip") { await discardDrafts(actor, list, ip); return list.length; }
  if (type === "absence") { await deleteAbsences(actor, list, ip); return list.length; }
  await changeRecords(actor, (store, meta) => HANDLER[type](store, list, meta), {
    // Beim Löschen einer Kasse wird sie in den Personalakten entfernt – dafür braucht es kein eigenes SV-Recht
    trusted: true,
    after: async (tx) => {
      for (const id of list) await audit({ userId: actor.id, username: actor.username, action: `${type.toUpperCase()}_DELETED`, entityType: LABEL[type][0], entityId: id, summary: `${LABEL[type][1]} in den Papierkorb gelegt`, ipAddress: ip }, tx);
    },
  });
  return list.length;
}

/** Was hängt an den Mitarbeitern? (Text für den Löschdialog) */
export async function deletionInfo(actor: CurrentUser, ids: string[]) {
  assertCan(actor, "records.delete");
  return employeeDeletionInfo(await readStore(), ids);
}

export async function listTrash(actor: CurrentUser): Promise<{ id: string; type: RecordType; label: string; detail: string; deletedAt: Date; user: string }[]> {
  assertCan(actor, "records.delete");
  return (await prisma.trashItem.findMany({ orderBy: { deletedAt: "desc" } })).map((t) => ({ id: t.id, type: t.type as RecordType, label: t.label, detail: t.detail, deletedAt: t.deletedAt, user: t.deletedByName }));
}

/** Rückgabe: Hinweise, z. B. zu einer inzwischen neu vergebenen Personalnummer */
export async function restoreTrash(actor: CurrentUser, ids: string[], ip: string | null): Promise<string[]> {
  assertCan(actor, "records.delete");
  return changeRecords(actor, (store, meta) => restoreRecords(store, [...new Set(ids)], meta), {
    trusted: true,
    after: (tx) => audit({ userId: actor.id, username: actor.username, action: "TRASH_RESTORED", entityType: "TrashItem", summary: `${ids.length === 1 ? "1 Eintrag" : `${ids.length} Einträge`} aus dem Papierkorb wiederhergestellt`, ipAddress: ip }, tx),
  });
}

/** Endgültig löschen: Datenbankzeilen, Dateien, Verlauf und Importzeilen der Person. Ohne `ids` der ganze Papierkorb. */
export async function purgeTrash(actor: CurrentUser, ids: string[] | null, ip: string | null): Promise<number> {
  assertCan(actor, "records.purge");
  return changeRecords(actor, (store) => {
    const list = ids ?? store.trash.map((t) => t.id);
    const n = store.trash.filter((t) => list.includes(t.id)).length;
    purgeRecords(store, list);
    return n;
  }, {
    trusted: true, importRows: true,
    after: async (tx, { before, after, result }) => {
      const left = new Set(after.trash.map((t) => t.id));
      for (const t of before.trash) {
        if (!left.has(t.id) && t.bundle.employee) await audit({ userId: actor.id, username: actor.username, action: "EMPLOYEE_DELETED", entityType: "Employee", entityId: t.bundle.employee.id, summary: "Personalakte endgültig gelöscht", ipAddress: ip }, tx);
      }
      if (result) await audit({ userId: actor.id, username: actor.username, action: "TRASH_PURGED", entityType: "TrashItem", summary: `${result === 1 ? "1 Eintrag" : `${result} Einträge`} endgültig gelöscht`, ipAddress: ip }, tx);
    },
  });
}
