"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Trash2 } from "lucide-react";
import { Card } from "@/components/ui/card";
import { NativeSelect } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ConfirmButton } from "@/components/delete-dialog";
import { EmptyState } from "@/components/page-header";
import { BulkBar, SelectAll, SelectOne, useSelection } from "@/components/selection";
import { RunBadge } from "@/components/status-badges";
import { RUN_STATUS } from "@/lib/records/model";
import { formatDateTime } from "@/lib/utils";
import type { RunSummary } from "@/server/services/imports";
import { deleteRecordsAction } from "../record-actions";

const FORMAT = { CSV: "CSV", XLSX: "Excel", PDF: "PDF", JSON: "JSON", BILD: "Bild" } as const;
const OPEN = ["EINGELESEN", "IN_PRUEFUNG", "TEILWEISE", "FEHLERHAFT"];
type Run = Omit<RunSummary, "sha256" | "notes" | "ignoredColumns" | "file">;
const text = (list: Run[]) => (list.some((r) => r.counts.created || r.counts.updated) ? "Bereits übernommene Daten bleiben erhalten. " : "Der Datenbestand ist davon nicht betroffen. ") + "Der Vorgang kommt mit seiner Datei in den Papierkorb.";

export function RunHistory({ runs }: { runs: Run[] }) {
  const router = useRouter(), [filter, setFilter] = React.useState("");
  const list = runs.filter((r) => !filter || (filter === "offen" ? OPEN.includes(r.status) : r.status === filter)), sel = useSelection(list.map((r) => r.id));
  return (
    <section>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">Importhistorie</h2>
        {runs.length > 0 && <div className="w-52"><NativeSelect value={filter} onChange={(e) => setFilter(e.target.value)} aria-label="Status"><option value="">Alle</option><option value="offen">Offen</option>{Object.entries(RUN_STATUS).map(([k, t]) => <option key={k} value={k}>{t}</option>)}</NativeSelect></div>}
      </div>
      <BulkBar sel={sel}>
        <ConfirmButton variant="destructive" title={sel.ids.length === 1 ? "Importvorgang löschen?" : `${sel.ids.length} Importvorgänge löschen?`} text={text(list.filter((r) => sel.has(r.id)))} action={() => deleteRecordsAction("import", sel.ids)} onDone={sel.clear}><Trash2 /> Löschen</ConfirmButton>
      </BulkBar>
      {list.length === 0 ? <EmptyState title={runs.length ? "Keine Importe mit diesem Status" : "Noch keine Importe"} /> : (
        <Card className="overflow-hidden">
          <Table className="stack-table">
            <TableHeader>
              <TableRow><TableHead className="w-10"><SelectAll sel={sel} label="Alle Importe auswählen" /></TableHead><TableHead>Datei</TableHead><TableHead>Datum</TableHead><TableHead>Art</TableHead><TableHead className="text-right">Erkannt</TableHead><TableHead className="text-right">Neu</TableHead><TableHead className="text-right">Aktualisiert</TableHead><TableHead className="text-right">Übersprungen</TableHead><TableHead className="text-right">Fehlerhaft</TableHead><TableHead>Status</TableHead><TableHead className="w-12"><span className="sr-only">Löschen</span></TableHead></TableRow>
            </TableHeader>
            <TableBody>
              {list.map((r) => (
                <TableRow key={r.id} className="cursor-pointer" onClick={(e) => { if (!(e.target as HTMLElement).closest("a,button,input,[role=dialog]")) router.push(`/datenimport/${r.id}`); }}>
                  <TableCell><SelectOne sel={sel} id={r.id} label={r.label} /></TableCell>
                  <TableCell className="stack-main max-w-72 whitespace-normal"><Link href={`/datenimport/${r.id}`} className="break-words font-medium text-primary hover:underline">{r.label}</Link></TableCell>
                  <TableCell className="text-muted-foreground">{formatDateTime(r.at)}</TableCell>
                  <TableCell>{FORMAT[r.format]}{r.ocr ? " (Scan)" : ""} · {r.kind === "EMPLOYEES" ? "Mitarbeiter" : "Krankenkassen"}</TableCell>
                  {([["Erkannt", r.counts.recognized || (r.status === "IN_PRUEFUNG" ? "–" : 0)], ["Neu", r.counts.created], ["Aktualisiert", r.counts.updated], ["Übersprungen", r.counts.skipped], ["Fehlerhaft", r.counts.failed]] as const).map(([l, n]) => <TableCell key={l} data-label={l} className="text-right tabular">{n}</TableCell>)}
                  <TableCell><RunBadge status={r.status} /></TableCell>
                  <TableCell className="stack-end text-right"><ConfirmButton label={`Import ${r.label} löschen`} title="Importvorgang löschen?" text={text([r])} action={() => deleteRecordsAction("import", [r.id])} /></TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      )}
    </section>
  );
}
