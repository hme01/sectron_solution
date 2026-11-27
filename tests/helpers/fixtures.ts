import { prisma } from "@/lib/db";
import { randomToken, sha256Hex } from "@/lib/crypto";
import { hashPassword } from "@/lib/auth/password";
import { loadUserForSession, type CurrentUser } from "@/lib/auth/guard";
import { createEmployee } from "@/server/services/employees";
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

export async function createMinijobEmployee(actor: CurrentUser, overrides: Record<string, string> = {}) {
  counter++;
  return createEmployee(
    actor,
    {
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
      taxId: "86095742719",
      taxClass: "1",
      childAllowances: "0",
      denomination: "--",
      federalState: "HE",
      monthlyAllowance: "0",
      monthlyAddition: "0",
      minijobFlatTax: "on",
      svNumber: "12311295M014",
      kvAdditionalRate: "0",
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
      ...overrides,
    },
    "127.0.0.1",
  );
}
