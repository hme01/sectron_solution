import Link from "next/link";
import { notFound } from "next/navigation";
import { AlertCircle, ArrowLeft, ExternalLink, Info, RotateCcw, Undo2 } from "lucide-react";
import { requirePagePermission, can } from "@/lib/auth/guard";
import { PageHeader } from "@/components/page-header";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ActionButton } from "@/components/forms";
import { ConfirmButton } from "@/components/delete-dialog";
import { RunBadge } from "@/components/status-badges";
import type { RowState } from "@/lib/records/imports";
import { cn, formatDateTime } from "@/lib/utils";
import { getRun } from "@/server/services/imports";
import { deleteRecordsAction } from "../../record-actions";
import { closeImportAction, reopenImportAction, revertImportAction } from "../actions";
import { ApplyButton, RunOptions, RunRows, type RowData } from "./run-rows";

export const metadata = { title: "Import prüfen" };
const FORMAT = { CSV: "CSV", XLSX: "Excel", PDF: "PDF", JSON: "JSON", BILD: "Bild" } as const;
const STATE_LABEL: [RowState, string][] = [["fehler", "Fehler"], ["pruefen", "bitte prüfen"], ["neu", "neu"], ["geaendert", "ändert Angaben"], ["unveraendert", "unverändert"], ["uebernommen", "übernommen"]];
const PAGE = 50;

export default async function RunPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ zeigen?: string; seite?: string }> }) {
  const user = await requirePagePermission("data.import");
  const { id } = await params, sp = await searchParams, data = await getRun(user, id);
  if (!data) notFound();
  const { run, view, label, document, hasFile, people, insurers } = data;
  const done = ["UEBERNOMMEN", "VERWORFEN", "FEHLERHAFT"].includes(run.status), filter = STATE_LABEL.find(([k]) => k === sp.zeigen)?.[0] ?? "";
  const rows = view.rows.filter((r) => !filter || r.state === filter), pages = Math.max(1, Math.ceil(rows.length / PAGE)), page = Math.min(pages, Math.max(1, Number(sp.seite) || 1));
  const ready = view.rows.filter((r) => r.ready && r.row.include).length, same = view.rows.some((r) => r.state === "unveraendert" && r.row.include);
  const applied = run.rows.some((r) => r.result && r.result.action !== "unverändert"), canTake = !done && (ready > 0 || (same && !view.counts.fehler && !view.counts.pruefen));
  const changesOld = view.rows.some((r) => r.existingId && r.fields.some((f) => ["neu", "geaendert", "widerspruch", "pruefen"].includes(f.state)));
  const known = new Set([...people, ...insurers].map((x) => x.id)), href = (q: Record<string, string>) => { const s = new URLSearchParams(Object.entries(q).filter(([, v]) => v)).toString(); return `/datenimport/${id}${s ? `?${s}` : ""}`; };
  // Nur was die Anzeige braucht – der gespeicherte Vorzustand (`before`) bleibt auf dem Server
  const items: RowData[] = rows.slice((page - 1) * PAGE, page * PAGE).map(({ row, ...r }) => ({
    ...r, line: row.line, include: row.include, target: row.target === undefined ? "auto" : row.target ?? "neu",
    result: row.result ? { action: row.result.action, entityId: row.result.entityId, exists: known.has(row.result.entityId), fields: row.result.fields, reverted: !!row.result.reverted } : null,
  }));
  const apply = canTake && <ApplyButton id={id} ready={ready} />;

  return (
    <>
      <Link href="/datenimport" className="mb-2 inline-flex min-h-10 items-center gap-1 text-sm text-muted-foreground hover:text-foreground pointer-coarse:min-h-11"><ArrowLeft className="size-4" /> Alle Importe</Link>
      <PageHeader
        title={label}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <RunBadge status={run.status} />
            <span>{FORMAT[run.format]}{run.ocr ? ", eingescannt" : ""} · eingelesen am {formatDateTime(run.at)} von {run.user}{run.status !== "FEHLERHAFT" && ` · ${run.counts.recognized} erkannt${run.counts.created ? `, ${run.counts.created} neu angelegt` : ""}${run.counts.updated ? `, ${run.counts.updated} aktualisiert` : ""}`}</span>
          </span>
        }
        actions={
          <>
            {hasFile && <Button variant="outline" asChild><a href={`/api/datenimport/${id}/datei`} target="_blank" rel="noopener"><ExternalLink /> Original öffnen</a></Button>}
            {applied && can(user, "records.delete") && (
              <ConfirmButton size="default" title="Übernahme rückgängig machen?" text="Neu angelegte Datensätze kommen in den Papierkorb, geänderte erhalten ihren vorherigen Stand. Inzwischen bearbeitete oder abgerechnete Datensätze bleiben unverändert." confirm="Rückgängig machen" destructive={false} action={revertImportAction.bind(null, id)}><Undo2 /> Übernahme rückgängig</ConfirmButton>
            )}
            {run.status === "VERWORFEN" && <ActionButton size="default" action={reopenImportAction.bind(null, id)}><RotateCcw /> Wieder öffnen</ActionButton>}
            {!done && <ConfirmButton size="default" title={applied ? "Offene Datensätze verwerfen?" : "Import abbrechen?"} text={applied ? "Bereits übernommene Datensätze bleiben erhalten." : "Es wird nichts übernommen. Der Vorgang bleibt als „Verworfen“ in der Historie und lässt sich wieder öffnen."} confirm={applied ? "Verwerfen" : "Import abbrechen"} destructive={false} action={closeImportAction.bind(null, id)}>{applied ? "Rest verwerfen" : "Import abbrechen"}</ConfirmButton>}
            <ConfirmButton label="Importvorgang löschen" title="Importvorgang löschen?" text={`${applied ? "Bereits übernommene Daten bleiben erhalten." : "Der Datenbestand ist davon nicht betroffen."} Der Vorgang kommt mit seiner Datei in den Papierkorb.`} action={deleteRecordsAction.bind(null, "import", [id])} redirectTo="/datenimport" />
            {apply}
          </>
        }
      />
      <div className="grid gap-3">
        {run.status === "FEHLERHAFT" && (
          <Alert variant="destructive"><AlertCircle /><AlertDescription className="text-foreground">
            <p className="font-medium">Der Import ist fehlgeschlagen. {run.error}</p>
            <p className="mt-1">Es wurde nichts übernommen. Sie können die Datei korrigieren und erneut einlesen{document && can(user, "documents.view") ? <> oder <Link href={`/dokumente?ansicht=alle&q=${encodeURIComponent(document.name)}`} className="underline underline-offset-4">das abgelegte Dokument von Hand zuordnen</Link></> : ""}.</p>
          </AlertDescription></Alert>
        )}
        {run.notes.length > 0 && <Alert variant="info"><Info /><AlertDescription className="text-foreground">{run.notes.map((n) => <p key={n}>{n}</p>)}</AlertDescription></Alert>}
        {run.ignoredColumns.length > 0 && <Alert variant="warning"><Info /><AlertDescription className="text-foreground">Nicht zugeordnete Spalten (werden nicht übernommen): {run.ignoredColumns.join(", ")}</AlertDescription></Alert>}
        {!done && view.newInsurers.length > 0 && <Alert variant="info"><Info /><AlertDescription className="text-foreground">Neue Krankenkassen werden mit angelegt: {view.newInsurers.map((i) => i.name).join(", ")}.</AlertDescription></Alert>}
        {view.rows.length > 0 && (
          <div className="flex flex-wrap items-end gap-3">
            {view.rows.length > 1 && (
              <nav aria-label="Datensätze filtern" className="flex max-w-full flex-wrap gap-1 rounded-lg bg-muted p-1">
                {([["", `Alle (${view.rows.length})`], ...STATE_LABEL.filter(([k]) => view.counts[k]).map(([k, t]) => [k, `${t} (${view.counts[k]})`])] as [string, string][]).map(([k, t]) => (
                  <Link key={k} href={href({ zeigen: k })} aria-current={k === filter ? "true" : undefined} className={cn("inline-flex min-h-8 items-center rounded-md px-3 text-sm font-medium pointer-coarse:min-h-10", k === filter ? "bg-card shadow-xs" : "text-muted-foreground hover:text-foreground")}>{t}</Link>
                ))}
              </nav>
            )}
            {!done && <RunOptions key={run.validFrom ?? ""} id={id} validFrom={changesOld && run.kind === "EMPLOYEES" ? run.validFrom ?? "" : null} all={view.rows.length > 1 ? run.rows.filter((r) => !r.result).every((r) => r.include) : null} />}
          </div>
        )}
        {items.length > 0 ? (
          <RunRows key={`${filter}-${page}`} id={id} kind={run.kind} rows={items} done={done} people={people} insurers={insurers.map((i) => i.name)} single={run.rows.length === 1} canOpen={can(user, "employees.view")} />
        ) : run.status !== "FEHLERHAFT" && <Card className="p-6 text-sm text-muted-foreground">Keine Datensätze{filter ? " mit diesem Status" : ""}.</Card>}
        {pages > 1 && (
          <div className="flex items-center gap-3 text-sm">
            {page > 1 && <Button size="sm" variant="outline" asChild><Link href={href({ zeigen: filter, seite: String(page - 1) })}>Zurück</Link></Button>}
            Seite {page} von {pages}
            {page < pages && <Button size="sm" variant="outline" asChild><Link href={href({ zeigen: filter, seite: String(page + 1) })}>Weiter</Link></Button>}
          </div>
        )}
        {items.length > 3 && apply && <div>{apply}</div>}
      </div>
    </>
  );
}
