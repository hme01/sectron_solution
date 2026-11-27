import { describe, expect, it } from "vitest";
import pg from "pg";
import { prisma } from "@/lib/db";
import { ConflictError } from "@/server/action";
import { getEmployeeView, saveEmployment, updatePersonal, createEmployee } from "@/server/services/employees";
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
    expect(tax.rows[0].taxIdEnc).toMatch(/^v1\./);
    expect(tax.rows[0].taxIdEnc).not.toContain("86095742719");
    expect(sv.rows[0].svNumberEnc).not.toContain("12311295M014");
    expect(bank.rows[0].ibanEnc).not.toContain("DE02120300000000202051");
    const view = (await getEmployeeView(admin.user, id))!;
    expect(view.tax?.taxId).toBe("86095742719");
    expect(view.sv?.svNumber).toBe("12311295M014");
  });

  it("validiert Eingaben zentral (Steuer-ID, IBAN, Pflichtfelder)", async () => {
    const admin = await createTestUser("ADMIN");
    await expect(createMinijobEmployee(admin.user, { taxId: "12345678901" })).rejects.toThrow();
    await expect(createMinijobEmployee(admin.user, { iban: "DE00123" })).rejects.toThrow();
    await expect(createEmployee(admin.user, { personnelNumber: "X1", firstName: "", lastName: "A", birthDate: "1990-01-01", entryDate: "2026-01-01", employmentType: "VOLLZEIT", payType: "SALARY", monthlySalary: "3000" }, null)).rejects.toThrow();
  });

  it("zwei Benutzer gleichzeitig: keine gegenseitige Überschreibung (optimistische Sperre)", async () => {
    const a = await createTestUser("ADMIN");
    const b = await createTestUser("HR");
    const id = await createMinijobEmployee(a.user);
    const e = await prisma.employee.findUniqueOrThrow({ where: { id } });
    const base = { personnelNumber: e.personnelNumber, firstName: "Max", lastName: e.lastName, birthDate: "1995-12-31", entryDate: "2026-03-01" };
    // Beide haben denselben Stand (Version) geladen und speichern gleichzeitig
    const results = await Promise.allSettled([
      updatePersonal(a.user, id, { ...base, city: "Mainz" }, e.version, null),
      updatePersonal(b.user, id, { ...base, city: "Wiesbaden" }, e.version, null),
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
    let e = await prisma.employee.findUniqueOrThrow({ where: { id } });
    await saveEmployment(admin.user, id, { validFrom: "2026-06-01", employmentType: "MINIJOB", payType: "HOURLY", hourlyWage: "15,50", weeklyHours: "9" }, e.version, null);
    e = await prisma.employee.findUniqueOrThrow({ where: { id } });
    const hist = await prisma.employment.findMany({ where: { employeeId: id }, orderBy: { validFrom: "asc" } });
    expect(hist.map((h) => Number(h.hourlyWage))).toEqual([15.04, 15.5]);
    // HR ohne Gehaltsrecht ändert Wochenstunden – Vergütung wird übernommen
    const hr = await createTestUser("HR");
    await saveEmployment(hr.user, id, { validFrom: "2026-09-01", employmentType: "MINIJOB", weeklyHours: "8", hourlyWage: "99" }, e.version, null);
    const sep = await prisma.employment.findFirstOrThrow({ where: { employeeId: id, validFrom: new Date("2026-09-01") } });
    expect(Number(sep.hourlyWage)).toBe(15.5);
  });
});
