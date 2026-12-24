import "server-only";
import { z } from "zod";
import { prisma, type Tx } from "@/lib/db";
import type { Prisma } from "@/generated/prisma/client";
import type { PayslipTemplateInput } from "@/lib/pdf/payslip-template";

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

/** Vorlage der PDF-Abrechnung (nur Abweichungen vom Standard); `null` = Standardvorlage. */
export const TEMPLATE_KEY = "payslipTemplate";

export async function getPayslipTemplate(db: Tx | typeof prisma = prisma): Promise<PayslipTemplateInput | null> {
  const row = await db.appSetting.findUnique({ where: { key: TEMPLATE_KEY } }), value = row?.value as PayslipTemplateInput | null | undefined;
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return { ...value, updatedAt: row!.updatedAt.toISOString() };
}

export async function writePayslipTemplate(db: Tx, template: PayslipTemplateInput | null, userId: string): Promise<void> {
  if (!template) { await db.appSetting.deleteMany({ where: { key: TEMPLATE_KEY } }); return; }
  const value = { texts: template.texts ?? {}, message: template.message ?? "", design: template.design ?? {} } as Prisma.InputJsonObject;
  await db.appSetting.upsert({ where: { key: TEMPLATE_KEY }, create: { key: TEMPLATE_KEY, value, updatedById: userId }, update: { value, updatedById: userId } });
}
