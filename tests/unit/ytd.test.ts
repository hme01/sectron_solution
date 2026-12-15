import { describe, expect, it } from "vitest";
import { calculatePayroll } from "@/lib/payroll/engine/calculate";
import { EMPTY_YTD, type PayrollResult } from "@/lib/payroll/engine/types";
import { PARAMS_2026 } from "@/lib/payroll/params/y2026";
import { addPreviousYearAssignments, expectedPriorMonths, sumYearToDate } from "@/lib/payroll/ytd";

const minijob = (month: number) =>
  calculatePayroll({
    year: 2026, month, params: PARAMS_2026,
    employee: { birthDate: "1995-12-31", entryDate: "2026-01-01" },
    tax: { taxClass: 1, factor: null, childAllowances: 0, denomination: "--", federalState: "HE", monthlyAllowance: 0, monthlyAddition: 0, minijobFlatTax: true, hasTaxId: true },
    company: { u1Participation: false },
    ytd: EMPTY_YTD,
    employment: { employmentType: "MINIJOB", payType: "HOURLY", hourlyWage: 15.04 },
    sv: { kvKey: "6", rvKey: "1", avKey: "0", pvKey: "0", personGroup: "109", kvAdditionalRate: 0, numberOfChildren: 0, childrenUnder25: 0, midijob: false, u1Rate: 0, u2Rate: 0 },
    items: [{ code: "102", name: "Stundenlohn Minijob", category: "GRUNDLOHN", unit: "STD", quantity: 36, rate: 15.04, taxTreatment: "LAUFEND", svTreatment: "LAUFEND", isAutomatic: true }],
  });

describe("Jahreswerte (Vorwerte) aus abgeschlossenen Abrechnungen", () => {
  it("liefert ohne Vormonate die leeren Jahreswerte", () => {
    expect(sumYearToDate([])).toEqual(EMPTY_YTD);
  });

  it("summiert die Vormonate und rundet auf Cent", () => {
    const jan = minijob(1);
    const feb = minijob(2);
    const ytd = sumYearToDate([jan, feb]);
    expect(ytd.months).toBe(2);
    expect(ytd.svDays).toBe(60);
    expect(ytd.grossTotal).toBeCloseTo(2 * 541.44, 2);
    expect(ytd.payout).toBeCloseTo(2 * 521.95, 2);
    expect(ytd.svEmployee).toBeCloseTo(2 * 19.49, 2);
    expect(ytd.rvGross).toBeCloseTo(2 * 541.44, 2);
    // Pauschal versteuerter Minijob: keine individuelle Lohnsteuer in den Vorwerten
    expect(ytd.taxLaufend).toBe(0);
    expect(ytd.flatTax).toBeCloseTo(jan.employer.flatTaxMinijob + feb.employer.flatTaxMinijob, 2);
    for (const v of Object.values(ytd)) {
      if (typeof v === "number") expect(Math.round(v * 100) / 100).toBe(v);
    }
  });

  it("ermittelt die erwarteten Vormonate seit Eintritt bzw. Jahresbeginn", () => {
    expect(expectedPriorMonths("2020-05-01", 2026, 3)).toBe(2); // Januar + Februar
    expect(expectedPriorMonths("2026-02-15", 2026, 3)).toBe(1); // nur Februar
    expect(expectedPriorMonths("2026-03-01", 2026, 3)).toBe(0); // Eintritt im Abrechnungsmonat
    expect(expectedPriorMonths("2027-01-01", 2026, 3)).toBe(0); // Eintritt liegt in der Zukunft
    expect(expectedPriorMonths("2026-05-01", 2026, 3)).toBe(0); // nie negativ
  });

  it("erhöht die Vorjahres-Bemessungsgrundlagen um dem Vorjahr zugeordnete Einmalzahlungen (Märzklausel)", () => {
    const base = { ...EMPTY_YTD, kvGross: 1000, rvGross: 1000 };
    const assigned = { sv: { oneTimePayment: { assignedToPreviousYear: true, kv: 300, rv: 400 } } } as unknown as PayrollResult;
    const notAssigned = { sv: { oneTimePayment: { assignedToPreviousYear: false, kv: 50, rv: 50 } } } as unknown as PayrollResult;
    const out = addPreviousYearAssignments(base, [assigned, notAssigned]);
    expect(out.kvGross).toBe(1300);
    expect(out.rvGross).toBe(1400);
    expect(base.kvGross).toBe(1000); // Eingabe bleibt unverändert
  });
});
