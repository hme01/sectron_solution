/**
 * Legt einen Administrator an oder setzt dessen Passwort zurück (Notfallzugang).
 *   npm run admin:create -- <benutzername> <email> <passwort>
 */
import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client";
import { hashPassword, validatePasswordPolicy } from "../src/lib/auth/password";

async function main() {
  const [username, email, password] = process.argv.slice(2).filter((a) => !a.startsWith("--"));
  if (!username || !email || !password) {
    console.error("Aufruf: npm run admin:create -- <benutzername> <email> <passwort>");
    process.exit(2);
  }
  const policy = validatePasswordPolicy(password, { username, email });
  if (policy) throw new Error(policy);
  const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) });
  try {
    const role = await prisma.role.findUniqueOrThrow({ where: { key: "ADMIN" } });
    const passwordHash = await hashPassword(password);
    const u = await prisma.user.upsert({
      where: { username: username.toLowerCase() },
      create: { username: username.toLowerCase(), email: email.toLowerCase(), displayName: "Administrator", passwordHash, status: "ACTIVE", roleId: role.id, mustChangePassword: true },
      update: { passwordHash, status: "ACTIVE", roleId: role.id, mustChangePassword: true, failedLoginCount: 0, lockedUntil: null },
    });
    await prisma.auditLog.create({ data: { action: "ADMIN_CLI", entityType: "User", entityId: u.id, summary: `Administrator ${u.username} über Kommandozeile angelegt/zurückgesetzt`, username: "system" } });
    console.log(`✔ Administrator "${u.username}" bereit. Passwort muss bei der ersten Anmeldung geändert werden.`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((e) => {
  console.error("✖", e instanceof Error ? e.message : e);
  process.exit(1);
});
