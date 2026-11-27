import Link from "next/link";
import { FileDown, Plus, Search } from "lucide-react";
import { requirePagePermission, can } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";
import { PageHeader, EmptyState } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { PayslipStatusBadge, PAYSLIP_STATUS_LABEL } from "@/components/status-badges";
import { MONTH_NAMES, formatDateTime, formatEuro, monthLabel } from "@/lib/utils";
import type { Prisma } from "@/generated/prisma/client";

export const metadata = { title: "Abrechnungsarchiv" };

export default async function ArchivePage({ searchParams }: { searchParams: Promise<{ q?: string; jahr?: string; monat?: string; status?: string }> }) {
  const user = await requirePagePermission("payroll.view");
  const sp = await searchParams;
  const where: Prisma.PayslipWhereInput = {};
  if (sp.jahr) where.year = Number(sp.jahr);
  if (sp.monat) where.month = Number(sp.monat);
  if (sp.status && sp.status in PAYSLIP_STATUS_LABEL) where.status = sp.status as Prisma.PayslipWhereInput["status"];
  if (sp.q) {
    const q = sp.q.trim().slice(0, 100);
    where.employee = { OR: [{ personnelNumber: { contains: q, mode: "insensitive" } }, { firstName: { contains: q, mode: "insensitive" } }, { lastName: { contains: q, mode: "insensitive" } }] };
  }
  const [rows, yearsRaw] = await Promise.all([
    prisma.payslip.findMany({
      where,
      orderBy: [{ year: "desc" }, { month: "desc" }, { employee: { lastName: "asc" } }, { version: "desc" }],
      take: 500,
      include: { employee: { select: { id: true, personnelNumber: true, firstName: true, lastName: true } } },
    }),
    prisma.payslip.findMany({ distinct: ["year"], select: { year: true }, orderBy: { year: "desc" } }),
  ]);
  const years = yearsRaw.map((y) => y.year);
  const valid = rows.filter((r) => r.status !== "CORRECTED");
  const sum = (k: "grossTotal" | "netPay" | "payout") => valid.reduce((s, r) => s + Number(r[k] ?? 0), 0);

  return (
    <>
      <PageHeader
        title="Abrechnungsarchiv"
        description="Alle Abrechnungen mit Versionen. Abgeschlossene Abrechnungen sind unveränderlich; Korrekturen erscheinen als neue Version."
        actions={can(user, "payroll.create") && <Button asChild><Link href="/abrechnungen/neu"><Plus /> Neue Abrechnung</Link></Button>}
      />
      <form className="mb-4 grid gap-2 sm:grid-cols-[1fr_140px_160px_170px_auto]">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input name="q" defaultValue={sp.q ?? ""} placeholder="Mitarbeiter oder Personalnummer" className="pl-9" />
        </div>
        <NativeSelect name="jahr" defaultValue={sp.jahr ?? ""}>
          <option value="">Alle Jahre</option>
          {years.map((y) => <option key={y} value={y}>{y}</option>)}
        </NativeSelect>
        <NativeSelect name="monat" defaultValue={sp.monat ?? ""}>
          <option value="">Alle Monate</option>
          {MONTH_NAMES.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
        </NativeSelect>
        <NativeSelect name="status" defaultValue={sp.status ?? ""}>
          <option value="">Alle Status</option>
          {Object.entries(PAYSLIP_STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </NativeSelect>
        <Button type="submit" variant="secondary">Suchen</Button>
      </form>
      {rows.length === 0 ? (
        <EmptyState title="Keine Abrechnungen gefunden" description="Passen Sie die Filter an oder erstellen Sie eine neue Abrechnung." />
      ) : (
        <Card>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Monat</TableHead><TableHead>Pers.-Nr.</TableHead><TableHead>Mitarbeiter</TableHead><TableHead>Version</TableHead><TableHead>Status</TableHead>
                <TableHead className="text-right">Brutto</TableHead><TableHead className="text-right">Netto</TableHead><TableHead className="text-right">Auszahlung</TableHead><TableHead>Abgeschlossen</TableHead><TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((r) => (
                <TableRow key={r.id} className={r.status === "CORRECTED" ? "text-muted-foreground" : undefined}>
                  <TableCell>{monthLabel(r.year, r.month)}</TableCell>
                  <TableCell className="tabular">{r.employee.personnelNumber}</TableCell>
                  <TableCell className="font-medium">{r.employee.lastName}, {r.employee.firstName}</TableCell>
                  <TableCell>{r.version}</TableCell>
                  <TableCell><PayslipStatusBadge status={r.status} /></TableCell>
                  <TableCell className="text-right tabular">{formatEuro(r.grossTotal)}</TableCell>
                  <TableCell className="text-right tabular">{formatEuro(r.netPay)}</TableCell>
                  <TableCell className="text-right tabular">{formatEuro(r.payout)}</TableCell>
                  <TableCell>{formatDateTime(r.finalizedAt)}</TableCell>
                  <TableCell className="text-right whitespace-nowrap">
                    <Button variant="ghost" size="sm" asChild><Link href={`/abrechnungen/${r.id}`}>Öffnen</Link></Button>
                    {r.pdfDocumentId && can(user, "payroll.pdf") && (
                      <Button variant="ghost" size="icon" asChild><a href={`/api/payslips/${r.id}/pdf`} aria-label="PDF"><FileDown /></a></Button>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
            <TableFooter>
              <TableRow>
                <TableCell colSpan={5}>Summe gültiger Versionen ({valid.length})</TableCell>
                <TableCell className="text-right tabular">{formatEuro(sum("grossTotal"))}</TableCell>
                <TableCell className="text-right tabular">{formatEuro(sum("netPay"))}</TableCell>
                <TableCell className="text-right tabular">{formatEuro(sum("payout"))}</TableCell>
                <TableCell colSpan={2} />
              </TableRow>
            </TableFooter>
          </Table>
        </Card>
      )}
      {rows.length === 500 && <p className="mt-2 text-xs text-muted-foreground">Es werden maximal 500 Einträge angezeigt – bitte Filter verwenden.</p>}
    </>
  );
}
