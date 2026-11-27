import { requirePagePermission, can } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";
import { PageHeader, EmptyState } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/native-select";
import { EMPLOYMENT_TYPES } from "@/lib/payroll/sv-keys";
import { MONTH_NAMES, monthLabel } from "@/lib/utils";
import { currentPayrollMonth } from "@/server/services/periods";
import type { PayrollResult } from "@/lib/payroll/engine/types";
import type { PayslipInput } from "@/server/services/payroll";
import { BatchGrid, type BatchRow } from "./batch-grid";
import { SepaCard } from "./sepa-card";
import { batchCalculateAction, batchCheckAction, batchFinalizeAction } from "./actions";

export const metadata = { title: "Monatsabrechnung" };

export default async function MonthBatchPage({ searchParams }: { searchParams: Promise<{ jahr?: string; monat?: string }> }) {
  const user = await requirePagePermission("payroll.view");
  const sp = await searchParams;
  const cur = currentPayrollMonth();
  const year = Number(sp.jahr) || cur.year;
  const month = Number(sp.monat) || cur.month;
  const start = new Date(Date.UTC(year, month - 1, 1));
  const end = new Date(Date.UTC(year, month, 0));

  const employees = await prisma.employee.findMany({
    where: { status: { not: "ARCHIVED" }, entryDate: { lte: end }, OR: [{ exitDate: null }, { exitDate: { gte: start } }] },
    orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
    include: {
      employments: { where: { validFrom: { lte: end } }, orderBy: { validFrom: "desc" }, take: 1, select: { employmentType: true, payType: true } },
      payslips: { where: { year, month, status: { not: "CORRECTED" } }, orderBy: { version: "desc" }, take: 1 },
    },
  });
  const rows: BatchRow[] = employees.map((e) => {
    const p = e.payslips[0];
    const r = p?.result as unknown as PayrollResult | null;
    const t = (p?.input as unknown as PayslipInput | null)?.time;
    return {
      employeeId: e.id,
      personnelNumber: e.personnelNumber,
      name: `${e.lastName}, ${e.firstName}`,
      typeLabel: e.employments[0] ? EMPLOYMENT_TYPES[e.employments[0].employmentType as keyof typeof EMPLOYMENT_TYPES] ?? e.employments[0].employmentType : "kein Beschäftigungsstand",
      payType: e.employments[0]?.payType ?? null,
      payslipId: p?.id ?? null,
      lockVersion: p?.lockVersion ?? null,
      status: p?.status ?? null,
      payout: p?.payout ? Number(p.payout) : null,
      blocking: r?.issues.filter((i) => i.level === "BLOCKING").length ?? 0,
      warnings: r?.issues.filter((i) => i.level === "WARNING").length ?? 0,
      time: t ? { regularHours: t.regularHours ?? 0, overtimeHours: t.overtimeHours ?? 0, sundayHours: t.sundayHours ?? 0, holidayHours: t.holidayHours ?? 0, nightHours: t.nightHours ?? 0, vacationDays: t.vacationDays ?? 0, sickDays: t.sickDays ?? 0 } : ({} as Record<string, number>),
    };
  });
  const years = [cur.year - 1, cur.year, cur.year + 1];

  return (
    <>
      <PageHeader
        title={`Monatsabrechnung ${monthLabel(year, month)}`}
        description="Alle Mitarbeiter des Monats in einer Übersicht: Stunden erfassen, gemeinsam berechnen, prüfen und abschließen."
        actions={
          <form className="flex items-center gap-2">
            <div className="w-40"><NativeSelect name="monat" defaultValue={String(month)}>{MONTH_NAMES.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}</NativeSelect></div>
            <div className="w-28"><NativeSelect name="jahr" defaultValue={String(year)}>{years.map((y) => <option key={y} value={y}>{y}</option>)}</NativeSelect></div>
            <Button type="submit" variant="secondary">Anzeigen</Button>
          </form>
        }
      />
      {rows.length === 0 ? (
        <EmptyState title="Keine Mitarbeiter in diesem Monat beschäftigt" />
      ) : (
        <BatchGrid
          key={`${year}-${month}`}
          rows={rows}
          perms={{ create: can(user, "payroll.create"), check: can(user, "payroll.check"), finalize: can(user, "payroll.finalize") }}
          calculate={batchCalculateAction.bind(null, year, month)}
          check={batchCheckAction.bind(null, year, month)}
          finalize={batchFinalizeAction.bind(null, year, month)}
        />
      )}
      {can(user, "payroll.view", "employees.bank.view") && <SepaCard user={user} year={year} month={month} />}
    </>
  );
}
