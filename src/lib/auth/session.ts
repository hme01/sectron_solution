import "server-only";
import { cookies } from "next/headers";
import { prisma } from "@/lib/db";
import { cookieSecure } from "@/lib/env";
import { randomToken, sha256Hex } from "@/lib/crypto";
import { getSecuritySettings } from "@/server/settings";

/**
 * Serverseitige Sitzungen.
 * - Cookie enthält ein zufälliges 256-Bit-Token (httpOnly, SameSite=Strict, Secure im Serverbetrieb)
 * - In der DB wird nur der SHA-256-Hash gespeichert
 * - Ablauf nach Inaktivität (konfigurierbar) und nach maximaler Dauer
 */
export const SESSION_COOKIE = "lohn_session";
const TOUCH_INTERVAL_MS = 60_000;

export async function createSession(userId: string, meta: { ip?: string | null; userAgent?: string | null }) {
  const settings = await getSecuritySettings();
  const token = randomToken(32);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + settings.sessionMaxHours * 3600_000);
  await prisma.session.create({
    data: {
      id: sha256Hex(token),
      userId,
      expiresAt,
      ipAddress: meta.ip?.slice(0, 64) ?? null,
      userAgent: meta.userAgent?.slice(0, 300) ?? null,
    },
  });
  const jar = await cookies();
  jar.set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: cookieSecure(),
    sameSite: "strict",
    path: "/",
    expires: expiresAt,
  });
  return { token, expiresAt };
}

export async function clearSessionCookie() {
  const jar = await cookies();
  jar.set(SESSION_COOKIE, "", { httpOnly: true, secure: cookieSecure(), sameSite: "strict", path: "/", maxAge: 0 });
}

export interface ValidSession {
  id: string;
  userId: string;
  createdAt: Date;
  lastActiveAt: Date;
}

/** Prüft ein Sitzungstoken (ohne Cookie-Zugriff – auch für Tests nutzbar). */
export async function validateSessionToken(token: string): Promise<ValidSession | null> {
  if (!token || token.length < 20 || token.length > 100) return null;
  const id = sha256Hex(token);
  const session = await prisma.session.findUnique({ where: { id } });
  if (!session || session.revokedAt) return null;
  const now = Date.now();
  const settings = await getSecuritySettings();
  if (session.expiresAt.getTime() <= now || session.lastActiveAt.getTime() + settings.sessionTimeoutMinutes * 60_000 <= now) {
    await prisma.session.update({ where: { id }, data: { revokedAt: new Date() } }).catch(() => undefined);
    return null;
  }
  if (now - session.lastActiveAt.getTime() > TOUCH_INTERVAL_MS) {
    await prisma.session.update({ where: { id }, data: { lastActiveAt: new Date() } }).catch(() => undefined);
  }
  return { id: session.id, userId: session.userId, createdAt: session.createdAt, lastActiveAt: session.lastActiveAt };
}

export async function revokeSession(sessionId: string) {
  await prisma.session.updateMany({ where: { id: sessionId, revokedAt: null }, data: { revokedAt: new Date() } });
}

export async function revokeAllUserSessions(userId: string, exceptSessionId?: string) {
  await prisma.session.updateMany({
    where: { userId, revokedAt: null, ...(exceptSessionId ? { NOT: { id: exceptSessionId } } : {}) },
    data: { revokedAt: new Date() },
  });
}

/** Entfernt abgelaufene Sitzungen (wird gelegentlich beim Login aufgerufen). */
export async function purgeExpiredSessions() {
  const cutoff = new Date(Date.now() - 7 * 86400_000);
  await prisma.session.deleteMany({ where: { OR: [{ expiresAt: { lt: cutoff } }, { revokedAt: { lt: cutoff } }] } });
}
