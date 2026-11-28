import { describe, expect, it } from "vitest";
import { branchDays, payslipCumulative } from "@/lib/payroll/cumulative";
import { calculatePayroll } from "@/lib/payroll/engine/calculate";
import { EMPTY_YTD } from "@/lib/payroll/engine/types";
import { PARAMS_2026 } from "@/lib/payroll/params/y2026";

const base = {
  year: 2026, params: PARAMS_2026,
  employee: { birthDate: "1995-12-31", entryDate: "2026-01-01" },
  tax: { taxClass: 1, factor: null, childAllowances: 0, denomination: "--", federalState: "HE", monthlyAllowance: 0, monthlyAddition: 0, minijobFlatTax: true, hasTaxId: true },
  company: { u1Participation: false },
  ytd: EMPTY_YTD,
} as const;

const minijob = (month: number) =>
  calculatePayroll({
    ...base, month,
    employment: { employmentType: "MINIJOB", payType: "HOURLY", hourlyWage: 15.04 },
    sv: { kvKey: "6", rvKey: "1", avKey: "0", pvKey: "0", personGroup: "109", kvAdditionalRate: 0, numberOfChildren: 0, childrenUnder25: 0, midijob: false, u1Rate: 0, u2Rate: 0 },
    items: [{ code: "102", name: "Stundenlohn Minijob", category: "GRUNDLOHN", unit: "STD", quantity: 36, rate: 15.04, taxTreatment: "LAUFEND", svTreatment: "LAUFEND", isAutomatic: true }],
  });

describe("Kumulierte Werte für die Lohnabrechnung", () => {
  it("zählt SV-Tage nur für Zweige mit beitragspflichtigem Entgelt", () => {
    const r = minijob(3);
    // Minijob: KV pauschal (Entgelt vorhanden), RV pflichtig, AV/PV frei; Lohnsteuer pauschal → keine Steuertage
    expect(branchDays(r)).toEqual({ kv: 30, rv: 30, av: 0, pv: 0, tax: 0 });
  });

  it("summiert Vormonate und Abrechnungsmonat", () => {
    const jan = minijob(1);
    const feb = minijob(2);
    const mar = minijob(3);
    const c = payslipCumulative([jan, feb], mar);
    expect(c.month.rv).toBe(30);
    expect(c.year.rv).toBe(90);
    expect(c.year.av).toBe(0);
    expect(c.employee.rv).toBeCloseTo(jan.sv.rv.employee + feb.sv.rv.employee + mar.sv.rv.employee, 2);
    expect(c.employee.rv).toBeCloseTo(3 * 19.49, 2);
  });
});
