import { Banknote, Download } from "lucide-react";
import type { CurrentUser } from "@/lib/auth/guard";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { sepaPreview } from "@/server/services/sepa";
import { formatEuro } from "@/lib/utils";

function nextBusinessDay(): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + 1);
  while (d.getUTCDay() === 0 || d.getUTCDay() === 6) d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

/** Vorschau und Download der SEPA-Überweisungsdatei für die Auszahlungen des Monats. */
export async function SepaCard({ user, year, month }: { user: CurrentUser; year: number; month: number }) {
  const { rows, total, companyReady } = await sepaPreview(user, year, month);
  const included = rows.filter((r) => r.included);
  return (
    <Card className="mt-6">
      <CardHeader>
        <CardTitle className="flex items-center gap-2"><Banknote className="size-5" /> Überweisungen (SEPA)</CardTitle>
        <CardDescription>
          SEPA-Datei (pain.001.001.09, Kategorie „SALA“ für Lohn/Gehalt) für alle <strong>abgeschlossenen</strong> Abrechnungen dieses Monats –
          zum Import ins Online-Banking. Es wird die aktuelle Bankverbindung der Mitarbeiter verwendet.
        </CardDescription>
      </CardHeader>
      {rows.length === 0 ? (
        <CardContent><p className="text-sm text-muted-foreground">Noch keine abgeschlossenen Abrechnungen in diesem Monat.</p></CardContent>
      ) : (
        <>
          <Table>
            <TableHeader><TableRow><TableHead>Pers.-Nr.</TableHead><TableHead>Empfänger</TableHead><TableHead>IBAN</TableHead><TableHead className="text-right">Betrag</TableHead><TableHead>Hinweis</TableHead></TableRow></TableHeader>
            <TableBody>
              {rows.map((r) => (
                <TableRow key={r.payslipId} className={r.included ? undefined : "text-muted-foreground"}>
                  <TableCell className="tabular">{r.personnelNumber}</TableCell>
                  <TableCell>{r.name}</TableCell>
                  <TableCell className="font-mono text-xs">{r.ibanMasked}</TableCell>
                  <TableCell className="text-right tabular">{formatEuro(r.amount)}</TableCell>
                  <TableCell className={r.reason ? "text-destructive" : "text-success"}>{r.reason ?? "wird überwiesen"}</TableCell>
                </TableRow>
              ))}
            </TableBody>
            <TableFooter>
              <TableRow><TableCell colSpan={3}>{included.length} Überweisung(en)</TableCell><TableCell className="text-right tabular">{formatEuro(total)}</TableCell><TableCell /></TableRow>
            </TableFooter>
          </Table>
          <CardContent className="pt-4">
            {!companyReady ? (
              <p className="text-sm text-destructive">Bitte zuerst eine gültige Firmen-IBAN unter „Firma“ hinterlegen.</p>
            ) : included.length > 0 ? (
              <form action="/api/sepa" method="get" className="flex flex-wrap items-end gap-3">
                <input type="hidden" name="jahr" value={year} />
                <input type="hidden" name="monat" value={month} />
                <div className="grid gap-1.5">
                  <label htmlFor="datum" className="text-sm font-medium">Ausführungsdatum</label>
                  <Input id="datum" name="datum" type="date" defaultValue={nextBusinessDay()} className="w-44" required />
                </div>
                <Button type="submit"><Download /> SEPA-Datei herunterladen</Button>
              </form>
            ) : null}
          </CardContent>
        </>
      )}
    </Card>
  );
}
