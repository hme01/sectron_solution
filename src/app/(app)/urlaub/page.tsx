import Link from "next/link";
import { requirePagePermission, can } from "@/lib/auth/guard";
import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { QuerySelect } from "@/components/query-select";
import { currentPayrollMonth } from "@/server/services/periods";
import { vacationOverview } from "@/server/services/vacation";
import { formatNumber } from "@/lib/utils";
import { AbsenceButton, AbsenceTable } from "./absences";

export const metadata = { title: "Urlaub" };
const days = (n: number) => formatNumber(n, Number.isInteger(n) ? 0 : 1);

export default async function VacationPage({ searchParams }: { searchParams: Promise<{ jahr?: string }> }) {
  const user = await requirePagePermission("vacation.view");
  const now = currentPayrollMonth().year, asked = Number((await searchParams).jahr), year = asked >= 1990 && asked <= 2100 ? asked : now;
  const { rows, absences, people } = await vacationOverview(user, year), editable = can(user, "vacation.edit"), profile = can(user, "employees.view");
  const years = [...new Set([year, now - 1, now, now + 1])].sort((a, b) => b - a);
  return (
    <>
      <PageHeader title="Urlaub und Fehlzeiten" description="Genommene Tage kommen aus abgeschlossenen Abrechnungen, geplante aus den Einträgen." actions={editable && <AbsenceButton people={people} />} />
      <QuerySelect name="jahr" label="Jahr" value={String(year)} options={years.map((y) => [String(y), String(y)])} className="mb-4 w-32" />
      <Card className="overflow-hidden">
        <Table className="stack-table">
          <TableHeader><TableRow><TableHead>Mitarbeiter</TableHead><TableHead className="text-right">Anspruch</TableHead><TableHead className="text-right">Übertrag</TableHead><TableHead className="text-right">Genommen</TableHead><TableHead className="text-right">Geplant</TableHead><TableHead className="text-right">Rest</TableHead></TableRow></TableHeader>
          <TableBody>
            {rows.length === 0 && <TableRow><TableCell colSpan={6} className="text-muted-foreground">Noch keine Mitarbeiter.</TableCell></TableRow>}
            {rows.map((r) => (
              <TableRow key={r.id}>
                <TableCell className="stack-full font-medium">{profile ? <Link href={`/mitarbeiter/${r.id}?tab=urlaub&jahr=${year}`} className="text-primary hover:underline">{r.name}</Link> : r.name}</TableCell>
                <TableCell data-label="Anspruch" className="text-right tabular">{r.unknown ? <Badge variant="warning">Urlaubstage fehlen</Badge> : days(r.entitlement)}</TableCell>
                <TableCell data-label="Übertrag" className="text-right tabular">{days(r.carryOver)}</TableCell>
                <TableCell data-label="Genommen" className="text-right tabular">{days(r.taken - r.planned)}</TableCell>
                <TableCell data-label="Geplant" className="text-right tabular">{days(r.planned)}</TableCell>
                <TableCell data-label="Rest" className="text-right font-semibold tabular">{r.unknown ? "–" : r.remaining < 0 ? <Badge variant="destructive">{days(r.remaining)}</Badge> : days(r.remaining)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Card>
      <h2 className="mb-3 mt-8 text-lg font-semibold">Einträge {year}</h2>
      <AbsenceTable absences={absences} people={people} editable={editable} showName />
    </>
  );
}
