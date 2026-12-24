"use server";

import { z } from "zod";
import { clientIp, requireActionPermission, requireActionUser } from "@/lib/auth/guard";
import { runAction, type ActionResult } from "@/server/action";
import { bulkUpdate, createEmployee, removePeriod, setArchived, updateEmployee } from "@/server/services/employees";
import { employeeIssues, type EmployeeIssues } from "@/server/services/overview";
import { assignDocuments } from "@/server/services/documents";
import { formatDate, type DocumentEntry } from "@/lib/records/model";

const id = z.string().min(1).max(100), idList = z.array(id).min(1, "Bitte mindestens einen Mitarbeiter auswählen.").max(5000);
/** Feldpfad → eingegebener Text; welche Felder es gibt, legt `src/lib/records/fields.ts` fest */
const formValues = z.record(z.string().max(60), z.string().max(4000));
const day = z.string().regex(/^(\d{4}-\d{2}-\d{2})?$/, "Bitte ein gültiges Datum angeben.");
const people = (n: number) => `${n} Mitarbeiter${n === 1 ? "" : "n"}`;

export async function createEmployeeAction(values: Record<string, string>): Promise<ActionResult<{ id: string }>> {
  return runAction(async () => {
    const actor = await requireActionPermission("employees.create");
    return { ok: true, message: "Mitarbeiter angelegt.", data: { id: await createEmployee(actor, formValues.parse(values), await clientIp()) } };
  });
}

/** Geänderte Angaben einer Personalakte speichern; `validFrom` leer = Berichtigung des heutigen Stands. */
export async function saveProfileAction(employeeId: string, values: Record<string, string>, o: { validFrom?: string; version: number }): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await requireActionUser(), validFrom = day.parse(o.validFrom ?? "");
    const r = await updateEmployee(actor, id.parse(employeeId), formValues.parse(values), { validFrom, version: z.number().int().parse(o.version) }, await clientIp());
    if (!r.fields.length) return { ok: true, message: "Es gab nichts zu ändern." };
    return {
      ok: true, message: `Gespeichert${r.validFrom ? ` – gültig ab ${formatDate(r.validFrom)}` : ""}.`,
      ...(r.settled ? { warning: `Abgeschlossene Abrechnungen vor dem ${formatDate(r.settled)} bleiben unverändert. Falls nötig, legen Sie dort eine Korrektur an.` } : {}),
    };
  });
}

export async function bulkUpdateAction(ids: string[], path: string, value: string, validFrom: string): Promise<ActionResult> {
  return runAction(async () => {
    const n = await bulkUpdate(await requireActionUser(), idList.parse(ids), z.string().max(60).parse(path), z.string().max(200).parse(value), day.parse(validFrom), await clientIp());
    return { ok: true, message: n ? `Bei ${people(n)} geändert.` : "Die Angabe war überall schon so eingetragen." };
  });
}

export async function removePeriodAction(employeeId: string, section: string, validFrom: string): Promise<ActionResult> {
  return runAction(async () => {
    await removePeriod(await requireActionUser(), id.parse(employeeId), z.string().max(20).parse(section), day.parse(validFrom), await clientIp());
    return { ok: true, message: "Stand entfernt." };
  });
}

export async function archiveAction(ids: string[], archived: boolean): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await requireActionPermission("employees.archive");
    const n = await setArchived(actor, idList.parse(ids), archived === true, await clientIp());
    return { ok: true, message: n ? `${n} Mitarbeiter ${archived ? "archiviert" : "reaktiviert"}.` : `Die gewählten Mitarbeiter sind bereits ${archived ? "archiviert" : "aktiv"}.` };
  });
}

/** Fehlende und falsche Angaben der gewählten Mitarbeiter („Daten prüfen“) */
export async function checkEmployeesAction(ids: string[]): Promise<ActionResult<EmployeeIssues[]>> {
  return runAction(async () => ({ ok: true, data: await employeeIssues(await requireActionPermission("employees.view"), idList.parse(ids)) }));
}

/** Mehrere noch nicht zugeordnete Dokumente auf die gewählten Mitarbeiter verteilen */
export async function distributeDocumentsAction(links: { documentId: DocumentEntry["id"]; employeeId: string }[]): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await requireActionPermission("documents.edit"), ip = await clientIp();
    const list = z.array(z.object({ documentId: id, employeeId: id })).min(1, "Bitte mindestens ein Dokument zuordnen.").max(500).parse(links);
    for (const employeeId of new Set(list.map((l) => l.employeeId))) await assignDocuments(actor, list.filter((l) => l.employeeId === employeeId).map((l) => l.documentId), { employeeId }, ip);
    return { ok: true, message: list.length === 1 ? "Dokument zugeordnet." : `${list.length} Dokumente zugeordnet.` };
  });
}
