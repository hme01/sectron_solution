import "server-only";
import QRCode from "qrcode";
import { prisma } from "@/lib/db";
import { decryptString, encryptString, randomToken, sha256Hex } from "@/lib/crypto";
import { verifyPassword } from "@/lib/auth/password";
import { generateRecoveryCodes, generateTotpSecret, hashRecoveryCode, otpauthUri, verifyTotp } from "@/lib/auth/totp";
import { createSession, revokeAllUserSessions } from "@/lib/auth/session";
import { recordLoginAttempt } from "@/lib/auth/rate-limit";
import type { CurrentUser } from "@/lib/auth/guard";
import { audit } from "@/server/audit";
import { UserError } from "@/server/action";

const ISSUER = "Lohnabrechnung";
const CHALLENGE_MINUTES = 5;
const MAX_ATTEMPTS = 5;

type UserRow = { id: string; totpSecretEnc: string | null; totpLastStep: number | null; recoveryCodes: unknown };

/** Prüft TOTP-Code oder Wiederherstellungscode und aktualisiert Replay-Schutz bzw. verbraucht den Code. */
async function verifySecondFactor(user: UserRow, code: string): Promise<"totp" | "recovery" | null> {
  const secret = decryptString(user.totpSecretEnc);
  if (!secret) return null;
  const res = verifyTotp(secret, code, user.totpLastStep);
  if (res.ok) {
    // Bedingtes Update verhindert, dass derselbe Code parallel zweimal akzeptiert wird
    const upd = await prisma.user.updateMany({ where: { id: user.id, OR: [{ totpLastStep: null }, { totpLastStep: { lt: res.step! } }] }, data: { totpLastStep: res.step } });
    return upd.count === 1 ? "totp" : null;
  }
  const hashes = Array.isArray(user.recoveryCodes) ? (user.recoveryCodes as string[]) : [];
  const h = hashRecoveryCode(code);
  if (code.replace(/[\s-]/g, "").length === 10 && hashes.includes(h)) {
    await prisma.user.update({ where: { id: user.id }, data: { recoveryCodes: hashes.filter((x) => x !== h) } });
    return "recovery";
  }
  return null;
}

export async function startTotpSetup(user: CurrentUser) {
  const row = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
  if (row.totpEnabled) throw new UserError("Die Zwei-Faktor-Anmeldung ist bereits aktiv.");
  const secret = generateTotpSecret();
  await prisma.user.update({ where: { id: user.id }, data: { totpSecretEnc: encryptString(secret), totpLastStep: null } });
  const uri = otpauthUri(secret, row.username, ISSUER);
  const svg = await QRCode.toString(uri, { type: "svg", margin: 1, width: 220, errorCorrectionLevel: "M" });
  return { secret: secret.replace(/(.{4})/g, "$1 ").trim(), qr: `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}` };
}

export async function confirmTotpSetup(user: CurrentUser, code: string, ip: string | null): Promise<string[]> {
  const row = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
  if (row.totpEnabled) throw new UserError("Die Zwei-Faktor-Anmeldung ist bereits aktiv.");
  const secret = decryptString(row.totpSecretEnc);
  if (!secret) throw new UserError("Bitte die Einrichtung neu starten.");
  const res = verifyTotp(secret, code, null);
  if (!res.ok) throw new UserError("Der Code ist ungültig. Bitte Uhrzeit des Smartphones prüfen und erneut versuchen.", { code: "Ungültiger Code." });
  const codes = generateRecoveryCodes();
  await prisma.user.update({ where: { id: user.id }, data: { totpEnabled: true, totpLastStep: res.step, recoveryCodes: codes.map(hashRecoveryCode) } });
  await revokeAllUserSessions(user.id, user.sessionId);
  await audit({ userId: user.id, username: user.username, action: "MFA_ENABLED", entityType: "User", entityId: user.id, summary: "Zwei-Faktor-Anmeldung aktiviert", ipAddress: ip });
  return codes;
}

export async function regenerateRecoveryCodes(user: CurrentUser, code: string, ip: string | null): Promise<string[]> {
  const row = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
  if (!row.totpEnabled) throw new UserError("Die Zwei-Faktor-Anmeldung ist nicht aktiv.");
  if (!(await verifySecondFactor(row, code))) throw new UserError("Der Code ist ungültig.", { code: "Ungültiger Code." });
  const codes = generateRecoveryCodes();
  await prisma.user.update({ where: { id: user.id }, data: { recoveryCodes: codes.map(hashRecoveryCode) } });
  await audit({ userId: user.id, username: user.username, action: "MFA_RECOVERY_REGENERATED", entityType: "User", entityId: user.id, summary: "Wiederherstellungscodes neu erzeugt", ipAddress: ip });
  return codes;
}

export async function disableTotp(user: CurrentUser, password: string, code: string, ip: string | null) {
  if (user.mfaRequired) throw new UserError("Für Ihre Rolle ist die Zwei-Faktor-Anmeldung vorgeschrieben.");
  const row = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
  if (!row.passwordHash || !(await verifyPassword(row.passwordHash, password))) throw new UserError("Passwort falsch.", { password: "Passwort falsch." });
  if (!(await verifySecondFactor(row, code))) throw new UserError("Der Code ist ungültig.", { code: "Ungültiger Code." });
  await prisma.user.update({ where: { id: user.id }, data: { totpEnabled: false, totpSecretEnc: null, totpLastStep: null, recoveryCodes: [] } });
  await audit({ userId: user.id, username: user.username, action: "MFA_DISABLED", entityType: "User", entityId: user.id, summary: "Zwei-Faktor-Anmeldung deaktiviert", ipAddress: ip });
}

export async function adminResetTotp(actor: CurrentUser, userId: string, ip: string | null) {
  const row = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
  await prisma.user.update({ where: { id: userId }, data: { totpEnabled: false, totpSecretEnc: null, totpLastStep: null, recoveryCodes: [] } });
  await revokeAllUserSessions(userId);
  await audit({ userId: actor.id, username: actor.username, action: "MFA_RESET", entityType: "User", entityId: userId, summary: `Zwei-Faktor-Anmeldung von ${row.username} zurückgesetzt`, ipAddress: ip });
}

/** Nach korrektem Passwort: Einmal-Herausforderung für den zweiten Faktor (nur Hash gespeichert). */
export async function createMfaChallenge(userId: string): Promise<string> {
  const token = randomToken(32);
  await prisma.userToken.create({ data: { tokenHash: sha256Hex(token), type: "MFA_CHALLENGE", userId, expiresAt: new Date(Date.now() + CHALLENGE_MINUTES * 60_000) } });
  return token;
}

export async function completeMfaLogin(challenge: string, code: string, meta: { ip: string | null; userAgent: string | null }) {
  const row = challenge && challenge.length < 100 ? await prisma.userToken.findUnique({ where: { tokenHash: sha256Hex(challenge) }, include: { user: true } }) : null;
  if (!row || row.type !== "MFA_CHALLENGE" || row.usedAt || row.expiresAt < new Date() || row.attempts >= MAX_ATTEMPTS || row.user.status !== "ACTIVE") {
    throw new UserError("Die Anmeldung ist abgelaufen. Bitte erneut mit Benutzername und Passwort anmelden.");
  }
  const method = await verifySecondFactor(row.user, code);
  if (!method) {
    await prisma.userToken.update({ where: { id: row.id }, data: { attempts: { increment: 1 }, ...(row.attempts + 1 >= MAX_ATTEMPTS ? { usedAt: new Date() } : {}) } });
    await recordLoginAttempt(row.user.username, meta.ip, false);
    throw new UserError(row.attempts + 1 >= MAX_ATTEMPTS ? "Zu viele ungültige Codes. Bitte erneut anmelden." : "Der Code ist ungültig.", { code: "Ungültiger Code." });
  }
  const used = await prisma.userToken.updateMany({ where: { id: row.id, usedAt: null }, data: { usedAt: new Date() } });
  if (used.count !== 1) throw new UserError("Die Anmeldung wurde bereits abgeschlossen.");
  await prisma.user.update({ where: { id: row.userId }, data: { failedLoginCount: 0, lockedUntil: null, lastLoginAt: new Date(), lastLoginIp: meta.ip } });
  await recordLoginAttempt(row.user.username, meta.ip, true);
  await createSession(row.userId, meta);
  await audit({ userId: row.userId, username: row.user.username, action: "LOGIN", entityType: "User", entityId: row.userId, summary: `Anmeldung (Zwei-Faktor: ${method === "totp" ? "App-Code" : "Wiederherstellungscode"})`, ipAddress: meta.ip });
  return { mustChangePassword: row.user.mustChangePassword };
}
