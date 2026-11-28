import Link from "next/link";
import { requirePagePermission } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";
import { PageHeader } from "@/components/page-header";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { vacationOverview } from "@/server/services/vacation";
import { currentPayrollMonth } from "@/server/services/periods";
import { formatNumber } from "@/lib/utils";

export const metadata = { title: "Urlaub" };

export default async function VacationPage({ searchParams }: { searchParams: Promise<{ jahr?: string }> }) {
  await requirePagePermission("vacation.view");
  const sp = await searchParams;
  const cur = currentPayrollMonth();
  const year = Number(sp.jahr) || cur.year;
  const start = new Date(Date.UTC(year, 0, 1));
  const end = new Date(Date.UTC(year, 11, 31));
  const employees = await prisma.employee.findMany({
    where: { status: { not: "ARCHIVED" }, entryDate: { lte: end }, OR: [{ exitDate: null }, { exitDate: { gte: start } }] },
    orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
    select: { id: true, personnelNumber: true, firstName: true, lastName: true },
  });
  const overviews = await Promise.all(employees.map((e) => vacationOverview(e.id, year)));
  return (
    <>
      <PageHeader title={`Urlaubsübersicht ${year}`} description="Jahresurlaub, Resturlaub Vorjahr, genommener und verbleibender Urlaub je Mitarbeiter." />
      <form className="mb-4 flex items-end gap-2">
        <div className="w-32"><NativeSelect name="jahr" defaultValue={String(year)}>{[cur.year - 1, cur.year, cur.year + 1].map((y) => <option key={y} value={y}>{y}</option>)}</NativeSelect></div>
        <Button type="submit" variant="secondary">Anzeigen</Button>
      </form>
      <div className="grid gap-2 md:hidden">
        {employees.map((e, i) => {
          const o = overviews[i]!;
          return (
            <Link key={e.id} href={`/urlaub/${e.id}?jahr=${year}`} className="rounded-xl border bg-card px-4 py-3 shadow-xs active:bg-accent">
              <div className="flex items-center justify-between gap-3">
                <span className="truncate font-medium">{e.lastName}, {e.firstName}</span>
                <span className={`tabular text-lg font-semibold ${o.remaining < 0 ? "text-destructive" : ""}`}>{formatNumber(o.remaining, 1)}</span>
              </div>
              <div className="text-xs text-muted-foreground">Anspruch {formatNumber(o.entitlement, 1)} · Rest Vorjahr {formatNumber(o.carryOver, 1)} · genommen {formatNumber(o.taken, 1)}</div>
            </Link>
          );
        })}
      </div>
      <Card className="hidden md:block">
        <Table>
          <TableHeader>
            <TableRow><TableHead>Pers.-Nr.</TableHead><TableHead>Name</TableHead><TableHead className="text-right">Jahresurlaub</TableHead><TableHead className="text-right">Rest Vorjahr</TableHead><TableHead className="text-right">Genommen</TableHead><TableHead className="text-right">Verbleibend</TableHead><TableHead /></TableRow>
          </TableHeader>
          <TableBody>
            {employees.map((e, i) => {
              const o = overviews[i]!;
              return (
                <TableRow key={e.id}>
                  <TableCell className="tabular">{e.personnelNumber}</TableCell>
                  <TableCell className="font-medium">{e.lastName}, {e.firstName}</TableCell>
                  <TableCell className="text-right tabular">{formatNumber(o.entitlement, 1)}{!o.stored && <span className="ml-1 text-xs text-muted-foreground">(Vorschlag)</span>}</TableCell>
                  <TableCell className="text-right tabular">{formatNumber(o.carryOver, 1)}</TableCell>
                  <TableCell className="text-right tabular">{formatNumber(o.taken, 1)}</TableCell>
                  <TableCell className={`text-right tabular font-medium ${o.remaining < 0 ? "text-destructive" : ""}`}>{formatNumber(o.remaining, 1)}</TableCell>
                  <TableCell className="text-right"><Button variant="ghost" size="sm" asChild><Link href={`/urlaub/${e.id}?jahr=${year}`}>Details</Link></Button></TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </Card>
    </>
  );
}
