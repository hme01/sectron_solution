import Link from "next/link";
import { Card } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { SOURCE_LABEL } from "@/lib/records/datasets";
import { formatDate } from "@/lib/records/model";
import { formatDateTime } from "@/lib/utils";
import type { HistoryRow } from "@/server/services/overview";

/** Änderungsverlauf: was, bisher, neu, wann, woher, wer – mit Link zum Import oder Dokument */
export function HistoryTable({ rows, withLabel = false, links }: { rows: HistoryRow[]; withLabel?: boolean; links: { imports: boolean; documents: boolean } }) {
  return (
    <Card className="overflow-hidden">
      <Table className="stack-table">
        <TableHeader>
          <TableRow><TableHead>Zeitpunkt</TableHead>{withLabel && <TableHead>Datensatz</TableHead>}<TableHead>Angabe</TableHead><TableHead>Bisher</TableHead><TableHead>Neu</TableHead><TableHead>Herkunft</TableHead><TableHead>Benutzer</TableHead></TableRow>
        </TableHeader>
        <TableBody>
          {rows.length === 0 && <TableRow><TableCell colSpan={7} className="text-muted-foreground">Noch keine Änderungen.</TableCell></TableRow>}
          {rows.map((h) => {
            const target = h.importId && links.imports ? `/datenimport/${h.importId}` : h.documentId && links.documents ? `/api/dokumente/${h.documentId}` : "";
            return (
              <TableRow key={h.id} className="align-top">
                <TableCell className="text-muted-foreground">{formatDateTime(h.at)}</TableCell>
                {withLabel && <TableCell className="whitespace-normal">{h.entity === "employee" ? <Link href={`/mitarbeiter/${h.entityId}`} className="text-primary hover:underline">{h.label}</Link> : h.label}</TableCell>}
                <TableCell className="stack-full whitespace-normal"><span className="font-medium">{h.header}</span>{h.validFrom && <span className="block text-xs text-muted-foreground">gültig ab {formatDate(h.validFrom)}</span>}</TableCell>
                <TableCell data-label="Bisher" className="max-w-64 whitespace-normal break-words">{h.from || "–"}</TableCell>
                <TableCell data-label="Neu" className="max-w-64 whitespace-normal break-words">{h.to || "–"}</TableCell>
                <TableCell data-label="Herkunft" className="max-w-56 whitespace-normal break-words">
                  {SOURCE_LABEL[h.source]}
                  {h.origin && <>: {target ? <a href={target} className="text-primary underline-offset-4 hover:underline" {...(target.startsWith("/api/") ? { target: "_blank", rel: "noopener" } : {})}>{h.origin}</a> : h.origin}</>}
                </TableCell>
                <TableCell data-label="Benutzer">{h.user}</TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </Card>
  );
}
