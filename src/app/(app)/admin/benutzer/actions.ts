"use server";

import { clientIp, requireActionPermission } from "@/lib/auth/guard";
import { runAction, type ActionResult } from "@/server/action";
import { adminResetTotp } from "@/server/services/mfa";
import {
  adminRevokeSession, createResetLink, createUser, deleteUser, setPermissionOverrides, setRolePermissions,
  setTemporaryPassword, setUserStatus, updateUser,
} from "@/server/services/users";

function userFields(fd: FormData) {
  return {
    username: String(fd.get("username") ?? ""),
    email: String(fd.get("email") ?? ""),
    displayName: String(fd.get("displayName") ?? ""),
    roleId: String(fd.get("roleId") ?? ""),
  };
}

export async function createUserAction(fd: FormData): Promise<ActionResult<{ id: string; link?: string }>> {
  return runAction(async () => {
    const actor = await requireActionPermission("users.manage");
    const mode = fd.get("mode") === "password" ? "password" : "invite";
    const res = await createUser(actor, userFields(fd), mode, String(fd.get("password") ?? ""), await clientIp());
    return { ok: true, message: "Benutzer angelegt.", data: res };
  });
}

export async function updateUserAction(id: string, fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await requireActionPermission("users.manage");
    await updateUser(actor, id, userFields(fd), await clientIp());
    return { ok: true, message: "Änderungen gespeichert." };
  });
}

export async function setUserStatusAction(id: string, status: "ACTIVE" | "DISABLED"): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await requireActionPermission("users.manage");
    await setUserStatus(actor, id, status, await clientIp());
    return { ok: true, message: status === "DISABLED" ? "Zugang gesperrt." : "Zugang entsperrt." };
  });
}

export async function createResetLinkAction(id: string): Promise<ActionResult<{ link: string; expiresAt: string }>> {
  return runAction(async () => {
    const actor = await requireActionPermission("users.manage");
    const res = await createResetLink(actor, id, await clientIp());
    return { ok: true, message: "Link erzeugt.", data: { link: res.link, expiresAt: res.expiresAt.toISOString() } };
  });
}

export async function setTemporaryPasswordAction(id: string, fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await requireActionPermission("users.manage");
    await setTemporaryPassword(actor, id, String(fd.get("password") ?? ""), await clientIp());
    return { ok: true, message: "Temporäres Passwort gesetzt. Der Benutzer muss es bei der nächsten Anmeldung ändern." };
  });
}

export async function deleteUserAction(id: string): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await requireActionPermission("users.manage");
    await deleteUser(actor, id, await clientIp());
    return { ok: true, message: "Benutzer gelöscht." };
  });
}

export async function savePermissionOverridesAction(id: string, fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await requireActionPermission("users.manage");
    const overrides: Record<string, "role" | "grant" | "deny"> = {};
    for (const [k, v] of fd.entries()) {
      if (k.startsWith("perm:") && (v === "role" || v === "grant" || v === "deny")) overrides[k.slice(5)] = v;
    }
    await setPermissionOverrides(actor, id, overrides, await clientIp());
    return { ok: true, message: "Berechtigungen gespeichert." };
  });
}

export async function saveRolePermissionsAction(roleId: string, fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await requireActionPermission("users.manage");
    const perms = [...fd.keys()].filter((k) => k.startsWith("perm:")).map((k) => k.slice(5));
    await setRolePermissions(actor, roleId, perms, await clientIp());
    return { ok: true, message: "Rollenrechte gespeichert." };
  });
}

export async function revokeSessionAction(sessionId: string): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await requireActionPermission("users.manage");
    await adminRevokeSession(actor, sessionId, await clientIp());
    return { ok: true, message: "Sitzung beendet." };
  });
}

export async function resetMfaAction(id: string): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await requireActionPermission("users.manage");
    await adminResetTotp(actor, id, await clientIp());
    return { ok: true, message: "Zwei-Faktor-Anmeldung zurückgesetzt. Der Benutzer muss sie ggf. neu einrichten." };
  });
}
