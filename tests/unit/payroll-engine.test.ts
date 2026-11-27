import { describe, expect, it } from "vitest";
import { calculatePayroll, hasBlockingIssues } from "@/lib/payroll/engine/calculate";
import { buildAutomaticItems, type CatalogEntry } from "@/lib/payroll/engine/automatic-items";
import { EMPTY_YTD, timeInputSchema, type PayItem, type PayrollInput } from "@/lib/payroll/engine/types";
import { PARAMS_2026 } from "@/lib/payroll/params/y2026";
import { PARAMS_2025 } from "@/lib/payroll/params/y2025";
import { DEFAULT_WAGE_TYPES } from "@/lib/payroll/wage-types";
import { calculateLohnsteuer } from "@/lib/payroll/pap";

const catalog = new Map<string, CatalogEntry>(DEFAULT_WAGE_TYPES.map((w) => [w.code, w]));
const wt = (code: string, fields: Partial<PayItem>): PayItem => {
  const w = catalog.get(code)!;
  return {
    code: w.code, name: w.name, category: w.category, unit: w.unit, taxTreatment: w.taxTreatment, svTreatment: w.svTreatment,
    flatTaxRate: w.flatTaxRate ?? null, sfnKind: w.sfnKind ?? null, quantity: null, rate: null, percent: null, amount: null,
    isAutomatic: false, ...fields,
  };
};

function regularInput(overrides: Partial<PayrollInput> = {}): PayrollInput {
  return {
    year: 2026,
    month: 5,
    params: PARAMS_2026,
    employee: { birthDate: "1990-06-15", entryDate: "2020-01-01", exitDate: null },
    employment: { employmentType: "VOLLZEIT", payType: "SALARY", monthlySalary: 3000, weeklyHours: 40 },
    tax: { taxClass: 1, factor: null, childAllowances: 0, denomination: "--", federalState: "HE", monthlyAllowance: 0, monthlyAddition: 0, minijobFlatTax: false, hasTaxId: true },
    sv: { kvKey: "1", rvKey: "1", avKey: "1", pvKey: "1", personGroup: "101", kvAdditionalRate: 2.9, numberOfChildren: 0, childrenUnder25: 0, midijob: false, u1Rate: 2.8, u2Rate: 0.65 },
    company: { u1Participation: true },
    items: [wt("200", { amount: 3000, isAutomatic: true })],
    ytd: EMPTY_YTD,
    ...overrides,
  };
}

describe("Referenzabrechnung März 2026 (Minijob, Lexware/DATEV-Beleg)", () => {
  // Beleg: 36,00 Std × 15,04 € = 541,44 €, PGRS 109, BGRS 6100, Eintritt 01.03.2026,
  // Pauschsteuer 2 %, RV-Beitrag AN 19,49 €, Netto 521,95 €, SV-AG-Anteil 151,61 €,
  // zus. AG-Kosten 12,82 €, Gesamtkosten 705,87 €.
  const input: PayrollInput = {
    year: 2026,
    month: 3,
    params: PARAMS_2026,
    employee: { birthDate: "1995-12-31", entryDate: "2026-03-01", exitDate: null },
    employment: { employmentType: "MINIJOB", payType: "HOURLY", hourlyWage: 15.04, weeklyHours: null },
    tax: { taxClass: 1, factor: null, childAllowances: 0, denomination: "--", federalState: "HE", monthlyAllowance: 0, monthlyAddition: 0, minijobFlatTax: true, hasTaxId: true },
    sv: { kvKey: "6", rvKey: "1", avKey: "0", pvKey: "0", personGroup: "109", kvAdditionalRate: 0, numberOfChildren: 0, childrenUnder25: 0, midijob: false, u1Rate: 0, u2Rate: 0 },
    company: { u1Participation: false },
    items: buildAutomaticItems({
      employment: { employmentType: "MINIJOB", payType: "HOURLY", hourlyWage: 15.04 },
      time: timeInputSchema.parse({ regularHours: 36 }),
      isMinijob: true,
      employedDays: 31,
      calendarDays: 31,
      catalog,
    }).items,
    ytd: EMPTY_YTD,
  };
  const r = calculatePayroll(input);

  it("erzeugt die Lohnart 102 Stundenlohn Minijob 36 × 15,04", () => {
    expect(r.lines).toHaveLength(1);
    expect(r.lines[0]).toMatchObject({ code: "102", quantity: 36, rate: 15.04, amount: 541.44 });
  });
  it("Gesamtbrutto 541,44 € und 30 SV-Tage", () => {
    expect(r.totals.grossTotal).toBe(541.44);
    expect(r.period.svDays).toBe(30);
    expect(r.regime).toBe("MINIJOB");
    expect(r.sv.contributionGroupKey).toBe("6100");
  });
  it("RV-Aufstockung Arbeitnehmer 19,49 €", () => {
    expect(r.sv.rv.employee).toBe(19.49);
    expect(r.sv.rv.gross).toBe(541.44);
    expect(r.sv.kv.gross).toBe(541.44);
    expect(r.sv.employeeTotal).toBe(19.49);
  });
  it("SV-AG-Anteil 151,61 € (KV 13 % 70,39 + RV 15 % 81,22)", () => {
    expect(r.sv.kv.employer).toBe(70.39);
    expect(r.sv.rv.employer).toBe(81.22);
    expect(r.employer.svEmployer).toBe(151.61);
  });
  it("keine Lohnsteuer beim Arbeitnehmer, Netto = Auszahlung = 521,95 €", () => {
    expect(r.tax.total).toBe(0);
    expect(r.net.netEarnings).toBe(521.95);
    expect(r.net.payout).toBe(521.95);
  });
  it("zusätzliche AG-Kosten 12,82 € und Gesamtkosten 705,87 €", () => {
    expect(r.employer.flatTaxMinijob).toBe(10.82);
    expect(r.employer.u2).toBe(1.19);
    expect(r.employer.insolvency).toBe(0.81);
    expect(r.employer.u1).toBe(0);
    expect(r.employer.additionalCosts).toBe(12.82);
    expect(r.employer.totalCost).toBe(705.87);
  });
  it("ist abschließbar (keine blockierenden Hinweise)", () => {
    expect(hasBlockingIssues(r)).toBe(false);
  });
});

describe("Reguläre Beschäftigung", () => {
  it("3.000 € Gehalt, StKl I, kinderlos ab 23", () => {
    const r = calculatePayroll(regularInput());
    expect(r.totals.grossTotal).toBe(3000);
    expect(r.sv.kv.employee).toBe(262.5); // 8,75 %
    expect(r.sv.kv.employer).toBe(262.5);
    expect(r.sv.rv.employee).toBe(279);
    expect(r.sv.av.employee).toBe(39);
    expect(r.sv.pv.employee).toBe(72); // 1,8 % + 0,6 % Kinderlosenzuschlag
    expect(r.sv.pv.employer).toBe(54);
    expect(r.sv.pvChildless).toBe(true);
    const lst = calculateLohnsteuer({ year: 2026, lzz: 2, re4: 3000, taxClass: 1, childAllowances: 0, church: false, kvAdditionalRate: 2.9, pkv: 0, pvSaxony: false, pvChildless: true, pvReductionChildren: 0, krv: 0, alv: 0 });
    expect(r.tax.incomeTax).toBe(lst.lst);
    expect(r.net.netEarnings).toBeCloseTo(3000 - 652.5 - lst.lst - lst.soli, 2);
    expect(r.employer.u1).toBe(84); // 2,8 %
    expect(r.employer.u2).toBe(19.5); // 0,65 %
    expect(r.employer.insolvency).toBe(4.5); // 0,15 %
    expect(hasBlockingIssues(r)).toBe(false);
  });

  it("begrenzt auf die Beitragsbemessungsgrenzen 2026", () => {
    const r = calculatePayroll(regularInput({ items: [wt("200", { amount: 9000 })] }));
    expect(r.sv.kv.gross).toBe(5812.5);
    expect(r.sv.kv.employee).toBe(508.59);
    expect(r.sv.rv.gross).toBe(8450);
    expect(r.sv.rv.employee).toBe(785.85);
    expect(r.sv.av.employee).toBe(109.85);
  });

  it("PV: Sachsen und Beitragsabschläge für Kinder", () => {
    const sachsen = calculatePayroll(regularInput({ tax: { ...regularInput().tax, federalState: "SN" } }));
    expect(sachsen.sv.pv.employee).toBe(87); // 2,3 % + 0,6 %
    expect(sachsen.sv.pv.employer).toBe(39); // 1,3 %
    const kinder = calculatePayroll(regularInput({ sv: { ...regularInput().sv, numberOfChildren: 3, childrenUnder25: 3 } }));
    expect(kinder.sv.pvChildless).toBe(false);
    expect(kinder.sv.pvReductionChildren).toBe(2);
    expect(kinder.sv.pv.employee).toBe(39); // 1,8 − 2 × 0,25 = 1,3 %
  });

  it("Kinderlosenzuschlag erst ab dem Monat nach Vollendung des 23. Lebensjahres", () => {
    // geboren 15.05.2003 → 23 vollendet am 14.05.2026 → Zuschlag ab Juni 2026
    const base = regularInput({ employee: { birthDate: "2003-05-15", entryDate: "2024-01-01" } });
    expect(calculatePayroll({ ...base, month: 5 }).sv.pvChildless).toBe(false);
    expect(calculatePayroll({ ...base, month: 6 }).sv.pvChildless).toBe(true);
  });

  it("Kirchensteuer 9 % auf Bemessungsgrundlage mit Kinderfreibetrag (Abgleich BMF)", () => {
    const r = calculatePayroll(regularInput({
      items: [wt("200", { amount: 4200 })],
      tax: { ...regularInput().tax, childAllowances: 1, denomination: "rk" },
      sv: { ...regularInput().sv, numberOfChildren: 1, childrenUnder25: 1 },
    }));
    const lst = calculateLohnsteuer({ year: 2026, lzz: 2, re4: 4200, taxClass: 1, childAllowances: 1, church: true, kvAdditionalRate: 2.9, pkv: 0, pvSaxony: false, pvChildless: false, pvReductionChildren: 0, krv: 0, alv: 0 });
    expect(r.tax.churchTax).toBe(Math.floor(lst.bk * 9) / 100);
    expect(r.tax.churchRate).toBe(9);
  });

  it("Teilmonat: Eintritt 16.03. – anteiliges Gehalt, SV-Tage, Tageslohnsteuer", () => {
    const r = calculatePayroll(regularInput({
      month: 3,
      employee: { birthDate: "1990-06-15", entryDate: "2026-03-16" },
      items: buildAutomaticItems({
        employment: { employmentType: "VOLLZEIT", payType: "SALARY", monthlySalary: 3100, weeklyHours: 40 },
        time: timeInputSchema.parse({}),
        isMinijob: false,
        employedDays: 16,
        calendarDays: 31,
        catalog,
      }).items,
    }));
    expect(r.period.partial).toBe(true);
    expect(r.period.employedDays).toBe(16);
    expect(r.period.svDays).toBe(16);
    expect(r.totals.grossTotal).toBe(1600);
    expect(r.sv.kv.employee).toBe(140); // 8,75 %
    const daily = calculateLohnsteuer({ year: 2026, lzz: 4, re4: 100, taxClass: 1, childAllowances: 0, church: false, kvAdditionalRate: 2.9, pkv: 0, pvSaxony: false, pvChildless: true, pvReductionChildren: 0, krv: 0, alv: 0 });
    expect(r.tax.incomeTax).toBeCloseTo(daily.lst * 16, 2);
  });

  it("Teilmonat: anteilige BBG", () => {
    const r = calculatePayroll(regularInput({
      month: 4,
      employee: { birthDate: "1990-06-15", entryDate: "2026-04-16" },
      items: [wt("200", { amount: 6000 })],
    }));
    expect(r.period.svDays).toBe(15);
    expect(r.sv.kv.gross).toBe(2906.25); // 5.812,50 × 15/30
    expect(r.sv.rv.gross).toBe(4225);
  });

  it("Einmalzahlung: anteilige Jahres-BBG mit Vorwerten", () => {
    const ytd = { ...EMPTY_YTD, months: 10, svDays: 300, kvGross: 55000, rvGross: 55000, taxLaufend: 55000 };
    const r = calculatePayroll(regularInput({
      month: 11,
      items: [wt("200", { amount: 5500 }), wt("400", { amount: 4000 })],
      ytd,
    }));
    // KV-Raum: 5.812,50 × 330/30 = 63.937,50 − 55.000 − 5.500 = 3.437,50
    expect(r.sv.oneTimePayment?.kv).toBe(3437.5);
    expect(r.sv.kv.gross).toBe(8937.5);
    // RV-Raum: 8.450 × 11 = 92.950 − 60.500 = 32.450 → voll
    expect(r.sv.oneTimePayment?.rv).toBe(4000);
    expect(r.tax.incomeTaxOther).toBeGreaterThan(0);
    expect(r.tax.jre4).toBe(55000 + 5500 + 5500);
  });

  it("Märzklausel ohne Vorjahreswerte wird blockiert", () => {
    const r = calculatePayroll(regularInput({ month: 2, items: [wt("200", { amount: 5500 }), wt("420", { amount: 20000 })], ytd: { ...EMPTY_YTD, months: 1, svDays: 30, kvGross: 5500, rvGross: 5500, taxLaufend: 5500 } }));
    expect(r.issues.some((i) => i.code === "MAERZKLAUSEL" && i.level === "BLOCKING")).toBe(true);
  });
});

describe("Zuschläge und Sonderfälle", () => {
  it("SFN: Sonntagszuschlag steuer- und SV-frei bis Höchstgrenzen", () => {
    const r = calculatePayroll(regularInput({ items: [wt("200", { amount: 3000 }), wt("300", { quantity: 10, rate: 20, percent: 50 })] }));
    const sfn = r.lines.find((l) => l.code === "300")!;
    expect(sfn.amount).toBe(100);
    expect(sfn.taxFree).toBe(100);
    expect(sfn.svFree).toBe(100);
    expect(r.totals.taxLaufend).toBe(3000);
    expect(r.totals.grossTotal).toBe(3100);
  });

  it("SFN: Grundlohn über 25 €/Std. → teilweise SV-pflichtig", () => {
    const r = calculatePayroll(regularInput({ items: [wt("200", { amount: 5000 }), wt("300", { quantity: 10, rate: 30, percent: 50 })] }));
    const sfn = r.lines.find((l) => l.code === "300")!;
    expect(sfn.amount).toBe(150);
    expect(sfn.taxFree).toBe(150);
    expect(sfn.svFree).toBe(125);
    expect(sfn.svLaufend).toBe(25);
    expect(r.totals.svLaufend).toBe(5025);
  });

  it("SFN: Prozentsatz über Höchstsatz → Mehrbetrag steuerpflichtig", () => {
    const r = calculatePayroll(regularInput({ items: [wt("200", { amount: 3000 }), wt("320", { quantity: 20, rate: 20, percent: 30 })] }));
    const sfn = r.lines.find((l) => l.code === "320")!;
    expect(sfn.amount).toBe(120);
    expect(sfn.taxFree).toBe(100);
    expect(sfn.taxLaufend).toBe(20);
  });

  it("Sachbezug 50-€-Freigrenze: 50 € frei, 51 € voll pflichtig", () => {
    const frei = calculatePayroll(regularInput({ items: [wt("200", { amount: 3000 }), wt("600", { amount: 50 })] }));
    expect(frei.totals.taxFree).toBe(50);
    expect(frei.totals.taxLaufend).toBe(3000);
    expect(frei.totals.nonCashBenefits).toBe(50);
    const pflichtig = calculatePayroll(regularInput({ items: [wt("200", { amount: 3000 }), wt("600", { amount: 51 })] }));
    expect(pflichtig.totals.taxFree).toBe(0);
    expect(pflichtig.totals.taxLaufend).toBe(3051);
    expect(pflichtig.totals.svLaufend).toBe(3051);
    // Sachbezug wird nicht ausgezahlt
    expect(pflichtig.net.payout).toBe(Number((pflichtig.net.netEarnings - 51).toFixed(2)));
  });

  it("Fahrtkostenzuschuss pauschal 15 % (AG trägt LSt, Soli, pauschale KiSt)", () => {
    const r = calculatePayroll(regularInput({ items: [wt("200", { amount: 3000 }), wt("500", { amount: 100 })] }));
    expect(r.employer.flatTaxOther).toBe(15);
    expect(r.employer.flatSoli).toBe(0.82);
    expect(r.employer.flatChurchTax).toBe(1.05); // HE 7 %
    expect(r.totals.svLaufend).toBe(3000);
    expect(r.totals.grossTotal).toBe(3100);
  });

  it("Nettobezüge und -abzüge wirken nur auf die Auszahlung", () => {
    const r = calculatePayroll(regularInput({ items: [wt("200", { amount: 3000 }), wt("800", { amount: 25 }), wt("900", { amount: 200 })] }));
    expect(r.totals.grossTotal).toBe(3000);
    expect(r.net.payout).toBe(Number((r.net.netEarnings + 25 - 200).toFixed(2)));
  });

  it("Midijob: Formel § 20 Abs. 2a SGB IV, Entlastung des Arbeitnehmers", () => {
    const input = regularInput({
      employment: { employmentType: "MIDIJOB", payType: "SALARY", monthlySalary: 1200, weeklyHours: 20 },
      sv: { ...regularInput().sv, midijob: true },
      items: [wt("200", { amount: 1200 })],
    });
    const r = calculatePayroll(input);
    expect(r.regime).toBe("MIDIJOB");
    const F = 0.6619, G = 603, O = 2000, AE = 1200;
    const be = F * G + (O / (O - G) - (G / (O - G)) * F) * (AE - G);
    const beAn = (O / (O - G)) * (AE - G);
    expect(r.sv.midijob?.be).toBeCloseTo(be, 2);
    expect(r.sv.midijob?.beEmployee).toBeCloseTo(beAn, 2);
    expect(r.sv.rv.employee).toBeCloseTo(Math.round(beAn * 9.3) / 100, 2);
    expect(r.sv.rv.employer).toBeCloseTo(Math.round(be * 18.6) / 100 - Math.round(beAn * 9.3) / 100, 2);
    const regular = calculatePayroll({ ...input, sv: { ...input.sv, midijob: false }, employment: { ...input.employment, employmentType: "TEILZEIT" } });
    expect(r.sv.employeeTotal).toBeLessThan(regular.sv.employeeTotal);
    expect(r.issues.some((i) => i.code === "MIDIJOB_UNVALIDATED")).toBe(true);
  });

  it("Midijob: Stetigkeit an der Obergrenze 2.000 €", () => {
    const r = calculatePayroll(regularInput({
      employment: { employmentType: "MIDIJOB", payType: "SALARY", monthlySalary: 2000 },
      sv: { ...regularInput().sv, midijob: true },
      items: [wt("200", { amount: 2000 })],
    }));
    expect(r.sv.midijob?.be).toBe(2000);
    expect(r.sv.midijob?.beEmployee).toBe(2000);
  });
});

describe("Blockierende Fälle", () => {
  it("nicht beschäftigt im Abrechnungsmonat", () => {
    const r = calculatePayroll(regularInput({ employee: { birthDate: "1990-01-01", entryDate: "2026-07-01" } }));
    expect(hasBlockingIssues(r)).toBe(true);
  });
  it("privat Krankenversicherte sind gekennzeichnet", () => {
    const r = calculatePayroll(regularInput({ sv: { ...regularInput().sv, kvKey: "0", pvKey: "0" } }));
    expect(r.issues.find((i) => i.code === "PKV")?.level).toBe("BLOCKING");
  });
  it("Minijob mit individueller Besteuerung ist gekennzeichnet", () => {
    const r = calculatePayroll(regularInput({
      employment: { employmentType: "MINIJOB", payType: "HOURLY", hourlyWage: 14 },
      sv: { ...regularInput().sv, kvKey: "6", rvKey: "1", avKey: "0", pvKey: "0", personGroup: "109" },
      tax: { ...regularInput().tax, minijobFlatTax: false },
      items: [wt("102", { quantity: 30, rate: 14 })],
    }));
    expect(r.issues.find((i) => i.code === "MINIJOB_INDIVIDUAL_TAX")?.level).toBe("BLOCKING");
  });
  it("Mindestlohn-Warnung", () => {
    const r = calculatePayroll(regularInput({ employment: { employmentType: "TEILZEIT", payType: "HOURLY", hourlyWage: 12 }, items: [wt("100", { quantity: 80, rate: 12 })] }));
    expect(r.issues.find((i) => i.code === "MIN_WAGE")?.level).toBe("WARNING");
  });
});

describe("Automatische Positionen", () => {
  it("Stundenlohn mit Überstunden, Urlaub, Krankheit und SFN", () => {
    const res = buildAutomaticItems({
      employment: { employmentType: "TEILZEIT", payType: "HOURLY", hourlyWage: 16, weeklyHours: 30 },
      time: timeInputSchema.parse({ regularHours: 100, overtimeHours: 5, overtimePercent: 25, vacationDays: 2, sickDays: 1, sundayHours: 8, nightHours: 12 }),
      isMinijob: false,
      employedDays: 30,
      calendarDays: 30,
      catalog,
    });
    const codes = res.items.map((i) => i.code);
    expect(codes).toEqual(["100", "120", "130", "110", "330", "300", "320"]);
    expect(res.items.find((i) => i.code === "120")?.quantity).toBe(12); // 2 Tage × 6 Std
    expect(res.items.find((i) => i.code === "300")?.percent).toBe(50);
  });
  it("Gehalt: Stundensatz für Überstunden = Gehalt × 3 / (13 × Wochenstunden)", () => {
    const res = buildAutomaticItems({
      employment: { employmentType: "VOLLZEIT", payType: "SALARY", monthlySalary: 3900, weeklyHours: 40 },
      time: timeInputSchema.parse({ overtimeHours: 10 }),
      isMinijob: false,
      employedDays: 31,
      calendarDays: 31,
      catalog,
    });
    expect(res.items.find((i) => i.code === "110")?.rate).toBe(22.5);
  });
});

describe("Privat Kranken-/Pflegeversicherte", () => {
  const pkvInput = (premiums: { kv: number; pv: number; basis?: number }, salary = 6500) =>
    regularInput({
      items: [wt("200", { amount: salary })],
      sv: { ...regularInput().sv, kvKey: "0", pvKey: "0", privateKvPremium: premiums.kv, privatePvPremium: premiums.pv, privateBasisPremium: premiums.basis ?? null },
    });

  it("AG-Zuschuss: halber Beitrag bzw. Höchstbetrag, steuer- und SV-frei; Lohnsteuer mit PKPV/PKPVAGZ", () => {
    const r = calculatePayroll(pkvInput({ kv: 700, pv: 150, basis: 800 }));
    expect(r.issues.some((i) => i.level === "BLOCKING")).toBe(false);
    expect(r.sv.privateInsurance).toMatchObject({ kvSubsidy: 350, pvSubsidy: 75, basisPremium: 800 });
    expect(r.lines.find((l) => l.code === "450")?.taxFree).toBe(350);
    expect(r.lines.find((l) => l.code === "451")?.svFree).toBe(75);
    expect(r.totals.grossTotal).toBe(6925);
    expect(r.totals.taxLaufend).toBe(6500);
    expect(r.sv.kv.employee).toBe(0);
    expect(r.sv.pv.employee).toBe(0);
    expect(r.sv.rv.employee).toBe(604.5);
    expect(r.sv.av.employee).toBe(84.5);
    const lst = calculateLohnsteuer({ year: 2026, lzz: 2, re4: 6500, taxClass: 1, childAllowances: 0, church: false, kvAdditionalRate: 2.9, pkv: 1, pkpv: 800, pkpvagz: 425, pvSaxony: false, pvChildless: false, pvReductionChildren: 0, krv: 0, alv: 0 });
    expect(r.tax.incomeTax).toBe(lst.lst);
    expect(r.net.payout).toBeCloseTo(6925 - lst.lst - lst.soli - 689, 2);
  });

  it("Zuschuss begrenzt auf den AG-Anteil bei Versicherungspflicht (BBG)", () => {
    const r = calculatePayroll(pkvInput({ kv: 1200, pv: 300, basis: 1300 }));
    expect(r.sv.privateInsurance?.kvSubsidy).toBe(508.59); // 5.812,50 × 8,75 %
    expect(r.sv.privateInsurance?.pvSubsidy).toBe(104.63); // 5.812,50 × 1,8 %
  });

  it("fehlender Basisbeitrag → Warnung, fehlende Beiträge → blockiert", () => {
    expect(calculatePayroll(pkvInput({ kv: 700, pv: 150 })).issues.find((i) => i.code === "PKV_BASIS")?.level).toBe("WARNING");
    const none = calculatePayroll(regularInput({ sv: { ...regularInput().sv, kvKey: "0", pvKey: "0" } }));
    expect(none.issues.find((i) => i.code === "PKV")?.level).toBe("BLOCKING");
  });
});

describe("Kurzfristige Beschäftigung (PGR 110)", () => {
  const stInput = (overrides: Partial<PayrollInput> = {}) =>
    regularInput({
      month: 7,
      employee: { birthDate: "2001-05-01", entryDate: "2026-07-01", exitDate: "2026-08-31" },
      employment: { employmentType: "KURZFRISTIG", payType: "HOURLY", hourlyWage: 15 },
      sv: { ...regularInput().sv, kvKey: "0", rvKey: "0", avKey: "0", pvKey: "0", personGroup: "110", kvAdditionalRate: 0 },
      items: [wt("100", { quantity: 80, rate: 15 })],
      ...overrides,
    });

  it("versicherungsfrei, Umlagen an die Minijob-Zentrale, Lohnsteuer nach ELStAM", () => {
    const r = calculatePayroll(stInput());
    expect(r.regime).toBe("SHORT_TERM");
    expect(r.sv.employeeTotal).toBe(0);
    expect(r.sv.employerTotal).toBe(0);
    expect(r.employer.u1).toBe(9.6);
    expect(r.employer.u2).toBe(2.64);
    expect(r.employer.insolvency).toBe(1.8);
    const lst = calculateLohnsteuer({ year: 2026, lzz: 2, re4: 1200, taxClass: 1, childAllowances: 0, church: false, kvAdditionalRate: 2.9, pkv: 0, pvSaxony: false, pvChildless: false, pvReductionChildren: 0, krv: 1, alv: 1 });
    expect(r.tax.incomeTax).toBe(lst.lst);
    expect(r.issues.some((i) => i.level === "BLOCKING")).toBe(false);
  });

  it("Pauschsteuer 25 % trägt der Arbeitgeber; Stundenlohn über 19 € blockiert", () => {
    const flat = calculatePayroll(stInput({ tax: { ...regularInput().tax, shortTermFlatTax: true } }));
    expect(flat.taxMethod).toBe("SHORT_TERM_FLAT");
    expect(flat.employer.flatTaxShortTerm).toBe(300);
    expect(flat.employer.flatSoli).toBe(16.5);
    expect(flat.employer.flatChurchTax).toBe(21);
    expect(flat.net.payout).toBe(1200);
    expect(flat.issues.find((i) => i.code === "SHORT_TERM_FLAT_CONDITIONS")?.level).toBe("WARNING");
    const tooHigh = calculatePayroll(stInput({ employment: { employmentType: "KURZFRISTIG", payType: "HOURLY", hourlyWage: 20 }, items: [wt("100", { quantity: 50, rate: 20 })], tax: { ...regularInput().tax, shortTermFlatTax: true } }));
    expect(tooHigh.issues.find((i) => i.code === "SHORT_TERM_FLAT_HOURLY")?.level).toBe("BLOCKING");
  });

  it("Befristung prüfen, U1 entfällt bei höchstens 4 Wochen", () => {
    const noEnd = calculatePayroll(stInput({ employee: { birthDate: "2001-05-01", entryDate: "2026-07-01", exitDate: null } }));
    expect(noEnd.issues.find((i) => i.code === "SHORT_TERM_NO_END")?.level).toBe("WARNING");
    const long = calculatePayroll(stInput({ employee: { birthDate: "2001-05-01", entryDate: "2026-07-01", exitDate: "2026-11-15" } }));
    expect(long.issues.find((i) => i.code === "SHORT_TERM_DURATION")?.level).toBe("WARNING");
    const short = calculatePayroll(stInput({ employee: { birthDate: "2001-05-01", entryDate: "2026-07-01", exitDate: "2026-07-20" } }));
    expect(short.employer.u1).toBe(0);
  });
});

describe("Märzklausel", () => {
  const ytdFeb = { ...EMPTY_YTD, months: 1, svDays: 30, kvGross: 5812.5, rvGross: 6000, taxLaufend: 6000 };
  const marchInput = (previousYear: PayrollInput["previousYear"]) =>
    regularInput({
      month: 2,
      employee: { birthDate: "1990-06-15", entryDate: "2025-01-01" },
      items: [wt("200", { amount: 6000 }), wt("420", { amount: 5000 })],
      ytd: ytdFeb,
      previousYear,
    });

  it("ordnet die Einmalzahlung dem Vorjahr zu und rechnet mit Vorjahressätzen", () => {
    const prevYtd = { ...EMPTY_YTD, months: 12, svDays: 360, kvGross: 60000, rvGross: 60000, taxLaufend: 60000 };
    const r = calculatePayroll(marchInput({ params: PARAMS_2025, ytd: prevYtd, kvAdditionalRate: 2.5 }));
    expect(r.issues.some((i) => i.code === "MAERZKLAUSEL")).toBe(false);
    expect(r.issues.some((i) => i.code === "MAERZKLAUSEL_APPLIED")).toBe(true);
    expect(r.sv.oneTimePayment).toMatchObject({ amount: 5000, kv: 5000, rv: 5000, assignedToPreviousYear: true });
    // laufend 2026: KV 5.812,50 × 8,75 % = 508,59; Einmalzahlung 2025: 5.000 × 8,55 % = 427,50
    expect(r.sv.kv.employee).toBe(936.09);
    expect(r.sv.kv.gross).toBe(5812.5); // Vorjahresanteil zählt nicht zum SV-Brutto 2026
    expect(r.sv.rv.employee).toBe(558 + 465);
    expect(r.sv.pv.employee).toBe(139.5 + 120); // 2,4 % (kinderlos) auf 5.812,50 bzw. 5.000
    expect(r.ytdAfter.kvGross).toBe(5812.5 * 2);
  });

  it("Vorjahresraum begrenzt die beitragspflichtige Einmalzahlung", () => {
    const prevYtd = { ...EMPTY_YTD, months: 12, svDays: 360, kvGross: 64000, rvGross: 94000, taxLaufend: 94000 };
    const r = calculatePayroll(marchInput({ params: PARAMS_2025, ytd: prevYtd, kvAdditionalRate: 2.5 }));
    expect(r.sv.oneTimePayment?.kv).toBe(2150); // 66.150 − 64.000
    expect(r.sv.oneTimePayment?.rv).toBe(2600); // 96.600 − 94.000
  });

  it("ohne vollständige Vorjahreswerte blockiert", () => {
    const r = calculatePayroll(marchInput({ params: PARAMS_2025, ytd: { ...EMPTY_YTD, months: 4, complete: false }, kvAdditionalRate: 2.5 }));
    expect(r.issues.find((i) => i.code === "MAERZKLAUSEL")?.level).toBe("BLOCKING");
  });
});
