import Link from "next/link";
import { Building2, Download, FileSpreadsheet, FileText, ShieldCheck, Users } from "lucide-react";
import { can, requirePagePermission } from "@/lib/auth/guard";
import { PageHeader } from "@/components/page-header";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { canImport, listImports } from "@/server/services/imports";
import { formatDateTime } from "@/lib/utils";
import { UploadCard } from "./upload-card";
import { ImportStatusBadge, KIND_TITLES } from "./labels";

export const metadata = { title: "Datenimport" };

const CSV_ACCEPT = ".csv,.txt,text/csv";
const PDF_ACCEPT = ".pdf,application/pdf";

function TemplateLink({ art, children }: { art: string; children: React.ReactNode }) {
  return (
    <a href={`/api/datenimport/vorlage?art=${art}`} className="inline-flex min-h-9 items-center gap-1.5 text-primary underline-offset-4 hover:underline">
      <Download className="size-4" />{children}
    </a>
  );
}

export default async function ImportPage() {
  const user = await requirePagePermission("data.import");
  const employees = canImport(user, "EMPLOYEES");
  const insurers = canImport(user, "INSURERS");
  const runs = await listImports(user);

  return (
    <>
      <PageHeader title="Datenimport" description="Stammdaten aus CSV- und PDF-Dateien einlesen, prüfen und erst nach Ihrer Freigabe speichern." />

      <Alert variant="info" className="mb-6">
        <ShieldCheck />
        <AlertDescription className="text-foreground">
          Beim Einlesen wird noch nichts geändert: Sie sehen zuerst eine Vorschau mit allen erkannten Werten, fehlenden und unklaren Angaben und
          möglichen Dubletten. Die Dateien werden verschlüsselt auf Ihrem Rechner gespeichert – es werden keine Daten an fremde Dienste übertragen.
        </AlertDescription>
      </Alert>

      <div className="grid gap-4 md:grid-cols-2">
        {employees && (
          <UploadCard id="mitarbeiter" title="Mitarbeiter-Stammdaten importieren" icon={<Users />} kind="EMPLOYEES" format={null} accept={`${CSV_ACCEPT},${PDF_ACCEPT}`}
            description="Ausgefüllter Stammdatenfragebogen (PDF, auch eingescannt) oder CSV-Liste mit einem Mitarbeiter je Zeile.">
            <TemplateLink art="fragebogen">Fragebogen (PDF, ausfüllbar)</TemplateLink>
            <TemplateLink art="mitarbeiter">CSV-Vorlage</TemplateLink>
          </UploadCard>
        )}
        {insurers && (
          <UploadCard id="krankenkassen" title="Krankenkassendaten importieren" icon={<Building2 />} kind="INSURERS" format={null} accept={`${CSV_ACCEPT},${PDF_ACCEPT}`}
            description="Beitragssätze, Zusatzbeitrag, Umlagen und Gültigkeit aus Schreiben der Kassen (PDF) oder CSV-Liste.">
            <TemplateLink art="krankenkassen">CSV-Vorlage</TemplateLink>
          </UploadCard>
        )}
        <UploadCard id="csv" title="CSV-Dateien importieren" icon={<FileSpreadsheet />} kind={null} format="CSV" accept={CSV_ACCEPT}
          description="Die Art der Daten (Mitarbeiter oder Krankenkassen) wird an den Spaltenüberschriften erkannt." />
        <UploadCard id="pdf" title="PDF-Dateien importieren" icon={<FileText />} kind={null} format="PDF" accept={PDF_ACCEPT}
          description="Die Art des Dokuments wird erkannt. Eingescannte Seiten werden per Texterkennung (OCR) gelesen." />
      </div>

      <Card className="mt-6">
        <CardHeader>
          <CardTitle>Importhistorie</CardTitle>
          <CardDescription>Wann welche Datei importiert wurde, was angelegt oder geändert wurde und wer den Import freigegeben hat.</CardDescription>
        </CardHeader>
        {runs.length === 0 ? (
          <CardContent><p className="text-sm text-muted-foreground">Noch keine Importe.</p></CardContent>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Datei und Art</TableHead><TableHead>Status</TableHead><TableHead>Ergebnis</TableHead><TableHead>Freigegeben von</TableHead><TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {runs.map((r) => (
                <TableRow key={r.id}>
                  <TableCell className="min-w-48 max-w-72 break-words">
                    <span className="font-medium">{r.filename}</span>
                    <div className="text-xs text-muted-foreground">{KIND_TITLES[r.kind]} · {r.format}{r.ocrUsed ? " · OCR" : ""}</div>
                    <div className="text-xs text-muted-foreground">{formatDateTime(r.createdAt)} · {r.createdByName}</div>
                  </TableCell>
                  <TableCell><ImportStatusBadge status={r.status} /></TableCell>
                  <TableCell className="tabular text-sm">
                    {r.status === "APPLIED" ? (
                      <>
                        {r.createdCount} angelegt · {r.updatedCount} geändert
                        <div className={r.errorCount ? "text-xs text-destructive" : "text-xs text-muted-foreground"}>{r.skippedCount} übersprungen · {r.errorCount} mit Fehlern</div>
                      </>
                    ) : "–"}
                  </TableCell>
                  <TableCell className="text-sm">{r.approvedByName ?? "–"}{r.approvedAt && <div className="text-xs text-muted-foreground">{formatDateTime(r.approvedAt)}</div>}</TableCell>
                  <TableCell className="text-right">
                    {canImport(user, r.kind as "EMPLOYEES" | "INSURERS") && (
                      <Button variant={r.status === "PREVIEW" ? "default" : "ghost"} size="sm" asChild><Link href={`/datenimport/${r.id}`}>{r.status === "PREVIEW" ? "Prüfen" : "Details"}</Link></Button>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
        <CardContent />
      </Card>
      {!can(user, "settings.manage") && <p className="mt-3 text-xs text-muted-foreground">Krankenkassendaten darf nur importieren, wer die Einstellungen verwalten darf.</p>}
    </>
  );
}
