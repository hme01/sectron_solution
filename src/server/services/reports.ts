import "server-only";
import { prisma } from "@/lib/db";
import type { PayrollResult } from "@/lib/payroll/engine/types";
import { summarizeContributions, summarizeYear } from "@/lib/payroll/summaries";
import type { MasterDataSnapshot } from "./payroll";

export type { MonthSummary } from "@/lib/payroll/summaries";

/** Monatssummen aus abgeschlossenen (gültigen) Abrechnungen eines Jahres. */
export async function yearSummary(year: number) {
  const rows = await prisma.payslip.findMany({ where: { year, status: "FINALIZED" }, select: { month: true, result: true } });
  return summarizeYear(rows.map((r) => ({ month: r.month, result: r.result as unknown as PayrollResult })));
}

/** Beiträge je Krankenkasse für einen Monat (Grundlage für Beitragsnachweise). */
export async function contributionsByInsurer(year: number, month: number) {
  const rows = await prisma.payslip.findMany({ where: { year, month, status: "FINALIZED" }, select: { result: true, masterDataSnapshot: true } });
  return summarizeContributions(rows.map((r) => ({
    result: r.result as unknown as PayrollResult, insurerName: (r.masterDataSnapshot as unknown as MasterDataSnapshot).sv.healthInsurerName,
  })));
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
