import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Download, Trash2 } from "lucide-react";
import { requirePagePermission } from "@/lib/auth/guard";
import { PageHeader, DataRow } from "@/components/page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ActionButton } from "@/components/forms";
import { getImportView, type ImportView } from "@/server/services/imports";
import { UserError } from "@/server/action";
import { EMPLOYEE_CSV_COLUMNS } from "@/lib/import/employee-csv";
import { INSURER_CSV_COLUMNS } from "@/lib/import/insurer-csv";
import { formatDateTime } from "@/lib/utils";
import { ImportStatusBadge, KIND_TITLES } from "../labels";
import { deleteImportFileAction } from "../actions";
import { ImportPreview, type PreviewProps, type PreviewRow } from "./preview";

export const metadata = { title: "Import prüfen" };

const ITEM_BADGE: Record<string, React.ReactNode> = {
  CREATED: <Badge variant="success">Angelegt</Badge>,
  UPDATED: <Badge>Geändert</Badge>,
  SKIPPED: <Badge variant="secondary">Übersprungen</Badge>,
  ERROR: <Badge variant="destructive">Fehler</Badge>,
};

function previewProps(view: ImportView): PreviewProps {
  const { run, preview } = view;
  const p = preview!;
  const drafts = new Map(p.draft.rows.map((r) => [r.line, r]));
  const base = (line: number) => {
    const d = drafts.get(line);
    return { include: d?.include ?? false, confirmed: d?.confirmed ?? false, values: d?.values ?? {}, hints: d?.hints ?? null };
  };
  const rows: PreviewRow[] = p.kind === "EMPLOYEES"
    ? p.plan.rows.map((r) => ({
        line: r.line, action: r.action, label: r.label, errors: r.errors, warnings: r.warnings, needsConfirmation: r.needsConfirmation, ...base(r.line),
        changes: r.changedFields.map((c) => ({ header: c.header, from: c.from, to: c.to })), defaults: r.defaults,
      }))
    : p.plan.rows.map((r) => ({
        line: r.line, action: r.action, label: r.label, errors: r.errors, warnings: r.warnings, needsConfirmation: false, ...base(r.line),
        changes: r.action === "update" ? r.changedFields.map((c) => ({ header: c.header, from: c.from, to: c.to })) : [], defaults: [],
      }));
  const columns = (p.kind === "EMPLOYEES" ? EMPLOYEE_CSV_COLUMNS : INSURER_CSV_COLUMNS).map((c) => ({ id: c.id, header: c.header, help: c.help }));
  return {
    runId: run.id, kind: p.kind, isPdf: run.format === "PDF", fingerprint: p.fingerprint, columns, rows,
    fileErrors: p.plan.fileErrors, notes: p.draft.notes, ignoredColumns: p.draft.ignoredColumns, validFrom: p.draft.validFrom, updateInsuredRates: p.draft.updateInsuredRates,
    affected: p.kind === "INSURERS" ? p.affected : [], newInsurers: p.kind === "EMPLOYEES" ? p.plan.newInsurers.map((i) => i.name) : [],
  };
}

export default async function ImportDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePagePermission("data.import");
  const { id } = await params;
  let view: ImportView;
  try {
    view = await getImportView(user, id);
  } catch (e) {
    if (e instanceof UserError) notFound();
    throw e;
  }
  const { run, items } = view;
  const changes = (value: unknown) => (Array.isArray(value) ? (value as { feld: string; alt: unknown; neu: unknown }[]) : []);
  const messages = (value: unknown) => (Array.isArray(value) ? (value as string[]) : []);

  return (
    <>
      <Link href="/datenimport" className="mb-2 inline-flex min-h-10 items-center gap-1 text-sm text-muted-foreground hover:text-foreground pointer-coarse:min-h-11"><ArrowLeft className="size-4" /> Datenimport</Link>
      <PageHeader
        title={run.filename}
        description={<span className="flex flex-wrap items-center gap-2">{KIND_TITLES[run.kind]} · {run.format}{run.ocrUsed ? " · Texterkennung (OCR)" : ""} · eingelesen {formatDateTime(run.createdAt)} von {run.createdByName} <ImportStatusBadge status={run.status} /></span>}
        actions={run.documentId ? (
          <>
            <Button variant="outline" size="sm" asChild><a href={`/api/datenimport/${run.id}/datei`}><Download /> Originaldatei</a></Button>
            {run.status !== "PREVIEW" && user.roleKey === "ADMIN" && (
              <ActionButton action={deleteImportFileAction.bind(null, run.id)} variant="ghost" confirmMessage="Die gespeicherte Importdatei endgültig löschen? Der Eintrag in der Historie bleibt erhalten."><Trash2 /> Datei löschen</ActionButton>
            )}
          </>
        ) : undefined}
      />

      {view.preview ? (
        <ImportPreview {...previewProps(view)} />
      ) : (
        <div className="grid gap-4">
          <Card>
            <CardContent className="pt-6">
              <dl>
                {run.status === "APPLIED" ? (
                  <>
                    <DataRow label="Freigegeben von" value={`${run.approvedByName} am ${formatDateTime(run.approvedAt)}`} />
                    <DataRow label="Ergebnis" value={`${run.createdCount} angelegt · ${run.updatedCount} geändert · ${run.skippedCount} übersprungen · ${run.errorCount} mit Fehlern`} />
                  </>
                ) : (
                  <DataRow label="Status" value="Verworfen – es wurde nichts gespeichert." />
                )}
                <DataRow label="Originaldatei" value={run.documentId ? "gespeichert (verschlüsselt)" : "gelöscht"} />
                <DataRow label="Prüfsumme (SHA-256)" value={<span className="break-all font-mono text-xs">{run.sha256}</span>} />
                {messages(run.notes).length > 0 && <DataRow label="Hinweise" value={messages(run.notes).join(" ")} />}
              </dl>
            </CardContent>
          </Card>
          {items.length > 0 && (
            <Card>
              <CardHeader><CardTitle>Datensätze</CardTitle></CardHeader>
              <Table>
                <TableHeader><TableRow><TableHead>Zeile</TableHead><TableHead>Datensatz</TableHead><TableHead>Ergebnis</TableHead><TableHead>Änderungen und Hinweise</TableHead></TableRow></TableHeader>
                <TableBody>
                  {items.map((i) => (
                    <TableRow key={i.id}>
                      <TableCell className="tabular">{i.line || "–"}</TableCell>
                      <TableCell>
                        {i.entityType === "Employee" && i.entityId
                          ? <Link href={`/mitarbeiter/${i.entityId}`} className="text-primary underline-offset-4 hover:underline">{i.label}</Link>
                          : i.label}
                        <div className="text-xs text-muted-foreground">{i.entityType === "Employee" ? "Mitarbeiter" : "Krankenkasse"}</div>
                      </TableCell>
                      <TableCell>{ITEM_BADGE[i.action]}</TableCell>
                      <TableCell className="min-w-64 text-sm">
                        {changes(i.changes).map((c) => <div key={c.feld}><span className="font-medium">{c.feld}:</span> {String(c.alt ?? "") || "–"} → {String(c.neu ?? "") || "–"}</div>)}
                        {messages(i.messages).map((m) => <div key={m} className="text-muted-foreground">{m}</div>)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              <CardContent />
            </Card>
          )}
        </div>
      )}
    </>
  );
}
