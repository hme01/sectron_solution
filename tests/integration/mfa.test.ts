import { describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { sha256Hex } from "@/lib/crypto";
import { totpAt } from "@/lib/auth/totp";
import { loadUserForSession, ForbiddenError, requireActionPermission } from "@/lib/auth/guard";
import { login } from "@/server/services/auth";
import { adminResetTotp, completeMfaLogin, confirmTotpSetup, startTotpSetup } from "@/server/services/mfa";
import { saveSecuritySettings, getSecuritySettings } from "@/server/settings";
import { actAs, createTestUser, TEST_PASSWORD } from "../helpers/fixtures";

const meta = { ip: "10.9.9.9", userAgent: "vitest" };

describe("Zwei-Faktor-Anmeldung", () => {
  it("Einrichtung, Anmeldung mit Code, Wiederverwendungsschutz und Wiederherstellungscode", async () => {
    const { user } = await createTestUser("PAYROLL");
    const { secret, qr } = await startTotpSetup(user);
    expect(qr).toMatch(/^data:image\/svg\+xml;base64,/);
    const raw = secret.replace(/\s+/g, "");
    const stored = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    expect(stored.totpSecretEnc).not.toContain(raw); // verschlüsselt gespeichert
    await expect(confirmTotpSetup(user, "000000", null)).rejects.toThrow(/ungültig/);
    const codes = await confirmTotpSetup(user, totpAt(raw, Date.now()), null);
    expect(codes).toHaveLength(10);

    // Passwort allein erzeugt keine Sitzung
    const sessionsBefore = await prisma.session.count({ where: { userId: user.id } });
    const step1 = await login(user.username, TEST_PASSWORD, meta);
    expect(step1.mfaChallenge).toBeTruthy();
    expect(await prisma.session.count({ where: { userId: user.id } })).toBe(sessionsBefore);

    await expect(completeMfaLogin(step1.mfaChallenge!, "123456", meta)).rejects.toThrow(/ungültig/);
    // Code des nächsten Zeitschritts (der Einrichtungscode ist bereits verbraucht)
    await completeMfaLogin(step1.mfaChallenge!, totpAt(raw, Date.now() + 30_000), meta);
    expect(await prisma.session.count({ where: { userId: user.id } })).toBe(sessionsBefore + 1);
    // Herausforderung ist danach verbraucht
    await expect(completeMfaLogin(step1.mfaChallenge!, totpAt(raw, Date.now() + 30_000), meta)).rejects.toThrow(/abgelaufen/);

    // Wiederherstellungscode funktioniert genau einmal
    const step2 = await login(user.username, TEST_PASSWORD, meta);
    await completeMfaLogin(step2.mfaChallenge!, codes[0]!, meta);
    const step3 = await login(user.username, TEST_PASSWORD, meta);
    await expect(completeMfaLogin(step3.mfaChallenge!, codes[0]!, meta)).rejects.toThrow(/ungültig/);
  });

  it("nach 5 falschen Codes ist die Herausforderung verbraucht", async () => {
    const { user } = await createTestUser("HR");
    const { secret } = await startTotpSetup(user);
    await confirmTotpSetup(user, totpAt(secret.replace(/\s+/g, ""), Date.now()), null);
    const { mfaChallenge } = await login(user.username, TEST_PASSWORD, meta);
    for (let i = 0; i < 5; i++) await completeMfaLogin(mfaChallenge!, "000000", meta).catch(() => undefined);
    await expect(completeMfaLogin(mfaChallenge!, totpAt(secret.replace(/\s+/g, ""), Date.now() + 30_000), meta)).rejects.toThrow(/abgelaufen/);
  });

  it("Pflicht je Rolle: ohne Einrichtung keine Aktionen; Admin kann zurücksetzen", async () => {
    const admin = await createTestUser("ADMIN");
    const { user, token } = await createTestUser("READONLY");
    const before = await getSecuritySettings();
    await saveSecuritySettings({ ...before, mfaRequiredRoles: ["READONLY"] }, admin.user.id);
    try {
      const loaded = (await loadUserForSession(sha256Hex(token), user.id))!;
      expect(loaded.mfaRequired).toBe(true);
      actAs(token);
      await expect(requireActionPermission("dashboard.view")).rejects.toBeInstanceOf(ForbiddenError);
      const { secret } = await startTotpSetup(loaded);
      await confirmTotpSetup(loaded, totpAt(secret.replace(/\s+/g, ""), Date.now()), null);
      await expect(requireActionPermission("dashboard.view")).resolves.toBeTruthy();
      await adminResetTotp(admin.user, user.id, null);
      expect((await prisma.user.findUniqueOrThrow({ where: { id: user.id } })).totpEnabled).toBe(false);
    } finally {
      await saveSecuritySettings({ ...before, mfaRequiredRoles: [] }, admin.user.id);
      actAs(null);
    }
  });
});
