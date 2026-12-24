import { requirePagePermission, can } from "@/lib/auth/guard";
import { PageHeader } from "@/components/page-header";
import { employeeOptions } from "@/server/services/employees";
import { availableDatasets } from "@/server/services/export";
import { prisma } from "@/lib/db";
import { currentPayrollMonth } from "@/server/services/periods";
import { ExportForm } from "./export-form";

export const metadata = { title: "Datenexport" };

export default async function ExportPage({ searchParams }: { searchParams: Promise<{ daten?: string; mitarbeiter?: string; jahr?: string }> }) {
  const user = await requirePagePermission("data.export"), sp = await searchParams, datasets = availableDatasets(user);
  const people = can(user, "employees.view") ? await employeeOptions({}) : [];
  const sets = (sp.daten ?? "").split(",").filter((k) => datasets.some((d) => d.key === k)), year = /^\d{4}$/.test(sp.jahr ?? "") ? Number(sp.jahr) : currentPayrollMonth().year;
  return (
    <>
      <PageHeader title="Datenexport" description="Mitarbeiter und Krankenkassen lassen sich aus Excel- und CSV-Dateien ohne Nacharbeit wieder einlesen." />
      <ExportForm
        key={`${sp.daten ?? ""}|${sp.mitarbeiter ?? ""}|${year}`} datasets={datasets} people={people} year={year}
        initial={{ sets: sets.length ? sets : datasets.slice(0, 1).map((d) => d.key), employeeIds: people.some((p) => p.id === sp.mitarbeiter) ? [sp.mitarbeiter!] : [] }}
        payslips={can(user, "payroll.view", "payroll.pdf") && (await prisma.payslip.count({ where: { finalizedAt: { not: null } } })) > 0}
      />
    </>
  );
}
