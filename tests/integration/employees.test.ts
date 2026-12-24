import { describe, expect, it } from "vitest";
import pg from "pg";
import { prisma } from "@/lib/db";
import { ForbiddenError } from "@/lib/auth/guard";
import { ConflictError } from "@/server/action";
import { decryptString } from "@/lib/crypto";
import { createEmployee, getProfile, updateEmployee } from "@/server/services/employees";
import { createMinijobEmployee, createTestUser } from "../helpers/fixtures";

describe("Mitarbeiterverwaltung", () => {
  it("speichert IBAN, Steuer-ID und SV-Nummer verschlüsselt in der Datenbank", async () => {
    const admin = await createTestUser("ADMIN");
    const id = await createMinijobEmployee(admin.user);
    const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
    await client.connect();
    const tax = await client.query('SELECT "taxIdEnc" FROM "EmployeeTaxData" WHERE "employeeId" = $1', [id]);
    const sv = await client.query('SELECT "svNumberEnc" FROM "EmployeeSocialInsurance" WHERE "employeeId" = $1', [id]);
    const bank = await client.query('SELECT "ibanEnc" FROM "EmployeeBankAccount" WHERE "employeeId" = $1', [id]);
    await client.end();
    const { employee } = (await getProfile(admin.user, id))!;
    expect(employee.tax.taxId).toMatch(/^\d{11}$/);
    expect(employee.sv.svNumber).toMatch(/^\d{8}[A-Z]\d{3}$/);
    expect(tax.rows[0].taxIdEnc).toMatch(/^v1\./);
    expect(tax.rows[0].taxIdEnc).not.toContain(employee.tax.taxId);
    expect(decryptString(tax.rows[0].taxIdEnc)).toBe(employee.tax.taxId);
    expect(sv.rows[0].svNumberEnc).not.toContain(employee.sv.svNumber);
    expect(bank.rows[0].ibanEnc).not.toContain("DE02120300000000202051");
  });

  it("validiert Eingaben zentral (Steuer-ID, IBAN, Pflichtfelder)", async () => {
    const admin = await createTestUser("ADMIN");
    await expect(createMinijobEmployee(admin.user, { taxId: "12345678901" })).rejects.toThrow();
    await expect(createMinijobEmployee(admin.user, { iban: "DE00123" })).rejects.toThrow();
    await expect(createEmployee(admin.user, { firstName: "", lastName: "" }, null)).rejects.toThrow();
  });

  it("zwei Benutzer gleichzeitig: keine gegenseitige Überschreibung (optimistische Sperre)", async () => {
    const a = await createTestUser("ADMIN");
    const b = await createTestUser("HR");
    const id = await createMinijobEmployee(a.user);
    const e = await prisma.employee.findUniqueOrThrow({ where: { id } });
    // Beide haben denselben Stand (Version) geladen und speichern gleichzeitig
    const results = await Promise.allSettled([
      updateEmployee(a.user, id, { city: "Mainz" }, { version: e.version }, null),
      updateEmployee(b.user, id, { city: "Wiesbaden" }, { version: e.version }, null),
    ]);
    const ok = results.filter((r) => r.status === "fulfilled");
    const failed = results.filter((r) => r.status === "rejected") as PromiseRejectedResult[];
    expect(ok).toHaveLength(1);
    expect(failed).toHaveLength(1);
    expect(failed[0]!.reason).toBeInstanceOf(ConflictError);
    const after = await prisma.employee.findUniqueOrThrow({ where: { id } });
    expect(after.version).toBe(e.version + 1);
    expect(["Mainz", "Wiesbaden"]).toContain(after.city);
  });

  it("Vergütungshistorie: neuer Stand ab Datum, alter bleibt erhalten", async () => {
    const admin = await createTestUser("ADMIN");
    const id = await createMinijobEmployee(admin.user);
    await updateEmployee(admin.user, id, { "employment.hourlyWage": "15,50" }, { validFrom: "2026-06-01" }, null);
    const hist = await prisma.employment.findMany({ where: { employeeId: id }, orderBy: { validFrom: "asc" } });
    expect(hist.map((h) => Number(h.hourlyWage))).toEqual([15.04, 15.5]);
    // HR ohne Gehaltsrecht ändert Wochenstunden – Vergütung wird übernommen
    const hr = await createTestUser("HR");
    await updateEmployee(hr.user, id, { "employment.weeklyHours": "8" }, { validFrom: "2026-09-01" }, null);
    await expect(updateEmployee(hr.user, id, { "employment.hourlyWage": "99" }, { validFrom: "2026-09-01" }, null)).rejects.toBeInstanceOf(ForbiddenError);
    const sep = await prisma.employment.findFirstOrThrow({ where: { employeeId: id, validFrom: new Date("2026-09-01") } });
    expect(Number(sep.hourlyWage)).toBe(15.5);
  });
});
