import { DatabaseBackup, Download, ShieldCheck, AlertTriangle } from "lucide-react";
import { requirePagePermission, can } from "@/lib/auth/guard";
import { env } from "@/lib/env";
import { PageHeader } from "@/components/page-header";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ActionButton } from "@/components/forms";
import { listBackups } from "@/server/backup/backup";
import { formatDateTime } from "@/lib/utils";
import { PACKAGE_PASSWORD_MIN } from "@/server/services/package";
import { createBackupAction, verifyBackupAction } from "./actions";
import { CreatePackage, RestorePackage } from "./package-card";

export const metadata = { title: "Datensicherung" };

/** Alter eines Backups in Stunden (außerhalb der Komponente, da zeitabhängig). */
function ageInHours(iso: string): number {
  return (Date.now() - new Date(iso).getTime()) / 3600_000;
}

export default async function BackupsPage() {
  const user = await requirePagePermission("backups.manage");
  const list = await listBackups(env().BACKUP_DIR);
  const keyConfigured = !!process.env.BACKUP_ENCRYPTION_KEY;
  const latest = list[0];
  const ageHours = latest ? ageInHours(latest.createdAt) : null;
  return (
    <>
      <PageHeader title="Datensicherung" description="Die Datenbank wird täglich automatisch und verschlüsselt gesichert." />
      {!keyConfigured && (
        <Alert variant="destructive" className="mb-6"><AlertTriangle /><div><AlertTitle>Kein Backup-Schlüssel konfiguriert</AlertTitle><AlertDescription>BACKUP_ENCRYPTION_KEY fehlt in der Umgebung.</AlertDescription></div></Alert>
      )}
      {ageHours !== null && ageHours > 36 && (
        <Alert variant="warning" className="mb-6"><AlertTriangle /><AlertDescription className="text-foreground">Das letzte Backup ist älter als 36 Stunden. Bitte den Backup-Dienst prüfen.</AlertDescription></Alert>
      )}
      <div className="grid items-start gap-6 lg:grid-cols-2">
        {can(user, "data.export") && <CreatePackage minLength={PACKAGE_PASSWORD_MIN} />}
        <RestorePackage />
      </div>
      <div className="mb-3 mt-8 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">Datenbanksicherungen</h2>
          <p className="max-w-3xl text-sm text-muted-foreground">Jede Nacht um 02:30 Uhr, sonntags mit Wiederherstellungstest. Den gesamten Stand spielen Sie mit restore.bat zurück; vorher wird automatisch gesichert. Dafür ist der Schlüssel BACKUP_ENCRYPTION_KEY aus der Datei .env nötig – bitte getrennt aufbewahren.</p>
        </div>
        {keyConfigured && <ActionButton action={createBackupAction} size="default"><DatabaseBackup /> Jetzt sichern</ActionButton>}
      </div>
      <Card className="overflow-hidden">
        <Table className="stack-table">
          <TableHeader><TableRow><TableHead>Datei</TableHead><TableHead>Erstellt</TableHead><TableHead>Art</TableHead><TableHead className="text-right">Größe</TableHead><TableHead className="text-right">Datensätze</TableHead><TableHead>Wiederherstellungstest</TableHead><TableHead /></TableRow></TableHeader>
          <TableBody>
            {list.length === 0 && <TableRow><TableCell colSpan={7} className="text-muted-foreground">Noch keine Backups vorhanden.</TableCell></TableRow>}
            {list.map((b) => (
              <TableRow key={b.file}>
                <TableCell className="stack-full max-w-56 whitespace-normal break-all font-mono text-xs">{b.file}</TableCell>
                <TableCell data-label="Erstellt">{formatDateTime(b.createdAt)}</TableCell>
                <TableCell><Badge variant="secondary">{b.kind}</Badge></TableCell>
                <TableCell data-label="Größe" className="text-right tabular">{(b.sizeBytes / 1024).toFixed(0)} KB</TableCell>
                <TableCell data-label="Datensätze" className="text-right tabular">{Object.values(b.tableCounts ?? {}).reduce((a, c) => a + c, 0)}</TableCell>
                <TableCell>
                  {b.verifyResult ? (
                    <Badge variant={b.verifyResult.ok ? "success" : "destructive"}>{b.verifyResult.ok ? "erfolgreich" : "fehlgeschlagen"} · {formatDateTime(b.verifiedAt)}</Badge>
                  ) : <span className="text-xs text-muted-foreground">nicht getestet</span>}
                </TableCell>
                <TableCell className="whitespace-nowrap text-right">
                  <ActionButton action={verifyBackupAction.bind(null, b.file)} variant="ghost"><ShieldCheck /> Testen</ActionButton>
                  <Button variant="ghost" size="sm" asChild><a href={`/api/backups/${encodeURIComponent(b.file)}`} aria-label={`${b.file} herunterladen`} title="Herunterladen"><Download /></a></Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Card>
    </>
  );
}
