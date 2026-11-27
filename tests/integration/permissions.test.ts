import { describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { ForbiddenError } from "@/lib/auth/guard";
import { getEmployeeView, listEmployees, updateTax, updateBank } from "@/server/services/employees";
import { setPermissionOverrides } from "@/server/services/users";
import { createDraft, calculatePayslip } from "@/server/services/payroll";
import { GET as pdfRoute } from "@/app/api/payslips/[id]/pdf/route";
import { GET as exportRoute } from "@/app/api/export/payroll/route";
import { actAs, createMinijobEmployee, createTestUser } from "../helpers/fixtures";
import { loadUserForSession } from "@/lib/auth/guard";
import { sha256Hex } from "@/lib/crypto";

describe("Rollen und Berechtigungen (serverseitig)", () => {
  it("Personalverwaltung sieht keine Gehälter, Bank-, Steuer- oder SV-Daten", async () => {
    const admin = await createTestUser("ADMIN");
    const hr = await createTestUser("HR");
    const id = await createMinijobEmployee(admin.user);
    const view = (await getEmployeeView(hr.user, id))!;
    expect(view.personal.lastName).toMatch(/^Test/);
    expect(view.tax).toBeNull();
    expect(view.sv).toBeNull();
    expect(view.bank).toBeNull();
    expect(view.employment?.hourlyWage).toBeNull();
    expect(view.employment?.payType).toBeNull();
    expect(view.employmentHistory.every((h) => h.hourlyWage === null && h.monthlySalary === null)).toBe(true);
    const full = (await getEmployeeView(admin.user, id))!;
    expect(full.employment?.hourlyWage).toBe(15.04);
    expect(full.bank?.iban).toBe("DE02120300000000202051");
  });

  it("Lesender Zugriff darf nichts bearbeiten", async () => {
    const admin = await createTestUser("ADMIN");
    const ro = await createTestUser("READONLY");
    const id = await createMinijobEmployee(admin.user);
    const e = await prisma.employee.findUniqueOrThrow({ where: { id } });
    await expect(updateTax(ro.user, id, { taxClass: "1", childAllowances: "0", denomination: "--", federalState: "HE", monthlyAllowance: "0", monthlyAddition: "0" }, e.version, null)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(updateBank(ro.user, id, {}, e.version, null)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(createDraft(ro.user, id, 2026, 3, null)).rejects.toBeInstanceOf(ForbiddenError);
    expect((await listEmployees(ro.user, {})).length).toBeGreaterThan(0);
  });

  it("individuelle Rechte: Gehaltsansicht gezielt freigeben bzw. entziehen", async () => {
    const admin = await createTestUser("ADMIN");
    const hr = await createTestUser("HR");
    const id = await createMinijobEmployee(admin.user);
    await setPermissionOverrides(admin.user, hr.user.id, { "employees.salary.view": "grant" }, null);
    const hrNow = (await loadUserForSession(sha256Hex(hr.token), hr.user.id))!;
    expect((await getEmployeeView(hrNow, id))!.employment?.hourlyWage).toBe(15.04);
    const payroll = await createTestUser("PAYROLL");
    await setPermissionOverrides(admin.user, payroll.user.id, { "employees.bank.view": "deny" }, null);
    const payrollNow = (await loadUserForSession(sha256Hex(payroll.token), payroll.user.id))!;
    expect((await getEmployeeView(payrollNow, id))!.bank).toBeNull();
  });

  it("ohne Berechtigung kein Abruf fremder Gehaltsinformationen per URL/API (PDF, Export)", async () => {
    const admin = await createTestUser("ADMIN");
    const payroll = await createTestUser("PAYROLL");
    const hr = await createTestUser("HR");
    const ro = await createTestUser("READONLY");
    const id = await createMinijobEmployee(admin.user);
    const payslipId = await createDraft(payroll.user, id, 2026, 3, null);
    const p = await prisma.payslip.findUniqueOrThrow({ where: { id: payslipId } });
    await calculatePayslip(payroll.user, payslipId, p.lockVersion, { time: { regularHours: 36 }, manualItems: [] }, null);
    const call = () => pdfRoute(new Request(`http://localhost/api/payslips/${payslipId}/pdf`), { params: Promise.resolve({ id: payslipId }) });

    actAs(null);
    expect((await call()).status).toBe(401);
    actAs(hr.token);
    expect((await call()).status).toBe(403);
    actAs(ro.token);
    expect((await call()).status).toBe(403);
    actAs(payroll.token);
    const ok = await call();
    expect(ok.status).toBe(200);
    expect(Buffer.from(await ok.arrayBuffer()).subarray(0, 5).toString()).toBe("%PDF-");

    actAs(payroll.token); // Lohnbuchhaltung hat standardmäßig kein Exportrecht
    expect((await exportRoute(new Request("http://localhost/api/export/payroll?jahr=2026"))).status).toBe(403);
    actAs(admin.token);
    expect((await exportRoute(new Request("http://localhost/api/export/payroll?jahr=2026"))).status).toBe(200);
    actAs(null);
  });
});
