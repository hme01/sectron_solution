import Link from "next/link";
import { requirePagePermission } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";
import { PageHeader, EmptyState } from "@/components/page-header";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { PayslipStatusBadge } from "@/components/status-badges";
import { EMPLOYMENT_TYPES } from "@/lib/payroll/sv-keys";
import { MONTH_NAMES, formatDate, monthLabel } from "@/lib/utils";
import { currentPayrollMonth } from "@/server/services/periods";
import { StartPayslipButton } from "./start-button";
import { createDraftAction } from "../actions";

export const metadata = { title: "Neue Lohnabrechnung" };

function Steps({ active }: { active: number }) {
  const steps = ["Mitarbeiter", "Monat", "Stammdaten", "Arbeitszeit", "Lohnarten", "Berechnen", "Prüfen", "Abschließen"];
  return (
    <ol className="mb-6 grid grid-cols-2 gap-1.5 text-xs min-[400px]:grid-cols-4 lg:grid-cols-8">
      {steps.map((s, i) => (
        <li key={s} className={`rounded-md border px-2 py-1.5 text-center ${i + 1 <= active ? "border-primary bg-primary/10 font-medium text-primary" : "text-muted-foreground"}`}>
          {i + 1}. {s}
        </li>
      ))}
    </ol>
  );
}

export default async function NewPayslipPage({ searchParams }: { searchParams: Promise<{ jahr?: string; monat?: string; mitarbeiter?: string }> }) {
  await requirePagePermission("payroll.create");
  const sp = await searchParams;
  const cur = currentPayrollMonth();
  const year = Number(sp.jahr) || cur.year;
  const month = Number(sp.monat) || cur.month;
  const start = new Date(Date.UTC(year, month - 1, 1));
  const end = new Date(Date.UTC(year, month, 0));
  const employees = await prisma.employee.findMany({
    where: {
      status: { not: "ARCHIVED" },
      entryDate: { lte: end },
      OR: [{ exitDate: null }, { exitDate: { gte: start } }],
      ...(sp.mitarbeiter ? { id: sp.mitarbeiter } : {}),
    },
    orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
    include: {
      employments: { where: { validFrom: { lte: end } }, orderBy: { validFrom: "desc" }, take: 1 },
      payslips: { where: { year, month }, orderBy: { version: "desc" }, take: 1 },
    },
  });
  const years = [cur.year - 1, cur.year, cur.year + 1];
  return (
    <>
      <PageHeader title="Neue Lohnabrechnung" description="Schritt 1 und 2: Abrechnungsmonat und Mitarbeiter wählen. Stammdaten werden automatisch geladen." />
      <Steps active={2} />
      <Card className="mb-6">
        <CardHeader>
          <CardTitle>Abrechnungsmonat</CardTitle>
          <CardDescription>Angezeigt werden alle Mitarbeiter, die im gewählten Monat beschäftigt sind.</CardDescription>
        </CardHeader>
        <CardContent>
          <form className="flex flex-wrap items-end gap-3">
            {sp.mitarbeiter && <input type="hidden" name="mitarbeiter" value={sp.mitarbeiter} />}
            <div className="w-44">
              <label className="mb-1.5 block text-sm font-medium">Monat</label>
              <NativeSelect name="monat" defaultValue={String(month)}>
                {MONTH_NAMES.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
              </NativeSelect>
            </div>
            <div className="w-32">
              <label className="mb-1.5 block text-sm font-medium">Jahr</label>
              <NativeSelect name="jahr" defaultValue={String(year)}>
                {years.map((y) => <option key={y} value={y}>{y}</option>)}
              </NativeSelect>
            </div>
            <Button type="submit" variant="secondary">Übernehmen</Button>
            {sp.mitarbeiter && <Button variant="ghost" asChild><Link href={`/abrechnungen/neu?jahr=${year}&monat=${month}`}>Alle Mitarbeiter anzeigen</Link></Button>}
          </form>
        </CardContent>
      </Card>

      <h2 className="mb-3 text-lg font-semibold">Mitarbeiter – {monthLabel(year, month)}</h2>
      {employees.length === 0 ? (
        <EmptyState title="Keine Mitarbeiter im gewählten Monat beschäftigt" />
      ) : (
        <>
        <div className="grid gap-2 md:hidden">
          {employees.map((e) => {
            const ps = e.payslips[0];
            const type = e.employments[0]?.employmentType;
            return (
              <div key={e.id} className="flex items-center justify-between gap-3 rounded-xl border bg-card px-4 py-3 shadow-xs">
                <div className="min-w-0">
                  <div className="truncate font-medium">{e.lastName}, {e.firstName}</div>
                  <div className="truncate text-xs text-muted-foreground">{e.personnelNumber} · {type ? EMPLOYMENT_TYPES[type as keyof typeof EMPLOYMENT_TYPES] : "kein Beschäftigungsstand"}</div>
                  {ps && <div className="mt-1"><PayslipStatusBadge status={ps.status} /></div>}
                </div>
                {ps ? (
                  <Button size="sm" variant="outline" asChild><Link href={`/abrechnungen/${ps.id}`}>Öffnen</Link></Button>
                ) : (
                  <StartPayslipButton action={createDraftAction.bind(null, e.id, year, month)} label="Starten" />
                )}
              </div>
            );
          })}
        </div>
        <Card className="hidden md:block">
          <Table>
            <TableHeader>
              <TableRow><TableHead>Pers.-Nr.</TableHead><TableHead>Name</TableHead><TableHead>Beschäftigungsart</TableHead><TableHead>Eintritt</TableHead><TableHead>Austritt</TableHead><TableHead>Abrechnung</TableHead><TableHead /></TableRow>
            </TableHeader>
            <TableBody>
              {employees.map((e) => {
                const ps = e.payslips[0];
                const type = e.employments[0]?.employmentType;
                return (
                  <TableRow key={e.id}>
                    <TableCell className="tabular">{e.personnelNumber}</TableCell>
                    <TableCell className="font-medium">{e.lastName}, {e.firstName}</TableCell>
                    <TableCell>{type ? EMPLOYMENT_TYPES[type as keyof typeof EMPLOYMENT_TYPES] : <span className="text-destructive">kein Beschäftigungsstand</span>}</TableCell>
                    <TableCell>{formatDate(e.entryDate)}</TableCell>
                    <TableCell>{formatDate(e.exitDate)}</TableCell>
                    <TableCell>{ps ? <span className="flex items-center gap-2"><PayslipStatusBadge status={ps.status} />{ps.version > 1 && <span className="text-xs text-muted-foreground">V{ps.version}</span>}</span> : <span className="text-xs text-muted-foreground">offen</span>}</TableCell>
                    <TableCell className="text-right">
                      {ps ? (
                        <Button size="sm" variant="outline" asChild><Link href={`/abrechnungen/${ps.id}`}>Öffnen</Link></Button>
                      ) : (
                        <StartPayslipButton action={createDraftAction.bind(null, e.id, year, month)} />
                      )}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </Card>
        </>
      )}
    </>
  );
}
