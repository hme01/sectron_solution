import { AlertTriangle, Ban, Info } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import type { PayrollResult } from "@/lib/payroll/engine/types";
import { formatEuro, formatNumber } from "@/lib/utils";

const ROMAN = ["", "I", "II", "III", "IV", "V", "VI"];

function Row({ label, value, strong, muted }: { label: string; value: React.ReactNode; strong?: boolean; muted?: boolean }) {
  return (
    <div className={`flex justify-between gap-4 py-1 text-sm ${strong ? "font-semibold" : ""} ${muted ? "text-muted-foreground" : ""}`}>
      <span>{label}</span>
      <span className="tabular">{value}</span>
    </div>
  );
}

export function IssuesList({ result }: { result: PayrollResult }) {
  const blocking = result.issues.filter((i) => i.level === "BLOCKING");
  const warnings = result.issues.filter((i) => i.level === "WARNING");
  const infos = result.issues.filter((i) => i.level === "INFO");
  return (
    <div className="grid gap-3">
      {blocking.length > 0 && (
        <Alert variant="destructive">
          <Ban />
          <div>
            <AlertTitle>Nicht unterstützt / fehlerhaft – Prüfen und Abschließen gesperrt</AlertTitle>
            <AlertDescription><ul className="mt-1 list-disc pl-4">{blocking.map((i, k) => <li key={k}>{i.message}</li>)}</ul></AlertDescription>
          </div>
        </Alert>
      )}
      {warnings.length > 0 && (
        <Alert variant="warning">
          <AlertTriangle />
          <div>
            <AlertTitle>Warnhinweise – vor dem Prüfen bestätigen</AlertTitle>
            <AlertDescription><ul className="mt-1 list-disc pl-4">{warnings.map((i, k) => <li key={k}>{i.message}</li>)}</ul></AlertDescription>
          </div>
        </Alert>
      )}
      {infos.length > 0 && (
        <Alert variant="info">
          <Info />
          <div>
            <AlertTitle>Hinweise</AlertTitle>
            <AlertDescription><ul className="mt-1 list-disc pl-4">{infos.map((i, k) => <li key={k}>{i.message}</li>)}</ul></AlertDescription>
          </div>
        </Alert>
      )}
    </div>
  );
}

export function ResultView({ result: r }: { result: PayrollResult }) {
  const gross = r.lines.filter((l) => l.inGross);
  const net = r.lines.filter((l) => !l.inGross);
  return (
    <div className="grid gap-6">
      <div className="grid gap-4 sm:grid-cols-4">
        {[
          ["Gesamt-Brutto", r.totals.grossTotal],
          ["Abzüge Arbeitnehmer", r.tax.total + r.sv.employeeTotal],
          ["Netto-Verdienst", r.net.netEarnings],
          ["Auszahlungsbetrag", r.net.payout],
        ].map(([l, v]) => (
          <Card key={l as string}>
            <CardContent className="pt-5">
              <p className="text-sm text-muted-foreground">{l}</p>
              <p className="mt-1 text-2xl font-semibold tabular">{formatEuro(v as number)}</p>
            </CardContent>
          </Card>
        ))}
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Brutto-Bezüge</CardTitle>
          <CardDescription>
            {r.period.partial ? `Teilmonat ${r.period.from} bis ${r.period.to} · ` : ""}{r.period.svDays} SV-Tage · {r.period.taxDays} Steuertage ·{" "}
            {r.regime === "MINIJOB" ? "Minijob" : r.regime === "MIDIJOB" ? "Midijob (Übergangsbereich)" : r.regime === "SHORT_TERM" ? "kurzfristige Beschäftigung" : "regulär"}
          </CardDescription>
        </CardHeader>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>LA</TableHead><TableHead>Bezeichnung</TableHead><TableHead className="text-right">Menge</TableHead><TableHead className="text-right">Satz</TableHead>
              <TableHead className="text-right">%</TableHead><TableHead>St</TableHead><TableHead>SV</TableHead><TableHead className="text-right">steuerfrei</TableHead><TableHead className="text-right">Betrag</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {gross.map((l, i) => (
              <TableRow key={i}>
                <TableCell className="tabular">{l.code}</TableCell>
                <TableCell>{l.name}{l.isAutomatic && <span className="ml-1 text-xs text-muted-foreground">(auto)</span>}</TableCell>
                <TableCell className="text-right tabular">{l.quantity !== null ? formatNumber(l.quantity) : ""}</TableCell>
                <TableCell className="text-right tabular">{l.rate !== null ? formatNumber(l.rate) : ""}</TableCell>
                <TableCell className="text-right tabular">{l.percent !== null ? formatNumber(l.percent) : ""}</TableCell>
                <TableCell>{l.taxFlag}</TableCell>
                <TableCell>{l.svFlag}</TableCell>
                <TableCell className="text-right tabular">{l.taxFree ? formatEuro(l.taxFree) : ""}</TableCell>
                <TableCell className="text-right tabular font-medium">{formatEuro(l.amount)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
          <TableFooter>
            <TableRow><TableCell colSpan={8}>Gesamt-Brutto</TableCell><TableCell className="text-right tabular">{formatEuro(r.totals.grossTotal)}</TableCell></TableRow>
          </TableFooter>
        </Table>
      </Card>

      <div className="grid gap-6 lg:grid-cols-2 2xl:grid-cols-3">
        <Card>
          <CardHeader><CardTitle>Steuer</CardTitle><CardDescription>{r.taxMethod === "MINIJOB_FLAT" ? "Pauschsteuer 2 % (Arbeitgeber)" : r.taxMethod === "SHORT_TERM_FLAT" ? "Pauschsteuer 25 % (Arbeitgeber)" : `StKl ${ROMAN[r.tax.taxClass]}, ZKF ${formatNumber(r.tax.childAllowances, 1)}, KiSt ${r.tax.churchRate ? r.tax.churchRate + " %" : "–"}`}</CardDescription></CardHeader>
          <CardContent>
            <Row label="Steuer-Brutto laufend" value={formatEuro(r.totals.taxLaufend)} />
            {r.totals.taxSonstig > 0 && <Row label="Steuer-Brutto sonstige Bezüge" value={formatEuro(r.totals.taxSonstig)} />}
            <Row label="Steuerfreie Bezüge" value={formatEuro(r.totals.taxFree)} muted />
            <Row label="Lohnsteuer" value={formatEuro(r.tax.incomeTax + r.tax.incomeTaxOther)} />
            <Row label="Solidaritätszuschlag" value={formatEuro(r.tax.solidarity + r.tax.solidarityOther)} />
            <Row label="Kirchensteuer" value={formatEuro(r.tax.churchTax + r.tax.churchTaxOther)} />
            <Row label="Steuern gesamt" value={formatEuro(r.tax.total)} strong />
            {r.tax.papName && <p className="mt-2 text-xs text-muted-foreground">Amtlicher PAP: {r.tax.papName} {r.tax.papVersion}</p>}
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle>Sozialversicherung</CardTitle><CardDescription>BGRS {r.sv.contributionGroupKey} · PGRS {r.sv.personGroup}{r.sv.pvChildless ? " · PV-Zuschlag Kinderlose" : ""}</CardDescription></CardHeader>
          <CardContent>
            <Table>
              <TableHeader><TableRow><TableHead /><TableHead className="text-right">Brutto</TableHead><TableHead className="text-right">AN</TableHead><TableHead className="text-right">AG</TableHead></TableRow></TableHeader>
              <TableBody>
                {(["kv", "rv", "av", "pv"] as const).map((k) => (
                  <TableRow key={k}>
                    <TableCell className="font-medium uppercase">{k}</TableCell>
                    <TableCell className="text-right tabular">{formatEuro(r.sv[k].gross)}</TableCell>
                    <TableCell className="text-right tabular">{formatEuro(r.sv[k].employee)}</TableCell>
                    <TableCell className="text-right tabular">{formatEuro(r.sv[k].employer)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
              <TableFooter>
                <TableRow><TableCell>Summe</TableCell><TableCell /><TableCell className="text-right tabular">{formatEuro(r.sv.employeeTotal)}</TableCell><TableCell className="text-right tabular">{formatEuro(r.sv.employerTotal)}</TableCell></TableRow>
              </TableFooter>
            </Table>
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle>Netto & Arbeitgeberkosten</CardTitle></CardHeader>
          <CardContent>
            <Row label="Netto-Verdienst" value={formatEuro(r.net.netEarnings)} strong />
            {r.totals.nonCashBenefits > 0 && <Row label="– Sachbezüge (nicht ausgezahlt)" value={formatEuro(-r.totals.nonCashBenefits)} />}
            {net.map((l, i) => <Row key={i} label={`${l.category === "NETTOBEZUG" ? "+" : "–"} ${l.name}`} value={formatEuro(l.category === "NETTOBEZUG" ? l.amount : -l.amount)} />)}
            <Row label="Auszahlungsbetrag" value={formatEuro(r.net.payout)} strong />
            <div className="my-3 border-t" />
            <Row label="SV-Arbeitgeberanteil" value={formatEuro(r.employer.svEmployer)} />
            <Row label="Umlage U1 / U2" value={`${formatEuro(r.employer.u1)} / ${formatEuro(r.employer.u2)}`} />
            <Row label="Insolvenzgeldumlage" value={formatEuro(r.employer.insolvency)} />
            {r.employer.flatTaxMinijob > 0 && <Row label="Pauschsteuer Minijob" value={formatEuro(r.employer.flatTaxMinijob)} />}
            {(r.employer.flatTaxShortTerm ?? 0) > 0 && <Row label="Pauschsteuer kurzfristig (25 %)" value={formatEuro(r.employer.flatTaxShortTerm)} />}
            {r.employer.flatTaxOther > 0 && <Row label="Pauschale LSt/Soli/KiSt" value={formatEuro(r.employer.flatTaxOther + r.employer.flatSoli + r.employer.flatChurchTax)} />}
            <Row label="Gesamtkosten Arbeitgeber" value={formatEuro(r.employer.totalCost)} strong />
          </CardContent>
        </Card>
      </div>

      {r.explanation.length > 0 && (
        <Card>
          <CardHeader><CardTitle>Rechenweg</CardTitle><CardDescription>Nachvollziehbare Einzelschritte der Berechnung (Engine {r.engineVersion}).</CardDescription></CardHeader>
          <CardContent><ul className="list-disc space-y-1 pl-5 text-sm">{r.explanation.map((e, i) => <li key={i}>{e}</li>)}</ul></CardContent>
        </Card>
      )}

      <Card>
        <CardHeader><CardTitle>Jahreswerte inkl. dieser Abrechnung</CardTitle></CardHeader>
        <CardContent className="grid gap-x-8 sm:grid-cols-3">
          <Row label="Gesamt-Brutto" value={formatEuro(r.ytdAfter.grossTotal)} />
          <Row label="Lohnsteuer" value={formatEuro(r.ytdAfter.incomeTax)} />
          <Row label="Soli / KiSt" value={`${formatEuro(r.ytdAfter.solidarity)} / ${formatEuro(r.ytdAfter.churchTax)}`} />
          <Row label="SV-Beiträge AN" value={formatEuro(r.ytdAfter.svEmployee)} />
          <Row label="SV-Beiträge AG" value={formatEuro(r.ytdAfter.svEmployer)} />
          <Row label="Auszahlung" value={formatEuro(r.ytdAfter.payout)} />
          <Row label="SV-Tage" value={r.ytdAfter.svDays} />
          <Row label="Monate" value={r.ytdAfter.months} />
          {!r.ytdAfter.complete && <p className="text-xs text-warning sm:col-span-3">Vorwerte unvollständig (nicht alle Vormonate in diesem Programm abgerechnet).</p>}
        </CardContent>
      </Card>
    </div>
  );
}
