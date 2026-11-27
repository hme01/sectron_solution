import { describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { ConflictError, UserError } from "@/server/action";
import { calculatePayslip, checkPayslip, createCorrection, createDraft, finalizePayslip, yearToDate } from "@/server/services/payroll";
import { batchCalculate, batchCheck, batchFinalize, previousRecurringItems } from "@/server/services/payroll-batch";
import { readDocument } from "@/server/services/documents";
import { updateTax } from "@/server/services/employees";
import type { PayrollResult } from "@/lib/payroll/engine/types";
import { createMinijobEmployee, createTestUser } from "../helpers/fixtures";

async function lock(id: string) {
  return (await prisma.payslip.findUniqueOrThrow({ where: { id } })).lockVersion;
}

describe("Abrechnungsworkflow, Archiv und Jahreswerte", () => {
  it("Referenzfall Minijob: Entwurf → Berechnet → Geprüft → Abgeschlossen mit PDF", async () => {
    const admin = await createTestUser("ADMIN");
    await prisma.company.updateMany({ data: { u1Participation: false } });
    const payroll = await createTestUser("PAYROLL");
    const empId = await createMinijobEmployee(admin.user);
    const id = await createDraft(payroll.user, empId, 2026, 3, null);
    expect((await prisma.payslip.findUniqueOrThrow({ where: { id } })).status).toBe("DRAFT");

    const res = await calculatePayslip(payroll.user, id, await lock(id), { time: { regularHours: 36 }, manualItems: [] }, null);
    expect(res.totals.grossTotal).toBe(541.44);
    expect(res.sv.rv.employee).toBe(19.49);
    expect(res.net.payout).toBe(521.95);
    expect(res.employer.svEmployer).toBe(151.61);
    expect(res.employer.additionalCosts).toBe(12.82);
    expect(res.employer.totalCost).toBe(705.87);

    await checkPayslip(payroll.user, id, await lock(id), true, null);
    await finalizePayslip(payroll.user, id, await lock(id), null);
    const p = await prisma.payslip.findUniqueOrThrow({ where: { id }, include: { items: true } });
    expect(p.status).toBe("FINALIZED");
    expect(Number(p.payout)).toBe(521.95);
    expect(p.items).toHaveLength(1);
    expect(p.parameterSetId).not.toBeNull();
    expect((p.parameterSnapshot as { year: number }).year).toBe(2026);
    expect((p.masterDataSnapshot as { employee: { lastName: string } }).employee.lastName).toMatch(/^Test/);
    expect((p.companySnapshot as { name: string }).name).toBeTruthy();
    const doc = await readDocument(p.pdfDocumentId!);
    expect(doc!.data.subarray(0, 5).toString()).toBe("%PDF-");
    expect(doc!.sha256).toBe(p.pdfSha256);
    // PDF ist verschlüsselt gespeichert
    const raw = await prisma.document.findUniqueOrThrow({ where: { id: p.pdfDocumentId! } });
    expect(Buffer.from(raw.data).subarray(0, 5).toString()).not.toBe("%PDF-");

    // Jahreswerte
    const yt = await prisma.employeeYearTotal.findUniqueOrThrow({ where: { employeeId_year: { employeeId: empId, year: 2026 } } });
    expect(Number(yt.grossTotal)).toBe(541.44);
    expect(Number(yt.payout)).toBe(521.95);
    await prisma.company.updateMany({ data: { u1Participation: true } });
  });

  it("abgeschlossene Abrechnungen sind unveränderlich; Korrektur als neue Version", async () => {
    const admin = await createTestUser("ADMIN");
    const empId = await createMinijobEmployee(admin.user);
    const id = await createDraft(admin.user, empId, 2026, 4, null);
    await calculatePayslip(admin.user, id, await lock(id), { time: { regularHours: 30 }, manualItems: [] }, null);
    await checkPayslip(admin.user, id, await lock(id), true, null);
    await finalizePayslip(admin.user, id, await lock(id), null);
    const original = await prisma.payslip.findUniqueOrThrow({ where: { id } });

    await expect(calculatePayslip(admin.user, id, original.lockVersion, { time: { regularHours: 40 }, manualItems: [] }, null)).rejects.toBeInstanceOf(UserError);
    // Erneutes "Anlegen" öffnet die bestehende Abrechnung statt eine zweite anzulegen
    expect(await createDraft(admin.user, empId, 2026, 4, null)).toBe(id);

    await expect(createCorrection(admin.user, id, "kurz", null)).rejects.toThrow();
    const corrId = await createCorrection(admin.user, id, "Nachträglich gemeldete Stunden", null);
    const corr = await prisma.payslip.findUniqueOrThrow({ where: { id: corrId } });
    expect(corr.version).toBe(2);
    expect(corr.supersedesId).toBe(id);
    await calculatePayslip(admin.user, corrId, corr.lockVersion, { time: { regularHours: 34 }, manualItems: [] }, null);
    await checkPayslip(admin.user, corrId, await lock(corrId), true, null);
    await finalizePayslip(admin.user, corrId, await lock(corrId), null);

    const after = await prisma.payslip.findUniqueOrThrow({ where: { id } });
    expect(after.status).toBe("CORRECTED");
    // Inhalt der Originalversion unverändert
    expect(after.result).toEqual(original.result);
    expect(after.pdfSha256).toBe(original.pdfSha256);
    expect(after.payout?.toString()).toBe(original.payout?.toString());
    const yt = await prisma.employeeYearTotal.findUniqueOrThrow({ where: { employeeId_year: { employeeId: empId, year: 2026 } } });
    expect(Number(yt.grossTotal)).toBe(Math.round(34 * 15.04 * 100) / 100);
  });

  it("Prüfen ist bei blockierenden Fällen gesperrt", async () => {
    const admin = await createTestUser("ADMIN");
    const empId = await createMinijobEmployee(admin.user);
    const e = await prisma.employee.findUniqueOrThrow({ where: { id: empId } });
    // Minijob mit individueller Besteuerung ist (noch) nicht unterstützt
    await updateTax(admin.user, empId, { taxId: "86095742719", taxClass: "1", childAllowances: "0", denomination: "--", federalState: "HE", monthlyAllowance: "0", monthlyAddition: "0" }, e.version, null);
    const id = await createDraft(admin.user, empId, 2026, 5, null);
    const res = await calculatePayslip(admin.user, id, await lock(id), { time: { regularHours: 30 }, manualItems: [] }, null);
    expect(res.issues.some((i) => i.level === "BLOCKING")).toBe(true);
    await expect(checkPayslip(admin.user, id, await lock(id), true, null)).rejects.toThrow(/nicht unterstützt|fehlerhaft/);
    await expect(finalizePayslip(admin.user, id, await lock(id), null)).rejects.toThrow();
  });

  it("geänderte Stammdaten nach Berechnung erzwingen Neuberechnung", async () => {
    const admin = await createTestUser("ADMIN");
    const empId = await createMinijobEmployee(admin.user);
    const id = await createDraft(admin.user, empId, 2026, 6, null);
    await calculatePayslip(admin.user, id, await lock(id), { time: { regularHours: 20 }, manualItems: [] }, null);
    await prisma.employeeTaxData.update({ where: { employeeId: empId }, data: { federalState: "BY" } });
    await expect(checkPayslip(admin.user, id, await lock(id), true, null)).rejects.toThrow(/neu berechnen/);
  });

  it("gleichzeitiges Bearbeiten derselben Abrechnung: zweiter Speichervorgang wird abgewiesen", async () => {
    const a = await createTestUser("PAYROLL");
    const b = await createTestUser("PAYROLL");
    const admin = await createTestUser("ADMIN");
    const empId = await createMinijobEmployee(admin.user);
    const [id1, id2] = await Promise.all([createDraft(a.user, empId, 2026, 7, null), createDraft(b.user, empId, 2026, 7, null)]);
    expect(id1).toBe(id2); // kein doppelter Entwurf
    const v = await lock(id1);
    const results = await Promise.allSettled([
      calculatePayslip(a.user, id1, v, { time: { regularHours: 10 }, manualItems: [] }, null),
      calculatePayslip(b.user, id1, v, { time: { regularHours: 20 }, manualItems: [] }, null),
    ]);
    const rejected = results.filter((r) => r.status === "rejected") as PromiseRejectedResult[];
    expect(rejected).toHaveLength(1);
    expect(rejected[0]!.reason).toBeInstanceOf(ConflictError);
  });

  it("Lohnarten: zusätzliche Positionen, Zuschläge und Jahreswerte (Vorwerte)", async () => {
    const admin = await createTestUser("ADMIN");
    const empId = await createMinijobEmployee(admin.user, { employmentType: "VOLLZEIT", payType: "SALARY", monthlySalary: "3000", hourlyWage: "", weeklyHours: "40", minijobFlatTax: "", kvKey: "1", rvKey: "1", avKey: "1", pvKey: "1", personGroup: "101", kvAdditionalRate: "2,9", entryDate: "2026-01-01" });
    for (const month of [1, 2]) {
      const id = await createDraft(admin.user, empId, 2026, month, null);
      await calculatePayslip(admin.user, id, await lock(id), {
        time: { sundayHours: month === 2 ? 8 : 0 },
        manualItems: month === 2 ? [{ code: "500", name: "Fahrtkostenzuschuss", category: "FAHRTKOSTEN", taxTreatment: "PAUSCHAL", svTreatment: "FREI", amount: 60 }] : [],
      }, null);
      await checkPayslip(admin.user, id, await lock(id), true, null);
      await finalizePayslip(admin.user, id, await lock(id), null);
    }
    const feb = await prisma.payslip.findFirstOrThrow({ where: { employeeId: empId, month: 2 } });
    const r = feb.result as unknown as PayrollResult;
    expect(r.lines.map((l) => l.code).sort()).toEqual(["200", "300", "500"]);
    expect(r.employer.flatTaxOther).toBe(9);
    expect(r.ytdAfter.months).toBe(2);
    const ytd = await yearToDate(empId, 2026, 3, new Date("2026-01-01"));
    expect(ytd.months).toBe(2);
    expect(ytd.complete).toBe(true);
    expect(ytd.grossTotal).toBe(r.ytdAfter.grossTotal);
  });
  it("Märzklausel mit Vorjahreswerten aus abgeschlossenen Abrechnungen", async () => {
    const admin = await createTestUser("ADMIN");
    const empId = await createMinijobEmployee(admin.user, { employmentType: "VOLLZEIT", payType: "SALARY", monthlySalary: "6000", hourlyWage: "", weeklyHours: "40", minijobFlatTax: "", kvKey: "1", rvKey: "1", avKey: "1", pvKey: "1", personGroup: "101", kvAdditionalRate: "2,9", entryDate: "2025-01-01" });
    const run = async (year: number, month: number, manualItems: unknown[] = []) => {
      const id = await createDraft(admin.user, empId, year, month, null);
      const res = await calculatePayslip(admin.user, id, await lock(id), { time: {}, manualItems }, null);
      if (!res.issues.some((i) => i.level === "BLOCKING")) {
        await checkPayslip(admin.user, id, await lock(id), true, null);
        await finalizePayslip(admin.user, id, await lock(id), null);
      }
      return res;
    };
    for (let m = 1; m <= 12; m++) await run(2025, m);
    await run(2026, 1);
    const feb = await run(2026, 2, [{ code: "420", name: "Prämie", category: "BONUS", taxTreatment: "SONSTIGER_BEZUG", svTreatment: "EINMALIG", amount: 5000 }]);
    expect(feb.issues.some((i) => i.code === "MAERZKLAUSEL")).toBe(false);
    expect(feb.sv.oneTimePayment?.assignedToPreviousYear).toBe(true);
    // Vorjahr: 12 × min(6.000, 5.512,50) = 66.150 → kein KV-Raum mehr; RV: 96.600 − 72.000 = 24.600
    expect(feb.sv.oneTimePayment?.kv).toBe(0);
    expect(feb.sv.oneTimePayment?.rv).toBe(5000);
    expect(feb.tax.incomeTaxOther).toBeGreaterThan(0);
  });
  it("Sammelabrechnung: mehrere Mitarbeiter berechnen, prüfen, abschließen; wiederkehrende Lohnarten übernehmen", async () => {
    const admin = await createTestUser("ADMIN");
    const a = await createMinijobEmployee(admin.user, { entryDate: "2026-01-01" });
    const b = await createMinijobEmployee(admin.user, { entryDate: "2026-01-01" });
    // Vormonat mit wiederkehrender Lohnart (Jobticket) und Einmalzahlung (wird nicht übernommen)
    const prevId = await createDraft(admin.user, a, 2026, 8, null);
    await calculatePayslip(admin.user, prevId, await lock(prevId), { time: { regularHours: 20 }, manualItems: [
      { code: "510", name: "Deutschlandticket", category: "FAHRTKOSTEN", taxTreatment: "STEUERFREI", svTreatment: "FREI", amount: 58 },
      { code: "420", name: "Prämie", category: "BONUS", taxTreatment: "SONSTIGER_BEZUG", svTreatment: "EINMALIG", amount: 100 },
    ] }, null);
    const recurring = await previousRecurringItems(a, 2026, 9);
    expect(recurring.map((i) => i.code)).toEqual(["510"]);

    const calc = await batchCalculate(admin.user, 2026, 9, [
      { employeeId: a, time: { regularHours: 30 } },
      { employeeId: b, time: { regularHours: 25, sundayHours: 4 } },
    ], true, null);
    expect(calc.every((r) => r.ok)).toBe(true);
    const pa = await prisma.payslip.findFirstOrThrow({ where: { employeeId: a, year: 2026, month: 9 }, include: { items: true } });
    expect(pa.items.map((i) => i.code).sort()).toEqual(["102", "510"]);

    const checked = await batchCheck(admin.user, 2026, 9, true, null);
    expect(checked.filter((r) => r.ok).length).toBeGreaterThanOrEqual(2);
    const fin = await batchFinalize(admin.user, 2026, 9, null);
    expect(fin.filter((r) => r.ok).length).toBeGreaterThanOrEqual(2);
    expect((await prisma.payslip.findFirstOrThrow({ where: { employeeId: b, year: 2026, month: 9 } })).status).toBe("FINALIZED");

    // Abgeschlossene Zeilen bleiben bei erneutem Lauf unverändert
    const again = await batchCalculate(admin.user, 2026, 9, [{ employeeId: a, time: { regularHours: 99 } }], false, null);
    expect(again[0]!.message).toMatch(/abgeschlossen/);
  });
});
