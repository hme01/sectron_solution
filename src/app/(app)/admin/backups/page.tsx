import { DatabaseBackup, Download, ShieldCheck, AlertTriangle } from "lucide-react";
import { requirePagePermission } from "@/lib/auth/guard";
import { env } from "@/lib/env";
import { PageHeader } from "@/components/page-header";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ActionButton } from "@/components/forms";
import { listBackups } from "@/server/backup/backup";
import { formatDateTime } from "@/lib/utils";
import { createBackupAction, verifyBackupAction } from "./actions";

export const metadata = { title: "Backups" };

/** Alter eines Backups in Stunden (außerhalb der Komponente, da zeitabhängig). */
function ageInHours(iso: string): number {
  return (Date.now() - new Date(iso).getTime()) / 3600_000;
}

export default async function BackupsPage() {
  await requirePagePermission("backups.manage");
  const list = await listBackups(env().BACKUP_DIR);
  const keyConfigured = !!process.env.BACKUP_ENCRYPTION_KEY;
  const latest = list[0];
  const ageHours = latest ? ageInHours(latest.createdAt) : null;
  return (
    <>
      <PageHeader
        title="Backups"
        description="Verschlüsselte Datenbanksicherungen (AES-256-GCM), getrennt von der laufenden Datenbank gespeichert."
        actions={keyConfigured && <ActionButton action={createBackupAction} variant="default" size="default"><DatabaseBackup /> Backup jetzt erstellen</ActionButton>}
      />
      {!keyConfigured && (
        <Alert variant="destructive" className="mb-6"><AlertTriangle /><div><AlertTitle>Kein Backup-Schlüssel konfiguriert</AlertTitle><AlertDescription>BACKUP_ENCRYPTION_KEY fehlt in der Umgebung.</AlertDescription></div></Alert>
      )}
      {ageHours !== null && ageHours > 36 && (
        <Alert variant="warning" className="mb-6"><AlertTriangle /><AlertDescription className="text-foreground">Das letzte Backup ist älter als 36 Stunden. Bitte den Backup-Dienst prüfen.</AlertDescription></Alert>
      )}
      <div className="mb-6 grid gap-4 md:grid-cols-3">
        <Card><CardHeader><CardTitle>Automatisch</CardTitle><CardDescription>Täglich durch den Backup-Dienst (Standard 02:30 Uhr), sonntags mit Wiederherstellungstest.</CardDescription></CardHeader></Card>
        <Card><CardHeader><CardTitle>Wiederherstellung</CardTitle><CardDescription>Über restore.bat (Windows) bzw. scripts/server/restore.sh – erstellt vorher ein Sicherheits-Backup.</CardDescription></CardHeader></Card>
        <Card><CardHeader><CardTitle>Schlüssel sichern!</CardTitle><CardDescription>Ohne BACKUP_ENCRYPTION_KEY ist keine Wiederherstellung möglich. Schlüssel getrennt (z. B. Passwort-Safe) aufbewahren.</CardDescription></CardHeader></Card>
      </div>
      <Card>
        <Table>
          <TableHeader><TableRow><TableHead>Datei</TableHead><TableHead>Erstellt</TableHead><TableHead>Art</TableHead><TableHead className="text-right">Größe</TableHead><TableHead className="text-right">Datensätze</TableHead><TableHead>Wiederherstellungstest</TableHead><TableHead /></TableRow></TableHeader>
          <TableBody>
            {list.length === 0 && <TableRow><TableCell colSpan={7} className="text-muted-foreground">Noch keine Backups vorhanden.</TableCell></TableRow>}
            {list.map((b) => (
              <TableRow key={b.file}>
                <TableCell className="max-w-56 whitespace-normal break-all font-mono text-xs">{b.file}</TableCell>
                <TableCell>{formatDateTime(b.createdAt)}</TableCell>
                <TableCell><Badge variant="secondary">{b.kind}</Badge></TableCell>
                <TableCell className="text-right tabular">{(b.sizeBytes / 1024).toFixed(0)} KB</TableCell>
                <TableCell className="text-right tabular">{Object.values(b.tableCounts ?? {}).reduce((a, c) => a + c, 0)}</TableCell>
                <TableCell>
                  {b.verifyResult ? (
                    <Badge variant={b.verifyResult.ok ? "success" : "destructive"}>{b.verifyResult.ok ? "erfolgreich" : "fehlgeschlagen"} · {formatDateTime(b.verifiedAt)}</Badge>
                  ) : <span className="text-xs text-muted-foreground">nicht getestet</span>}
                </TableCell>
                <TableCell className="whitespace-nowrap text-right">
                  <ActionButton action={verifyBackupAction.bind(null, b.file)} variant="ghost"><ShieldCheck /> Testen</ActionButton>
                  <Button variant="ghost" size="sm" asChild><a href={`/api/backups/${encodeURIComponent(b.file)}`}><Download /></a></Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        <CardContent />
      </Card>
    </>
  );
}
