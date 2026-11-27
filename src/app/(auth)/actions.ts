"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { clientIp, clientUserAgent, getCurrentUser, requireActionUser } from "@/lib/auth/guard";
import { clearSessionCookie, revokeSession } from "@/lib/auth/session";
import { changeOwnPassword, login, setPasswordWithToken } from "@/server/services/auth";
import { completeMfaLogin, confirmTotpSetup, disableTotp, regenerateRecoveryCodes, startTotpSetup } from "@/server/services/mfa";
import { audit } from "@/server/audit";
import { runAction, UserError, type ActionResult } from "@/server/action";

export async function loginAction(fd: FormData): Promise<ActionResult<{ next: string; mfaChallenge?: string }>> {
  return runAction<{ next: string; mfaChallenge?: string }>(async () => {
    const identifier = String(fd.get("identifier") ?? "");
    const password = String(fd.get("password") ?? "");
    const res = await login(identifier, password, { ip: await clientIp(), userAgent: await clientUserAgent() });
    if (res.mfaChallenge) return { ok: true, data: { next: "", mfaChallenge: res.mfaChallenge } };
    return { ok: true, data: { next: res.mustChangePassword ? "/passwort-aendern" : "/" } };
  });
}

export async function verifyMfaAction(fd: FormData): Promise<ActionResult<{ next: string }>> {
  return runAction(async () => {
    const res = await completeMfaLogin(String(fd.get("challenge") ?? ""), String(fd.get("code") ?? ""), { ip: await clientIp(), userAgent: await clientUserAgent() });
    return { ok: true, data: { next: res.mustChangePassword ? "/passwort-aendern" : "/" } };
  });
}

export async function startTotpAction(): Promise<ActionResult<{ secret: string; qr: string }>> {
  return runAction(async () => {
    const user = await requireActionUser();
    return { ok: true, data: await startTotpSetup(user) };
  });
}

export async function confirmTotpAction(fd: FormData): Promise<ActionResult<{ codes: string[] }>> {
  return runAction(async () => {
    const user = await requireActionUser();
    const codes = await confirmTotpSetup(user, String(fd.get("code") ?? ""), await clientIp());
    return { ok: true, message: "Zwei-Faktor-Anmeldung aktiviert.", data: { codes } };
  });
}

export async function regenerateCodesAction(fd: FormData): Promise<ActionResult<{ codes: string[] }>> {
  return runAction(async () => {
    const user = await requireActionUser();
    const codes = await regenerateRecoveryCodes(user, String(fd.get("code") ?? ""), await clientIp());
    return { ok: true, message: "Neue Wiederherstellungscodes erzeugt.", data: { codes } };
  });
}

export async function disableTotpAction(fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const user = await requireActionUser();
    await disableTotp(user, String(fd.get("password") ?? ""), String(fd.get("code") ?? ""), await clientIp());
    return { ok: true, message: "Zwei-Faktor-Anmeldung deaktiviert." };
  });
}

export async function logoutAction(): Promise<void> {
  const user = await getCurrentUser();
  if (user) {
    await revokeSession(user.sessionId);
    await audit({ userId: user.id, username: user.username, action: "LOGOUT", entityType: "User", entityId: user.id, summary: "Abmeldung", ipAddress: await clientIp() });
  }
  await clearSessionCookie();
  redirect("/login");
}

const changeSchema = z.object({
  currentPassword: z.string().min(1, "Bitte das aktuelle Passwort eingeben."),
  newPassword: z.string().min(1, "Bitte ein neues Passwort eingeben."),
  confirmPassword: z.string(),
});

export async function changePasswordAction(fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const user = await requireActionUser();
    const data = changeSchema.parse(Object.fromEntries(fd));
    if (data.newPassword !== data.confirmPassword) throw new UserError("Die Passwörter stimmen nicht überein.", { confirmPassword: "Stimmt nicht überein." });
    await changeOwnPassword(user, data.currentPassword, data.newPassword, await clientIp());
    return { ok: true, message: "Passwort geändert." };
  });
}

export async function setPasswordAction(fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const token = String(fd.get("token") ?? "");
    const password = String(fd.get("password") ?? "");
    const confirm = String(fd.get("confirmPassword") ?? "");
    if (password !== confirm) throw new UserError("Die Passwörter stimmen nicht überein.", { confirmPassword: "Stimmt nicht überein." });
    await setPasswordWithToken(token, password, await clientIp());
    return { ok: true, message: "Passwort gesetzt. Sie können sich jetzt anmelden." };
  });
}
