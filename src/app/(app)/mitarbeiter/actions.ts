"use server";

import { clientIp, requireActionPermission, requireActionUser } from "@/lib/auth/guard";
import { formToObject, runAction, type ActionResult } from "@/server/action";
import {
  createEmployee, deleteEmploymentRecord, saveEmployment, setArchived, updateBank, updatePersonal, updateSv, updateTax,
} from "@/server/services/employees";
import { deleteEmployeeCompletely } from "@/server/services/deletion";

export async function createEmployeeAction(fd: FormData): Promise<ActionResult<{ id: string }>> {
  return runAction(async () => {
    const actor = await requireActionPermission("employees.create");
    const id = await createEmployee(actor, formToObject(fd), await clientIp());
    return { ok: true, message: "Mitarbeiter angelegt.", data: { id } };
  });
}

type Section = "personal" | "tax" | "sv" | "bank" | "employment";

export async function updateEmployeeSectionAction(id: string, section: Section, fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await requireActionUser();
    const raw = formToObject(fd);
    const version = Number(raw.version);
    const ip = await clientIp();
    switch (section) {
      case "personal": await updatePersonal(actor, id, raw, version, ip); break;
      case "tax": await updateTax(actor, id, raw, version, ip); break;
      case "sv": await updateSv(actor, id, raw, version, ip); break;
      case "bank": await updateBank(actor, id, raw, version, ip); break;
      case "employment": await saveEmployment(actor, id, raw, version, ip); break;
    }
    return { ok: true, message: "Gespeichert." };
  });
}

export async function deleteEmploymentAction(employeeId: string, employmentId: string): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await requireActionPermission("employees.salary.edit");
    await deleteEmploymentRecord(actor, employeeId, employmentId, await clientIp());
    return { ok: true, message: "Stand gelöscht." };
  });
}

export async function archiveEmployeeAction(id: string, archived: boolean): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await requireActionPermission("employees.archive");
    await setArchived(actor, id, archived, await clientIp());
    return { ok: true, message: archived ? "Mitarbeiter archiviert." : "Mitarbeiter reaktiviert." };
  });
}

export async function deleteEmployeeAction(id: string): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await requireActionPermission("employees.archive");
    await deleteEmployeeCompletely(actor, id, await clientIp());
    return { ok: true, message: "Mitarbeiter und zugehörige Daten gelöscht." };
  });
}
