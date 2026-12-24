import { describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { ForbiddenError } from "@/lib/auth/guard";
import { getProfile, updateEmployee } from "@/server/services/employees";
import { listEmployees } from "@/server/services/overview";
import { setPermissionOverrides } from "@/server/services/users";
import { createDraft, calculatePayslip, checkPayslip, finalizePayslip } from "@/server/services/payroll";
import { GET as sepaRoute } from "@/app/api/sepa/route";
import { GET as lohnkontoRoute } from "@/app/api/employees/[id]/lohnkonto/route";
import { GET as exportRoute2 } from "@/app/api/employees/[id]/export/route";
import { writeFileSync } from "node:fs";
import { encryptString } from "@/lib/crypto";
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
    await updateEmployee(admin.user, id, { "employment.hourlyWage": "15,50" }, { validFrom: "2026-06-01" }, null);
    const { employee: seen, gaps, problems } = (await getProfile(hr.user, id))!;
    expect(seen.lastName).toMatch(/^Test/);
    expect([seen.tax.taxId, seen.sv.svNumber, seen.bank.iban ?? ""]).toEqual(["", "", ""]);
    expect(seen.employment).toMatchObject({ hourlyWage: null, monthlySalary: null });
    expect(JSON.stringify(seen)).not.toMatch(/15\.04|15\.5|DE02120300000000202051/);
    // Fehlende Angaben anderer Bereiche verraten nichts
    expect([...gaps, ...problems].filter((g) => /^(tax|sv|bank)\./.test(g.field))).toEqual([]);
    const full = (await getProfile(admin.user, id))!.employee;
    expect(full.periods!.employment!.map((p) => p.value.hourlyWage)).toEqual([15.04, 15.5]);
    expect(full.bank.iban).toBe("DE02120300000000202051");
  });

  it("Lesender Zugriff darf nichts bearbeiten", async () => {
    const admin = await createTestUser("ADMIN");
    const ro = await createTestUser("READONLY");
    const id = await createMinijobEmployee(admin.user);
    const changes: Record<string, string>[] = [{ "tax.taxClass": "3" }, { "bank.iban": "" }, { city: "Köln" }, { "sv.numberOfChildren": "2" }, { "employment.hourlyWage": "20" }];
    for (const change of changes) {
      await expect(updateEmployee(ro.user, id, change, {}, null)).rejects.toBeInstanceOf(ForbiddenError);
    }
    await expect(createDraft(ro.user, id, 2026, 3, null)).rejects.toBeInstanceOf(ForbiddenError);
    expect((await listEmployees(ro.user)).length).toBeGreaterThan(0);
  });

  it("individuelle Rechte: Gehaltsansicht gezielt freigeben bzw. entziehen", async () => {
    const admin = await createTestUser("ADMIN");
    const hr = await createTestUser("HR");
    const id = await createMinijobEmployee(admin.user);
    await setPermissionOverrides(admin.user, hr.user.id, { "employees.salary.view": "grant" }, null);
    const hrNow = (await loadUserForSession(sha256Hex(hr.token), hr.user.id))!;
    expect((await getProfile(hrNow, id))!.employee.employment.hourlyWage).toBe(15.04);
    const payroll = await createTestUser("PAYROLL");
    await setPermissionOverrides(admin.user, payroll.user.id, { "employees.bank.view": "deny" }, null);
    const payrollNow = (await loadUserForSession(sha256Hex(payroll.token), payroll.user.id))!;
    expect((await getProfile(payrollNow, id))!.employee.bank.iban ?? "").toBe("");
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

  it("SEPA-Datei nur mit Abrechnungs- und Bankdatenrecht; enthält nur abgeschlossene Abrechnungen", async () => {
    const admin = await createTestUser("ADMIN");
    const payroll = await createTestUser("PAYROLL");
    const hr = await createTestUser("HR");
    await prisma.company.updateMany({ data: { ibanEnc: encryptString("DE89370400440532013000"), bic: "COBADEFFXXX" } });
    const id = await createMinijobEmployee(admin.user, { entryDate: "2026-01-01" });
    const slip = await createDraft(admin.user, id, 2026, 10, null);
    const lv = async () => (await prisma.payslip.findUniqueOrThrow({ where: { id: slip } })).lockVersion;
    await calculatePayslip(admin.user, slip, await lv(), { time: { regularHours: 30 }, manualItems: [] }, null);
    const url = "http://localhost/api/sepa?jahr=2026&monat=10&datum=2026-10-30";
    actAs(payroll.token);
    expect((await sepaRoute(new Request(url))).status).toBe(422); // noch nicht abgeschlossen
    await checkPayslip(admin.user, slip, await lv(), true, null);
    await finalizePayslip(admin.user, slip, await lv(), null);
    actAs(hr.token);
    expect((await sepaRoute(new Request(url))).status).toBe(403);
    actAs(payroll.token);
    const res = await sepaRoute(new Request(url));
    expect(res.status).toBe(200);
    const xml = await res.text();
    expect(xml).toContain("<IBAN>DE02120300000000202051</IBAN>");
    expect(xml).toContain("<CtgyPurp><Cd>SALA</Cd></CtgyPurp>");
    actAs(null);
  });

  it("Lohnkonto-PDF und DSGVO-Datenauskunft nur mit passenden Rechten", async () => {
    const admin = await createTestUser("ADMIN");
    const payroll = await createTestUser("PAYROLL");
    const hr = await createTestUser("HR");
    const id = await createMinijobEmployee(admin.user, { entryDate: "2026-01-01", lastName: "Auskunft" });
    for (const m of [1, 2]) {
      const slip = await createDraft(admin.user, id, 2026, m, null);
      const lv = async () => (await prisma.payslip.findUniqueOrThrow({ where: { id: slip } })).lockVersion;
      await calculatePayslip(admin.user, slip, await lv(), { time: { regularHours: 20 + m }, manualItems: [] }, null);
      await checkPayslip(admin.user, slip, await lv(), true, null);
      await finalizePayslip(admin.user, slip, await lv(), null);
    }
    const lk = () => lohnkontoRoute(new Request(`http://localhost/api/employees/${id}/lohnkonto?jahr=2026`), { params: Promise.resolve({ id }) });
    const ex = () => exportRoute2(new Request(`http://localhost/api/employees/${id}/export`), { params: Promise.resolve({ id }) });
    actAs(hr.token);
    expect((await lk()).status).toBe(403);
    expect((await ex()).status).toBe(403);
    actAs(payroll.token);
    const pdf = await lk();
    expect(pdf.status).toBe(200);
    const bytes = Buffer.from(await pdf.arrayBuffer());
    expect(bytes.subarray(0, 5).toString()).toBe("%PDF-");
    if (process.env.LOHNKONTO_SAMPLE) writeFileSync(process.env.LOHNKONTO_SAMPLE, bytes);
    expect((await ex()).status).toBe(403); // Lohnbuchhaltung: keine vollständige Datenauskunft
    actAs(admin.token);
    const res = await ex();
    expect(res.status).toBe(200);
    const json = JSON.parse(await res.text());
    expect(json.person.nachname).toBe("Auskunft");
    expect(json.bankverbindung.iban).toBe("DE02120300000000202051");
    expect(json.steuer.steuerId).toBe((await getProfile(admin.user, id))!.employee.tax.taxId);
    expect(json.aenderungen.length).toBeGreaterThan(0);
    expect(json.abrechnungen).toHaveLength(2);
    actAs(null);
  });
});
