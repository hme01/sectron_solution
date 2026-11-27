/**
 * Datenbank-Initialisierung (idempotent – kann bei jedem Start ausgeführt werden).
 *
 *  - Systemrollen inkl. Standardrechten (bestehende Anpassungen bleiben erhalten;
 *    die Rolle ADMIN erhält stets alle Rechte)
 *  - Standard-Lohnarten
 *  - Gesetzliche Jahresparameter (Version 1 je Jahr)
 *  - Platzhalter-Firmendatensatz
 *  - Erster Administrator aus INITIAL_ADMIN_* (nur wenn noch kein Benutzer existiert)
 *  - Optional Demodaten (SEED_DEMO=true) mit fiktiven Personen
 */
import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client";
import { DEFAULT_ROLES, ALL_PERMISSIONS, ROLE_KEYS } from "../src/lib/auth/permissions";
import { hashPassword, validatePasswordPolicy } from "../src/lib/auth/password";
import { DEFAULT_WAGE_TYPES } from "../src/lib/payroll/wage-types";
import { BUILTIN_PARAMETERS } from "../src/lib/payroll/params";

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) });

async function seedRoles() {
  for (const key of ROLE_KEYS) {
    const def = DEFAULT_ROLES[key];
    const existing = await prisma.role.findUnique({ where: { key } });
    if (!existing) {
      await prisma.role.create({
        data: { key, name: def.name, description: def.description, isSystem: true, permissions: { create: def.permissions.map((permission) => ({ permission })) } },
      });
      console.log(`  Rolle angelegt: ${def.name}`);
    } else if (key === "ADMIN") {
      await prisma.rolePermission.createMany({ data: ALL_PERMISSIONS.map((permission) => ({ roleId: existing.id, permission })), skipDuplicates: true });
    }
  }
}

async function seedWageTypes() {
  for (const wt of DEFAULT_WAGE_TYPES) {
    const exists = await prisma.wageType.findUnique({ where: { code: wt.code } });
    if (exists) continue;
    await prisma.wageType.create({
      data: {
        code: wt.code, name: wt.name, category: wt.category, unit: wt.unit, taxTreatment: wt.taxTreatment, svTreatment: wt.svTreatment,
        flatTaxRate: wt.flatTaxRate ?? null, sfnKind: wt.sfnKind ?? null, defaultPercent: wt.defaultPercent ?? null,
        description: wt.description ?? null, isSystem: true, sortOrder: wt.sortOrder,
      },
    });
  }
}

async function seedParameters() {
  for (const [year, data] of Object.entries(BUILTIN_PARAMETERS)) {
    const exists = await prisma.legalParameterSet.findFirst({ where: { year: Number(year) } });
    if (exists) continue;
    await prisma.legalParameterSet.create({
      data: { year: Number(year), version: 1, validFrom: new Date(`${data.validFrom}T00:00:00Z`), name: data.label, data, source: data.sources.join("\n"), status: "ACTIVE" },
    });
    console.log(`  Jahresparameter ${year} angelegt`);
  }
}

async function seedCompany() {
  if ((await prisma.company.count()) === 0) {
    await prisma.company.create({ data: { name: "Meine Firma (bitte Firmendaten erfassen)" } });
  }
}

async function seedAdmin() {
  if ((await prisma.user.count()) > 0) return;
  const username = (process.env.INITIAL_ADMIN_USERNAME || "admin").toLowerCase();
  const email = (process.env.INITIAL_ADMIN_EMAIL || "admin@example.local").toLowerCase();
  const password = process.env.INITIAL_ADMIN_PASSWORD;
  if (!password) {
    console.warn("  ⚠ Kein INITIAL_ADMIN_PASSWORD gesetzt – kein Administrator angelegt. Alternativ: npm run admin:create");
    return;
  }
  const policy = validatePasswordPolicy(password);
  if (policy) throw new Error(`INITIAL_ADMIN_PASSWORD erfüllt die Passwortrichtlinie nicht: ${policy}`);
  const role = await prisma.role.findUniqueOrThrow({ where: { key: "ADMIN" } });
  await prisma.user.create({
    data: { username, email, displayName: "Administrator", passwordHash: await hashPassword(password), status: "ACTIVE", roleId: role.id, mustChangePassword: true },
  });
  console.log(`  Administrator "${username}" angelegt (Passwort muss bei der ersten Anmeldung geändert werden).`);
}

async function main() {
  console.log("Seed: Datenbank wird initialisiert …");
  await seedRoles();
  await seedWageTypes();
  await seedParameters();
  await seedCompany();
  await seedAdmin();
  if (process.env.SEED_DEMO === "true") {
    const { seedDemo } = await import("./seed-demo");
    await seedDemo(prisma);
  }
  console.log("Seed abgeschlossen.");
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
