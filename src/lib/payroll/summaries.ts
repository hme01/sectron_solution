/**
 * Auswertungen aus abgeschlossenen Abrechnungen (Monatssummen, Beiträge je Krankenkasse) – rein
 * funktional, gemeinsam genutzt von der Server- und der Artefakt-Version.
 */
import type { PayrollResult } from "./engine/types";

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

const emptyMonth = (month: number): MonthSummary => ({ month, count: 0, gross: 0, incomeTax: 0, solidarity: 0, churchTax: 0, flatTax: 0, svEmployee: 0, svEmployer: 0, levies: 0, net: 0, payout: 0, employerCost: 0 });

/** Monatssummen eines Jahres. */
export function summarizeYear(rows: { month: number; result: PayrollResult }[]): { months: MonthSummary[]; total: MonthSummary } {
  const months = Array.from({ length: 12 }, (_, i) => emptyMonth(i + 1));
  for (const { month, result: r } of rows) {
    const m = months[month - 1]!;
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
  const total = months.reduce<MonthSummary>((a, m) => {
    for (const k of Object.keys(m) as (keyof MonthSummary)[]) if (k !== "month") a[k] = r2(a[k] + m[k]);
    return a;
  }, emptyMonth(0));
  return { months, total };
}

export interface InsurerContributions { insurer: string; kv: number; rv: number; av: number; pv: number; u1: number; u2: number; insolvency: number; flatTax: number; total: number; count: number }

/**
 * Hilfsübersicht je Krankenkasse für einen Monat (Grundlage für Beitragsnachweise).
 * Minijobs werden der Minijob-Zentrale zugeordnet. KEINE elektronische Übermittlung.
 */
export function summarizeContributions(rows: { result: PayrollResult; insurerName: string | null }[]): InsurerContributions[] {
  const map = new Map<string, InsurerContributions>();
  for (const { result: r, insurerName } of rows) {
    const key = r.regime === "MINIJOB" || r.regime === "SHORT_TERM" ? "Minijob-Zentrale (Knappschaft-Bahn-See)" : insurerName ?? "Ohne Krankenkasse";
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
