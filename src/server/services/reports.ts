import "server-only";
import { prisma } from "@/lib/db";
import type { PayrollResult } from "@/lib/payroll/engine/types";
import type { MasterDataSnapshot } from "./payroll";

const r2 = (n: number) => Math.round(n * 100) / 100;

export interface MonthSummary {
  month: number;
  count: number;
  gross: number;
  incomeTax: number;
  solidarity: number;
  churchTax: number;
  flatTax: number;
  svEmployee: number;
  svEmployer: number;
  levies: number;
  net: number;
  payout: number;
  employerCost: number;
}

/** Monatssummen aus abgeschlossenen (gültigen) Abrechnungen eines Jahres. */
export async function yearSummary(year: number) {
  const rows = await prisma.payslip.findMany({ where: { year, status: "FINALIZED" }, select: { month: true, result: true, masterDataSnapshot: true, employeeId: true } });
  const months: MonthSummary[] = Array.from({ length: 12 }, (_, i) => ({ month: i + 1, count: 0, gross: 0, incomeTax: 0, solidarity: 0, churchTax: 0, flatTax: 0, svEmployee: 0, svEmployer: 0, levies: 0, net: 0, payout: 0, employerCost: 0 }));
  for (const row of rows) {
    const r = row.result as unknown as PayrollResult;
    const m = months[row.month - 1]!;
    m.count++;
    m.gross += r.totals.grossTotal;
    m.incomeTax += r.tax.incomeTax + r.tax.incomeTaxOther;
    m.solidarity += r.tax.solidarity + r.tax.solidarityOther;
    m.churchTax += r.tax.churchTax + r.tax.churchTaxOther;
    m.flatTax += r.employer.flatTaxMinijob + (r.employer.flatTaxShortTerm ?? 0) + r.employer.flatTaxOther + r.employer.flatSoli + r.employer.flatChurchTax;
    m.svEmployee += r.sv.employeeTotal;
    m.svEmployer += r.sv.employerTotal;
    m.levies += r.employer.u1 + r.employer.u2 + r.employer.insolvency;
    m.net += r.net.netEarnings;
    m.payout += r.net.payout;
    m.employerCost += r.employer.totalCost;
  }
  for (const m of months) for (const k of Object.keys(m) as (keyof MonthSummary)[]) if (k !== "month" && k !== "count") m[k] = r2(m[k]);
  const total = months.reduce<MonthSummary>(
    (a, m) => {
      for (const k of Object.keys(m) as (keyof MonthSummary)[]) if (k !== "month") a[k] = r2(a[k] + m[k]);
      return a;
    },
    { month: 0, count: 0, gross: 0, incomeTax: 0, solidarity: 0, churchTax: 0, flatTax: 0, svEmployee: 0, svEmployer: 0, levies: 0, net: 0, payout: 0, employerCost: 0 },
  );
  return { months, total };
}

/**
 * Hilfsübersicht je Krankenkasse für einen Monat (Grundlage für Beitragsnachweise).
 * Minijobs werden der Minijob-Zentrale zugeordnet. KEINE elektronische Übermittlung.
 */
export async function contributionsByInsurer(year: number, month: number) {
  const rows = await prisma.payslip.findMany({ where: { year, month, status: "FINALIZED" }, select: { result: true, masterDataSnapshot: true } });
  const map = new Map<string, { insurer: string; kv: number; rv: number; av: number; pv: number; u1: number; u2: number; insolvency: number; flatTax: number; total: number; count: number }>();
  for (const row of rows) {
    const r = row.result as unknown as PayrollResult;
    const snap = row.masterDataSnapshot as unknown as MasterDataSnapshot;
    const key = r.regime === "MINIJOB" || r.regime === "SHORT_TERM" ? "Minijob-Zentrale (Knappschaft-Bahn-See)" : snap.sv.healthInsurerName ?? "Ohne Krankenkasse";
    const e = map.get(key) ?? { insurer: key, kv: 0, rv: 0, av: 0, pv: 0, u1: 0, u2: 0, insolvency: 0, flatTax: 0, total: 0, count: 0 };
    e.count++;
    e.kv += r.sv.kv.employee + r.sv.kv.employer;
    e.rv += r.sv.rv.employee + r.sv.rv.employer;
    e.av += r.sv.av.employee + r.sv.av.employer;
    e.pv += r.sv.pv.employee + r.sv.pv.employer;
    e.u1 += r.employer.u1;
    e.u2 += r.employer.u2;
    e.insolvency += r.employer.insolvency;
    e.flatTax += r.employer.flatTaxMinijob + (r.employer.flatTaxShortTerm ?? 0);
    map.set(key, e);
  }
  return [...map.values()].map((e) => {
    const total = e.kv + e.rv + e.av + e.pv + e.u1 + e.u2 + e.insolvency + e.flatTax;
    return { ...e, kv: r2(e.kv), rv: r2(e.rv), av: r2(e.av), pv: r2(e.pv), u1: r2(e.u1), u2: r2(e.u2), insolvency: r2(e.insolvency), flatTax: r2(e.flatTax), total: r2(total) };
  });
}

export async function yearTotalsByEmployee(year: number) {
  return prisma.employeeYearTotal.findMany({
    where: { year },
    include: { employee: { select: { id: true, personnelNumber: true, firstName: true, lastName: true } } },
    orderBy: { employee: { lastName: "asc" } },
  });
}

/** CSV-Export (Semikolon, deutsches Zahlenformat, UTF-8 mit BOM für Excel). */
export async function payrollCsv(year: number): Promise<string> {
  const rows = await prisma.payslip.findMany({
    where: { year, status: "FINALIZED" },
    orderBy: [{ month: "asc" }, { employee: { lastName: "asc" } }],
    include: { employee: { select: { personnelNumber: true, firstName: true, lastName: true } } },
  });
  const n = (v: number) => v.toFixed(2).replace(".", ",");
  const esc = (s: string) => (/[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
  const header = ["Jahr", "Monat", "Personalnummer", "Nachname", "Vorname", "Version", "Gesamtbrutto", "Steuerbrutto", "Lohnsteuer", "Soli", "Kirchensteuer", "SV AN", "SV AG", "Umlagen", "Pauschsteuer AG", "Netto", "Auszahlung", "AG-Gesamtkosten"];
  const lines = rows.map((p) => {
    const r = p.result as unknown as PayrollResult;
    return [
      String(p.year), String(p.month), p.employee.personnelNumber, esc(p.employee.lastName), esc(p.employee.firstName), String(p.version),
      n(r.totals.grossTotal), n(r.totals.taxGross), n(r.tax.incomeTax + r.tax.incomeTaxOther), n(r.tax.solidarity + r.tax.solidarityOther),
      n(r.tax.churchTax + r.tax.churchTaxOther), n(r.sv.employeeTotal), n(r.sv.employerTotal), n(r.employer.u1 + r.employer.u2 + r.employer.insolvency),
      n(r.employer.flatTaxMinijob + (r.employer.flatTaxShortTerm ?? 0) + r.employer.flatTaxOther + r.employer.flatSoli + r.employer.flatChurchTax), n(r.net.netEarnings), n(r.net.payout), n(r.employer.totalCost),
    ].join(";");
  });
  return "﻿" + [header.join(";"), ...lines].join("\r\n") + "\r\n";
}
