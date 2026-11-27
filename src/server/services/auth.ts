import "server-only";
import { prisma } from "@/lib/db";
import { env } from "@/lib/env";
import { randomToken, sha256Hex } from "@/lib/crypto";
import { dummyVerify, hashPassword, validatePasswordPolicy, verifyPassword } from "@/lib/auth/password";
import { isLoginRateLimited, recordLoginAttempt } from "@/lib/auth/rate-limit";
import { createSession, purgeExpiredSessions, revokeAllUserSessions } from "@/lib/auth/session";
import { getSecuritySettings } from "@/server/settings";
import { audit } from "@/server/audit";
import { UserError } from "@/server/action";
import { createMfaChallenge } from "./mfa";
import type { CurrentUser } from "@/lib/auth/guard";

const GENERIC_LOGIN_ERROR = "Benutzername/E-Mail oder Passwort ist falsch.";
const RATE_LIMIT_ERROR = "Zu viele fehlgeschlagene Anmeldeversuche. Bitte später erneut versuchen.";

export async function login(identifierRaw: string, password: string, meta: { ip: string | null; userAgent: string | null }) {
  const identifier = identifierRaw.trim().toLowerCase().slice(0, 200);
  if (!identifier || !password) throw new UserError(GENERIC_LOGIN_ERROR);

  if (await isLoginRateLimited(identifier, meta.ip)) {
    await recordLoginAttempt(identifier, meta.ip, false);
    throw new UserError(RATE_LIMIT_ERROR);
  }

  const user = await prisma.user.findFirst({ where: { OR: [{ username: identifier }, { email: identifier }] } });
  if (!user || !user.passwordHash || user.status !== "ACTIVE") {
    await dummyVerify(password);
    await recordLoginAttempt(identifier, meta.ip, false);
    throw new UserError(GENERIC_LOGIN_ERROR);
  }
  if (user.lockedUntil && user.lockedUntil > new Date()) {
    await recordLoginAttempt(identifier, meta.ip, false);
    throw new UserError(RATE_LIMIT_ERROR);
  }

  const ok = await verifyPassword(user.passwordHash, password);
  if (!ok) {
    const settings = await getSecuritySettings();
    const failed = user.failedLoginCount + 1;
    await prisma.user.update({
      where: { id: user.id },
      data: {
        failedLoginCount: failed,
        lockedUntil: failed >= settings.maxFailedLogins ? new Date(Date.now() + settings.lockoutMinutes * 60_000) : null,
      },
    });
    await recordLoginAttempt(identifier, meta.ip, false);
    if (failed >= settings.maxFailedLogins) {
      await audit({ userId: user.id, username: user.username, action: "LOGIN_LOCKED", entityType: "User", entityId: user.id, summary: "Konto nach Fehlversuchen temporär gesperrt", ipAddress: meta.ip });
    }
    throw new UserError(GENERIC_LOGIN_ERROR);
  }

  if (user.totpEnabled) {
    // Passwort korrekt – Sitzung erst nach dem zweiten Faktor
    await prisma.user.update({ where: { id: user.id }, data: { failedLoginCount: 0, lockedUntil: null } });
    return { mustChangePassword: user.mustChangePassword, mfaChallenge: await createMfaChallenge(user.id) };
  }
  await prisma.user.update({
    where: { id: user.id },
    data: { failedLoginCount: 0, lockedUntil: null, lastLoginAt: new Date(), lastLoginIp: meta.ip },
  });
  await recordLoginAttempt(identifier, meta.ip, true);
  await createSession(user.id, meta);
  await audit({ userId: user.id, username: user.username, action: "LOGIN", entityType: "User", entityId: user.id, summary: "Anmeldung", ipAddress: meta.ip });
  if (Math.random() < 0.1) await purgeExpiredSessions();
  return { mustChangePassword: user.mustChangePassword, mfaChallenge: null as string | null };
}

export async function changeOwnPassword(user: CurrentUser, current: string, next: string, ip: string | null) {
  const row = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
  if (!row.passwordHash || !(await verifyPassword(row.passwordHash, current))) {
    throw new UserError("Das aktuelle Passwort ist falsch.", { currentPassword: "Das aktuelle Passwort ist falsch." });
  }
  const policy = validatePasswordPolicy(next, { username: row.username, email: row.email });
  if (policy) throw new UserError(policy, { newPassword: policy });
  if (await verifyPassword(row.passwordHash, next)) {
    throw new UserError("Das neue Passwort muss sich vom bisherigen unterscheiden.", { newPassword: "Bitte ein anderes Passwort wählen." });
  }
  await prisma.user.update({
    where: { id: user.id },
    data: { passwordHash: await hashPassword(next), mustChangePassword: false, passwordChangedAt: new Date() },
  });
  await revokeAllUserSessions(user.id, user.sessionId);
  await audit({ userId: user.id, username: user.username, action: "PASSWORD_CHANGED", entityType: "User", entityId: user.id, summary: "Eigenes Passwort geändert", ipAddress: ip });
}

const TOKEN_VALIDITY_HOURS = { INVITE: 72, PASSWORD_RESET: 2 } as const;

/** Erzeugt einen Einladungs- oder Zurücksetzungslink (Token nur als Hash gespeichert). */
export async function createUserTokenLink(userId: string, type: "INVITE" | "PASSWORD_RESET", createdById: string): Promise<{ link: string; expiresAt: Date }> {
  const token = randomToken(32);
  const expiresAt = new Date(Date.now() + TOKEN_VALIDITY_HOURS[type] * 3600_000);
  await prisma.$transaction([
    prisma.userToken.updateMany({ where: { userId, usedAt: null }, data: { usedAt: new Date() } }),
    prisma.userToken.create({ data: { tokenHash: sha256Hex(token), type, userId, expiresAt, createdById } }),
  ]);
  return { link: `${env().APP_URL.replace(/\/$/, "")}/passwort-setzen/${token}`, expiresAt };
}

export async function findValidToken(token: string) {
  if (!token || token.length > 100) return null;
  const row = await prisma.userToken.findUnique({ where: { tokenHash: sha256Hex(token) }, include: { user: true } });
  if (!row || row.usedAt || row.expiresAt < new Date() || row.user.status === "DISABLED") return null;
  return row;
}

export async function setPasswordWithToken(token: string, password: string, ip: string | null) {
  const row = await findValidToken(token);
  if (!row) throw new UserError("Der Link ist ungültig oder abgelaufen. Bitte beim Administrator einen neuen Link anfordern.");
  const policy = validatePasswordPolicy(password, { username: row.user.username, email: row.user.email });
  if (policy) throw new UserError(policy, { password: policy });
  const passwordHash = await hashPassword(password);
  await prisma.$transaction(async (tx) => {
    const used = await tx.userToken.updateMany({ where: { id: row.id, usedAt: null }, data: { usedAt: new Date() } });
    if (used.count !== 1) throw new UserError("Der Link wurde bereits verwendet.");
    await tx.user.update({
      where: { id: row.userId },
      data: { passwordHash, status: "ACTIVE", mustChangePassword: false, failedLoginCount: 0, lockedUntil: null, passwordChangedAt: new Date() },
    });
    await audit({ userId: row.userId, username: row.user.username, action: row.type === "INVITE" ? "INVITE_ACCEPTED" : "PASSWORD_RESET_DONE", entityType: "User", entityId: row.userId, summary: "Passwort über Link gesetzt", ipAddress: ip }, tx);
  });
  await revokeAllUserSessions(row.userId);
}
