import { randomInt } from "node:crypto";
import { prisma } from "@/lib/db";
import { randomToken, sha256Hex } from "@/lib/crypto";
import { hashPassword } from "@/lib/auth/password";
import { loadUserForSession, type CurrentUser } from "@/lib/auth/guard";
import { createEmployee } from "@/server/services/employees";
import { EMPLOYEE_SECTIONS } from "@/lib/records/fields";
import { svNumber, taxId } from "./import-data";
import { sessionState } from "./session-state";

let counter = 0;
export const TEST_PASSWORD = "TestPasswort2026!";

/** Legt einen Benutzer mit Rolle an und erzeugt eine gültige Sitzung. */
export async function createTestUser(roleKey: "ADMIN" | "PAYROLL" | "HR" | "READONLY", opts: { password?: string } = {}): Promise<{ user: CurrentUser; token: string }> {
  counter++;
  const role = await prisma.role.findUniqueOrThrow({ where: { key: roleKey } });
  const username = `${roleKey.toLowerCase()}${counter}_${Date.now().toString(36)}`;
  const u = await prisma.user.create({
    data: { username, email: `${username}@test.local`, displayName: `Test ${roleKey}`, passwordHash: await hashPassword(opts.password ?? TEST_PASSWORD), status: "ACTIVE", roleId: role.id },
  });
  const token = randomToken(32);
  await prisma.session.create({ data: { id: sha256Hex(token), userId: u.id, expiresAt: new Date(Date.now() + 3600_000) } });
  const user = await loadUserForSession(sha256Hex(token), u.id);
  return { user: user!, token };
}

export function actAs(token: string | null) {
  sessionState.token = token;
}

/** Feldname (Spaltenkennung) → Pfad im Formular der Personalakte */
const PATHS = new Map(EMPLOYEE_SECTIONS.flatMap((s) => s.fields.map((f) => [f.path.split(".").pop()!, f.path] as const)));
PATHS.set("healthInsurerId", "sv.insurerId");
export const form = (values: Record<string, string>): Record<string, string> =>
  Object.fromEntries(Object.entries(values).map(([k, v]) => [k.includes(".") ? k : PATHS.get(k) ?? k, v === "on" ? "true" : v]));

/** Neun verschiedene Ziffern in zufälliger Reihenfolge, die erste kommt doppelt vor (Aufbau der Steuer-ID) */
function uniqueTaxId(): string {
  const digits = [..."0123456789"].map((d) => [randomInt(1 << 30), d] as const).sort((a, b) => a[0] - b[0]).map(([, d]) => d).join("");
  return taxId(digits.startsWith("0") ? digits.slice(1) + "0" : digits);
}

/** Krankenkasse mit diesem Zusatzbeitrag */
export async function testInsurer(additionalRate: string): Promise<string> {
  const name = `Testkasse ${additionalRate}`, rate = Number(additionalRate.replace(",", "."));
  return (await prisma.healthInsurer.upsert({ where: { name }, create: { name, additionalRate: rate, u1Rate: 0, u2Rate: 0 }, update: {} })).id;
}

export async function createMinijobEmployee(actor: CurrentUser, overrides: Record<string, string> = {}) {
  counter++;
  const { kvAdditionalRate, ...rest } = overrides;
  return createEmployee(
    actor,
    form({
      personnelNumber: `T${Date.now().toString(36)}${counter}`.slice(0, 20),
      firstName: "Max",
      lastName: `Test${counter}`,
      birthDate: "1995-12-31",
      street: "Teststraße 1",
      zip: "65929",
      city: "Frankfurt am Main",
      entryDate: "2026-03-01",
      employmentType: "MINIJOB",
      payType: "HOURLY",
      hourlyWage: "15,04",
      weeklyHours: "9",
      vacationDaysPerYear: "8",
      taxId: uniqueTaxId(),
      taxClass: "1",
      childAllowances: "0",
      denomination: "--",
      federalState: "HE",
      monthlyAllowance: "0",
      monthlyAddition: "0",
      minijobFlatTax: "on",
      svNumber: svNumber("31.12.1995", String.fromCharCode(65 + randomInt(26)), 10 + randomInt(80), String(10 + randomInt(90))),
      kvKey: "6",
      rvKey: "1",
      avKey: "0",
      pvKey: "0",
      personGroup: "109",
      numberOfChildren: "0",
      childrenUnder25: "0",
      iban: "DE02120300000000202051",
      bic: "BYLADEM1001",
      bankName: "Testbank",
      accountHolder: "Max Test",
      ...(kvAdditionalRate ? { healthInsurerId: await testInsurer(kvAdditionalRate) } : {}),
      ...rest,
    }),
    "127.0.0.1",
  );
}
