import "server-only";
import { z } from "zod";
import { prisma } from "@/lib/db";

/** Sicherheitseinstellungen (in der DB änderbar, Admin → Einstellungen). */
export const securitySettingsSchema = z.object({
  /** Automatische Abmeldung nach Inaktivität (Minuten) */
  sessionTimeoutMinutes: z.number().int().min(5).max(480).default(30),
  /** Maximale Sitzungsdauer unabhängig von Aktivität (Stunden) */
  sessionMaxHours: z.number().int().min(1).max(24).default(12),
  /** Fehlversuche bis zur temporären Kontosperre */
  maxFailedLogins: z.number().int().min(3).max(20).default(5),
  /** Dauer der temporären Sperre (Minuten) */
  lockoutMinutes: z.number().int().min(1).max(1440).default(15),
  /** Rollen (Schlüssel), für die die Zwei-Faktor-Anmeldung Pflicht ist */
  mfaRequiredRoles: z.array(z.string()).default([]),
});
export type SecuritySettings = z.infer<typeof securitySettingsSchema>;

const KEY = "security";
let cache: { value: SecuritySettings; at: number } | null = null;

export async function getSecuritySettings(): Promise<SecuritySettings> {
  if (cache && Date.now() - cache.at < 30_000) return cache.value;
  const row = await prisma.appSetting.findUnique({ where: { key: KEY } });
  const value = securitySettingsSchema.parse(row?.value ?? {});
  cache = { value, at: Date.now() };
  return value;
}

export async function saveSecuritySettings(value: SecuritySettings, userId: string): Promise<void> {
  const parsed = securitySettingsSchema.parse(value);
  await prisma.appSetting.upsert({
    where: { key: KEY },
    create: { key: KEY, value: parsed, updatedById: userId },
    update: { value: parsed, updatedById: userId },
  });
  cache = null;
}
