import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ActionButton } from "@/components/forms";
import { RETENTION_YEARS, retentionCandidates, retentionInfo } from "@/server/services/retention";
import { resetPreview } from "@/server/services/deletion";
import { ARCHIVE_PASSWORD_MIN, ARCHIVE_VALID_HOURS, archivedIds } from "@/server/services/archive";
import type { CurrentUser } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";
import { formatDate, formatDateTime } from "@/lib/utils";
import { purgeEmployeeAction } from "./retention-actions";
import { ArchiveForm, PurgeForm, ResetDialog } from "./data-deletion";

export async function RetentionCard({ user }: { user: CurrentUser }) {
  if (user.roleKey !== "ADMIN") {
    return <Card><CardContent className="pt-6"><p className="text-sm text-muted-foreground">Löschen, Archivieren und Zurücksetzen ist Administratoren vorbehalten.</p></CardContent></Card>;
  }
  const [candidates, retention, preview, exports] = await Promise.all([
    retentionCandidates(),
    retentionInfo(),
    resetPreview(user),
    prisma.archiveExport.findMany({ orderBy: { createdAt: "desc" }, take: 5 }),
  ]);
  const boundIds = [...retention].filter(([, r]) => r.bound).map(([id]) => id);
  const [employees, covered] = await Promise.all([
    prisma.employee.findMany({ where: { id: { in: boundIds } }, select: { id: true, personnelNumber: true, firstName: true, lastName: true, exitDate: true }, orderBy: [{ lastName: "asc" }, { firstName: "asc" }] }),
    archivedIds(boundIds),
  ]);
  const bound = employees.map((e) => ({
    id: e.id, label: `${e.lastName}, ${e.firstName} (${e.personnelNumber})`, payslips: retention.get(e.id)!.payslips,
    deletableFrom: retention.get(e.id)!.deletableFrom, exit: e.exitDate ? formatDate(e.exitDate) : null, archived: covered.has(e.id),
  }));

  return (
    <div className="grid gap-6">
      <Card>
        <CardHeader>
          <CardTitle>So wird gelöscht</CardTitle>
          <CardDescription>
            Einzelne Mitarbeiter löschen Sie in der Personalakte, Krankenkassen im Reiter „Krankenkassen“. Abgeschlossene Abrechnungen
            unterliegen der Aufbewahrungspflicht (§ 147 AO, § 41 EStG, § 28f SGB IV): Das Programm bewahrt sie {RETENTION_YEARS} volle
            Kalenderjahre nach dem Jahr der letzten Abrechnung bzw. des Austritts auf. Vorher lassen sie sich nur über das
            Aufbewahrungsarchiv und die anschließende Bereinigung entfernen.
          </CardDescription>
        </CardHeader>
        {candidates.length === 0 ? (
          <CardContent><p className="text-sm text-muted-foreground">Derzeit ist bei keiner Personalakte die Aufbewahrungsfrist abgelaufen.</p></CardContent>
        ) : (
          <Table>
            <TableHeader><TableRow><TableHead>Pers.-Nr.</TableHead><TableHead>Name</TableHead><TableHead>Austritt</TableHead><TableHead>Letztes Jahr</TableHead><TableHead /></TableRow></TableHeader>
            <TableBody>
              {candidates.map((c) => (
                <TableRow key={c.id}>
                  <TableCell>{c.personnelNumber}</TableCell>
                  <TableCell>{c.lastName}, {c.firstName}</TableCell>
                  <TableCell>{formatDate(c.exitDate)}</TableCell>
                  <TableCell>{c.lastYear}</TableCell>
                  <TableCell className="text-right">
                    <ActionButton action={purgeEmployeeAction.bind(null, c.id)} variant="destructive" confirmMessage={`Frist abgelaufen: Personalakte ${c.lastName}, ${c.firstName} mit allen Abrechnungen, Steuer-, SV- und Bankdaten, Dokumenten und Importdateien endgültig löschen? Dies kann nicht rückgängig gemacht werden (Backups ausgenommen).`}>Endgültig löschen</ActionButton>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
        <CardContent />
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>1. Aufbewahrungsarchiv exportieren</CardTitle>
          <CardDescription>
            Passwortgeschützte ZIP-Datei (AES-256) mit Personalakten, allen Abrechnungen (PDF und Rechenweg), Lohnkonten und Prüfsummen.
            Zum Öffnen unter Windows wird 7-Zip benötigt. Bewahren Sie Datei und Passwort sicher und getrennt voneinander auf.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4">
          <ArchiveForm minLength={ARCHIVE_PASSWORD_MIN} available={retention.size} />
          {exports.length > 0 && (
            <ul className="grid gap-1 text-xs text-muted-foreground">
              {exports.map((x) => <li key={x.id} className="break-all">{formatDateTime(x.createdAt)} · {x.createdByName} · {x.employeeIds.length} Mitarbeiter, {x.payslipCount} Abrechnungen · SHA-256 {x.sha256}</li>)}
            </ul>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>2. Bereinigung nach Archivierung</CardTitle>
          <CardDescription>
            Entfernt aufbewahrungspflichtige Unterlagen aus dem Programm. Nur möglich, wenn innerhalb der letzten {ARCHIVE_VALID_HOURS} Stunden
            ein Archiv mit diesen Mitarbeitern erstellt wurde – die Aufbewahrungspflicht müssen Sie dann mit dem Archiv erfüllen.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <PurgeForm employees={bound} />
        </CardContent>
      </Card>

      <Card className="border-destructive/40">
        <CardHeader>
          <CardTitle className="text-destructive">Gefahrenbereich: System vollständig zurücksetzen</CardTitle>
          <CardDescription>
            Löscht Mitarbeiter, Abrechnungen, Krankenkassen, Importdateien, Dokumente, Firmendaten, eigene Lohnarten und das Protokoll. Ihr
            Zugang, die Rollen, die Sicherheitseinstellungen sowie die mitgelieferten Lohnarten und Jahresparameter bleiben erhalten.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <ResetDialog preview={preview} />
        </CardContent>
      </Card>
    </div>
  );
}
