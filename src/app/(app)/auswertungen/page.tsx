import Link from "next/link";
import { FileSpreadsheet, History } from "lucide-react";
import { requirePagePermission, can } from "@/lib/auth/guard";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { NativeSelect } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { contributionsByInsurer, yearSummary, yearTotalsByEmployee } from "@/server/services/reports";
import { currentPayrollMonth } from "@/server/services/periods";
import { MONTH_NAMES, formatEuro, monthLabel } from "@/lib/utils";

export const metadata = { title: "Auswertungen" };

export default async function ReportsPage({ searchParams }: { searchParams: Promise<{ jahr?: string; monat?: string }> }) {
  const user = await requirePagePermission("reports.view", "payroll.view");
  const sp = await searchParams;
  const cur = currentPayrollMonth();
  const year = Number(sp.jahr) || cur.year;
  const month = Number(sp.monat) || cur.month;
  const [{ months, total }, insurers, ytd] = await Promise.all([yearSummary(year), contributionsByInsurer(year, month), yearTotalsByEmployee(year)]);
  const cols: [string, keyof typeof total][] = [
    ["Brutto", "gross"], ["Lohnsteuer", "incomeTax"], ["Soli", "solidarity"], ["KiSt", "churchTax"], ["Pauschst.", "flatTax"],
    ["SV AN", "svEmployee"], ["SV AG", "svEmployer"], ["Umlagen", "levies"], ["Auszahlung", "payout"], ["AG-Kosten", "employerCost"],
  ];
  return (
    <>
      <PageHeader
        title={`Auswertungen ${year}`}
        description="Lohnjournal, Arbeitgeberkosten und Jahreswerte aus abgeschlossenen Abrechnungen."
        actions={
          <>
            {can(user, "employees.view") && <Button variant="outline" asChild><Link href="/auswertungen/aenderungen"><History /> Änderungsverlauf</Link></Button>}
            {can(user, "data.export") && <Button variant="outline" asChild><Link href={`/datenexport?daten=payslips,yearly,contributions&jahr=${year}`}><FileSpreadsheet /> Exportieren</Link></Button>}
          </>
        }
      />
      <form className="mb-6 flex flex-wrap items-end gap-2">
        <div className="w-32"><NativeSelect name="jahr" defaultValue={String(year)}>{[cur.year - 2, cur.year - 1, cur.year].map((y) => <option key={y} value={y}>{y}</option>)}</NativeSelect></div>
        <div className="w-44"><NativeSelect name="monat" defaultValue={String(month)}>{MONTH_NAMES.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}</NativeSelect></div>
        <Button type="submit" variant="secondary">Anzeigen</Button>
      </form>

      <Card className="mb-6">
        <CardHeader><CardTitle>Lohnjournal nach Monaten</CardTitle><CardDescription>Summen der gültigen, abgeschlossenen Abrechnungen. Lohnsteuer/Soli/KiSt dienen als Kontrollwerte für die Lohnsteuer-Anmeldung.</CardDescription></CardHeader>
        <Table>
          <TableHeader><TableRow><TableHead>Monat</TableHead><TableHead className="text-right">Anz.</TableHead>{cols.map(([l]) => <TableHead key={l} className="text-right">{l}</TableHead>)}</TableRow></TableHeader>
          <TableBody>
            {months.map((m) => (
              <TableRow key={m.month} className={m.count === 0 ? "text-muted-foreground" : undefined}>
                <TableCell>{MONTH_NAMES[m.month - 1]}</TableCell>
                <TableCell className="text-right">{m.count}</TableCell>
                {cols.map(([l, k]) => <TableCell key={l} className="text-right tabular">{m.count ? formatEuro(m[k]) : "–"}</TableCell>)}
              </TableRow>
            ))}
          </TableBody>
          <TableFooter>
            <TableRow><TableCell>Jahr</TableCell><TableCell className="text-right">{total.count}</TableCell>{cols.map(([l, k]) => <TableCell key={l} className="text-right tabular">{formatEuro(total[k])}</TableCell>)}</TableRow>
          </TableFooter>
        </Table>
      </Card>

      <Card className="mb-6">
        <CardHeader>
          <CardTitle>Beiträge je Krankenkasse – {monthLabel(year, month)}</CardTitle>
          <CardDescription>Hilfsübersicht für Beitragsnachweise (AN- und AG-Anteile, Umlagen). Die elektronische Übermittlung (sv.net/DEÜV) ist nicht Bestandteil dieser Software.</CardDescription>
        </CardHeader>
        <Table>
          <TableHeader><TableRow><TableHead>Einzugsstelle</TableHead><TableHead className="text-right">MA</TableHead><TableHead className="text-right">KV</TableHead><TableHead className="text-right">RV</TableHead><TableHead className="text-right">AV</TableHead><TableHead className="text-right">PV</TableHead><TableHead className="text-right">U1</TableHead><TableHead className="text-right">U2</TableHead><TableHead className="text-right">InsoU</TableHead><TableHead className="text-right">Pauschst.</TableHead><TableHead className="text-right">Summe</TableHead></TableRow></TableHeader>
          <TableBody>
            {insurers.length === 0 && <TableRow><TableCell colSpan={11} className="text-muted-foreground">Keine abgeschlossenen Abrechnungen in diesem Monat.</TableCell></TableRow>}
            {insurers.map((i) => (
              <TableRow key={i.insurer}>
                <TableCell className="font-medium">{i.insurer}</TableCell><TableCell className="text-right">{i.count}</TableCell>
                {[i.kv, i.rv, i.av, i.pv, i.u1, i.u2, i.insolvency, i.flatTax, i.total].map((v, k) => <TableCell key={k} className={`text-right tabular ${k === 8 ? "font-semibold" : ""}`}>{formatEuro(v)}</TableCell>)}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Card>

      <Card>
        <CardHeader><CardTitle>Jahreswerte je Mitarbeiter {year}</CardTitle></CardHeader>
        <Table>
          <TableHeader><TableRow><TableHead>Pers.-Nr.</TableHead><TableHead>Name</TableHead><TableHead className="text-right">Monate</TableHead><TableHead className="text-right">Brutto</TableHead><TableHead className="text-right">Lohnsteuer</TableHead><TableHead className="text-right">SV AN</TableHead><TableHead className="text-right">Netto</TableHead><TableHead className="text-right">Auszahlung</TableHead><TableHead className="text-right">AG-Kosten</TableHead></TableRow></TableHeader>
          <TableBody>
            {ytd.length === 0 && <TableRow><TableCell colSpan={9} className="text-muted-foreground">Noch keine Jahreswerte.</TableCell></TableRow>}
            {ytd.map((t) => (
              <TableRow key={t.employeeId}>
                <TableCell className="tabular">{t.employee.personnelNumber}</TableCell>
                <TableCell><Link href={`/mitarbeiter/${t.employee.id}?tab=abrechnungen`} className="text-primary hover:underline">{t.employee.lastName}, {t.employee.firstName}</Link></TableCell>
                <TableCell className="text-right">{t.months}</TableCell>
                {[t.grossTotal, t.incomeTax, t.svEmployee, t.netPay, t.payout, t.employerCost].map((v, k) => <TableCell key={k} className="text-right tabular">{formatEuro(v)}</TableCell>)}
              </TableRow>
            ))}
          </TableBody>
        </Table>
        <CardContent />
      </Card>
    </>
  );
}
