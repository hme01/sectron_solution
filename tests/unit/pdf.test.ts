import { describe, expect, it } from "vitest";
import { renderPayslipPdf } from "@/lib/pdf/payslip";
import { calculatePayroll } from "@/lib/payroll/engine/calculate";
import { EMPTY_YTD } from "@/lib/payroll/engine/types";
import { PARAMS_2026 } from "@/lib/payroll/params/y2026";
import { encryptString } from "@/lib/crypto";

describe("PDF-Lohnabrechnung", () => {
  const result = calculatePayroll({
    year: 2026, month: 3, params: PARAMS_2026,
    employee: { birthDate: "1995-12-31", entryDate: "2026-03-01" },
    employment: { employmentType: "MINIJOB", payType: "HOURLY", hourlyWage: 15.04 },
    tax: { taxClass: 1, factor: null, childAllowances: 0, denomination: "--", federalState: "HE", monthlyAllowance: 0, monthlyAddition: 0, minijobFlatTax: true, hasTaxId: true },
    sv: { kvKey: "6", rvKey: "1", avKey: "0", pvKey: "0", personGroup: "109", kvAdditionalRate: 0, numberOfChildren: 0, childrenUnder25: 0, midijob: false, u1Rate: 0, u2Rate: 0 },
    company: { u1Participation: false },
    items: [{ code: "102", name: "Stundenlohn Minijob", category: "GRUNDLOHN", unit: "STD", quantity: 36, rate: 15.04, taxTreatment: "LAUFEND", svTreatment: "LAUFEND", isAutomatic: true }],
    ytd: EMPTY_YTD,
  });
  const input = {
    payslip: { id: "t1", year: 2026, month: 3, version: 1, finalizedAt: new Date("2026-04-14T10:00:00Z") },
    result,
    master: {
      employee: { personnelNumber: "90001", firstName: "Max", lastName: "Muster", birthDate: "1995-12-31", street: "Musterstraße 1", zip: "65929", city: "Frankfurt am Main", entryDate: "2026-03-01", exitDate: null },
      employment: { employmentType: "MINIJOB", payType: "HOURLY", hourlyWage: 15.04, monthlySalary: null, weeklyHours: 9 },
      tax: { taxIdEnc: encryptString("86095742719"), taxClass: 1, factor: null, childAllowances: 0, denomination: "--", monthlyAllowance: 0, minijobFlatTax: true },
      sv: { svNumberEnc: encryptString("12311295M014"), healthInsurerName: "Knappschaft", kvAdditionalRate: 0, personGroup: "109", kvKey: "6", rvKey: "1", avKey: "0", pvKey: "0" },
      bank: { accountHolder: "Max Muster", ibanEnc: encryptString("DE02120300000000202051"), bic: "BYLADEM1001", bankName: "Demobank" },
    },
    company: { name: "Muster GmbH", street: "Beispielstraße 15", zip: "65812", city: "Bad Soden am Taunus" },
  };

  it("erzeugt eine einseitige DIN-A4-PDF", async () => {
    const pdf = await renderPayslipPdf(input);
    const s = pdf.toString("latin1");
    expect(s.startsWith("%PDF-1.7")).toBe(true);
    expect((s.match(/\/Type \/Page\b/g) ?? []).length).toBe(1);
    expect(s).toMatch(/\/MediaBox \[0 0 595\.28 841\.89\]/);
    expect(pdf.length).toBeGreaterThan(3000);
  });

  it("bleibt bei vielen Lohnarten und Netto-Be-/Abzügen einseitig", async () => {
    const many = {
      ...result,
      lines: [
        ...Array.from({ length: 15 }, (_, i) => ({ ...result.lines[0]!, code: String(100 + i), name: `Lohnart ${i + 1}` })),
        ...Array.from({ length: 10 }, (_, i) => ({ ...result.lines[0]!, code: String(900 + i), name: `Abzug ${i + 1}`, category: "NETTOABZUG" as const, inGross: false, taxFlag: "N", svFlag: "N" })),
      ],
    };
    const pdf = await renderPayslipPdf({ ...input, result: many, draft: true, payslip: { ...input.payslip, version: 2, correctionReason: "Nachberechnung Zuschläge" } });
    const s = pdf.toString("latin1");
    expect((s.match(/\/Type \/Page\b/g) ?? []).length).toBe(1);
  });

  it("ist stabil reproduzierbar (gleiche Eingaben → gleiche Dateigröße)", async () => {
    const a = await renderPayslipPdf(input);
    const b = await renderPayslipPdf(input);
    // pdfkit erzeugt eine zufällige Dokument-ID; Inhalt und Länge sind identisch
    expect(a.length).toBe(b.length);
  });
});
