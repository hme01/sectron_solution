import "server-only";
import { prisma } from "@/lib/db";
import { getSecuritySettings } from "@/server/settings";

/**
 * Rate Limiting für Anmeldungen (datenbankgestützt, funktioniert auch mit
 * mehreren Anwendungsinstanzen).
 *  - je Benutzerkennung: max. N Fehlversuche im Sperrzeitraum
 *  - je IP-Adresse: max. 4 × N Fehlversuche im Sperrzeitraum
 */
export async function isLoginRateLimited(identifier: string, ip: string | null): Promise<boolean> {
  const s = await getSecuritySettings();
  const since = new Date(Date.now() - s.lockoutMinutes * 60_000);
  const [byId, byIp] = await Promise.all([
    prisma.loginAttempt.count({ where: { identifier, success: false, createdAt: { gte: since } } }),
    ip ? prisma.loginAttempt.count({ where: { ipAddress: ip, success: false, createdAt: { gte: since } } }) : Promise.resolve(0),
  ]);
  return byId >= s.maxFailedLogins || byIp >= s.maxFailedLogins * 4;
}

export async function recordLoginAttempt(identifier: string, ip: string | null, success: boolean) {
  await prisma.loginAttempt.create({ data: { identifier, ipAddress: ip, success } });
  if (Math.random() < 0.02) {
    await prisma.loginAttempt.deleteMany({ where: { createdAt: { lt: new Date(Date.now() - 30 * 86400_000) } } });
  }
}
