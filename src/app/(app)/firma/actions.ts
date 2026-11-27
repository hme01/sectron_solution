"use server";

import { clientIp, requireActionPermission } from "@/lib/auth/guard";
import { formToObject, runAction, type ActionResult } from "@/server/action";
import { removeCompanyLogo, setCompanyLogo, updateCompany } from "@/server/services/company";

export async function updateCompanyAction(fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await requireActionPermission("company.edit");
    const obj = formToObject(fd);
    await updateCompany(actor, obj, Number(obj.version), await clientIp());
    return { ok: true, message: "Firmendaten gespeichert. Sie gelten für alle künftigen Abrechnungen." };
  });
}

export async function uploadLogoAction(fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await requireActionPermission("company.edit");
    const file = fd.get("logo");
    await setCompanyLogo(actor, file instanceof File ? file : null, await clientIp());
    return { ok: true, message: "Logo gespeichert." };
  });
}

export async function removeLogoAction(): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await requireActionPermission("company.edit");
    await removeCompanyLogo(actor, await clientIp());
    return { ok: true, message: "Logo entfernt." };
  });
}
