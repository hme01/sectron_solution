import { describe, expect, it, beforeEach } from "vitest";
import { prisma } from "@/lib/db";
import { login, createUserTokenLink, setPasswordWithToken } from "@/server/services/auth";
import { validateSessionToken, revokeAllUserSessions } from "@/lib/auth/session";
import { getCurrentUser } from "@/lib/auth/guard";
import { verifyPassword } from "@/lib/auth/password";
import { saveSecuritySettings } from "@/server/settings";
import { actAs, createTestUser, TEST_PASSWORD } from "../helpers/fixtures";
import { sessionState } from "../helpers/session-state";

describe("Anmeldung und Sitzungen", () => {
  beforeEach(() => {
    sessionState.ip = `10.0.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`;
  });

  it("Passwörter werden als Argon2id-Hash gespeichert", async () => {
    const { user } = await createTestUser("PAYROLL");
    const row = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    expect(row.passwordHash).toMatch(/^\$argon2id\$/);
    expect(await verifyPassword(row.passwordHash!, TEST_PASSWORD)).toBe(true);
  });

  it("erfolgreiche Anmeldung mit Benutzername oder E-Mail", async () => {
    const { user } = await createTestUser("HR");
    await expect(login(user.username, TEST_PASSWORD, { ip: sessionState.ip, userAgent: "t" })).resolves.toMatchObject({ mustChangePassword: false });
    await expect(login(user.email.toUpperCase(), TEST_PASSWORD, { ip: sessionState.ip, userAgent: "t" })).resolves.toBeTruthy();
    const after = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    expect(after.lastLoginAt).not.toBeNull();
  });

  it("falsches Passwort und unbekannter Benutzer liefern dieselbe Meldung", async () => {
    const { user } = await createTestUser("HR");
    const e1 = await login(user.username, "falsch", { ip: sessionState.ip, userAgent: "t" }).catch((e) => e.message);
    const e2 = await login("gibt-es-nicht", "falsch", { ip: sessionState.ip, userAgent: "t" }).catch((e) => e.message);
    expect(e1).toBe(e2);
  });

  it("sperrt nach 5 Fehlversuchen (Rate Limiting), auch mit korrektem Passwort", async () => {
    const { user } = await createTestUser("HR");
    for (let i = 0; i < 5; i++) await login(user.username, "falsch", { ip: sessionState.ip, userAgent: "t" }).catch(() => undefined);
    await expect(login(user.username, TEST_PASSWORD, { ip: sessionState.ip, userAgent: "t" })).rejects.toThrow(/Zu viele/);
    const row = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    expect(row.lockedUntil!.getTime()).toBeGreaterThan(Date.now());
  });

  it("gesperrte Benutzer können sich nicht anmelden", async () => {
    const { user } = await createTestUser("HR");
    await prisma.user.update({ where: { id: user.id }, data: { status: "DISABLED" } });
    await expect(login(user.username, TEST_PASSWORD, { ip: sessionState.ip, userAgent: "t" })).rejects.toThrow();
  });

  it("Sitzung: gültig, widerrufbar, Ablauf nach Inaktivität", async () => {
    const { user, token } = await createTestUser("READONLY");
    actAs(token);
    expect((await getCurrentUser())?.id).toBe(user.id);
    await revokeAllUserSessions(user.id);
    expect(await validateSessionToken(token)).toBeNull();

    const second = await createTestUser("READONLY");
    await saveSecuritySettings({ sessionTimeoutMinutes: 5, sessionMaxHours: 12, maxFailedLogins: 5, lockoutMinutes: 15, mfaRequiredRoles: [] }, second.user.id);
    await prisma.session.updateMany({ where: { userId: second.user.id }, data: { lastActiveAt: new Date(Date.now() - 10 * 60_000) } });
    expect(await validateSessionToken(second.token)).toBeNull();
    await saveSecuritySettings({ sessionTimeoutMinutes: 30, sessionMaxHours: 12, maxFailedLogins: 5, lockoutMinutes: 15, mfaRequiredRoles: [] }, second.user.id);
    actAs(null);
  });

  it("ungültige Tokens werden abgelehnt", async () => {
    expect(await validateSessionToken("x")).toBeNull();
    expect(await validateSessionToken("a".repeat(43))).toBeNull();
  });

  it("Passwort-Zurücksetzen per Einmal-Link (Token nur als Hash gespeichert)", async () => {
    const admin = await createTestUser("ADMIN");
    const { user } = await createTestUser("HR");
    const { link } = await createUserTokenLink(user.id, "PASSWORD_RESET", admin.user.id);
    const token = link.split("/").pop()!;
    expect(await prisma.userToken.count({ where: { tokenHash: token } })).toBe(0);
    await expect(setPasswordWithToken(token, "kurz", null)).rejects.toThrow(/mindestens/);
    await setPasswordWithToken(token, "NeuesPasswort2026!", null);
    await expect(setPasswordWithToken(token, "NochEinPasswort2026!", null)).rejects.toThrow(/ungültig|verwendet/);
    await expect(login(user.username, "NeuesPasswort2026!", { ip: sessionState.ip, userAgent: "t" })).resolves.toBeTruthy();
  });
});
