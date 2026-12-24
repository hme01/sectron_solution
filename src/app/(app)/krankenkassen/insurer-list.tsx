"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ConfirmButton } from "@/components/delete-dialog";
import { EmptyState } from "@/components/page-header";
import { BulkBar, SelectAll, SelectOne, useSelection } from "@/components/selection";
import { formatNumber } from "@/lib/utils";
import type { InsurerRow } from "@/server/services/insurers";
import { deleteRecordsAction } from "../record-actions";

/** Hinweis vor dem Löschen: betroffene Mitarbeiter */
const deletionText = (list: InsurerRow[]) => {
  const n = list.reduce((a, i) => a + i.members, 0);
  return `${n ? `${n} Mitarbeiter ${n === 1 ? "ist" : "sind"} hier versichert und ${n === 1 ? "steht" : "stehen"} danach ohne Krankenkasse da. ` : ""}Abgeschlossene Abrechnungen bleiben unverändert. Im Papierkorb lässt sich die Krankenkasse wiederherstellen.`;
};

export function InsurerList({ rows }: { rows: InsurerRow[] }) {
  const router = useRouter(), sel = useSelection(rows.map((r) => r.id));
  if (!rows.length) return <EmptyState title="Noch keine Krankenkassen" description="Beim Import von Mitarbeitern werden fehlende Kassen automatisch angelegt." />;
  const pct = (r: InsurerRow, v: number) => (r.incomplete ? "–" : `${formatNumber(v)} %`);
  return (
    <>
      <BulkBar sel={sel}>
        <ConfirmButton variant="destructive" title={sel.ids.length === 1 ? "Krankenkasse löschen?" : `${sel.ids.length} Krankenkassen löschen?`} text={deletionText(rows.filter((r) => sel.has(r.id)))} action={() => deleteRecordsAction("insurer", sel.ids)} onDone={sel.clear}><Trash2 /> Löschen</ConfirmButton>
      </BulkBar>
      <Card className="overflow-hidden">
        <Table className="stack-table">
          <TableHeader><TableRow><TableHead className="w-10"><SelectAll sel={sel} label="Alle Krankenkassen auswählen" /></TableHead><TableHead>Krankenkasse</TableHead><TableHead>Betriebsnummer</TableHead><TableHead className="text-right">Zusatzbeitrag</TableHead><TableHead className="text-right">U1</TableHead><TableHead className="text-right">U2</TableHead><TableHead className="text-right">Mitarbeiter</TableHead><TableHead className="w-12"><span className="sr-only">Löschen</span></TableHead></TableRow></TableHeader>
          <TableBody>
            {rows.map((r) => (
              <TableRow key={r.id} className="cursor-pointer" onClick={(e) => { if (!(e.target as HTMLElement).closest("a,button,input,[role=dialog]")) router.push(`/krankenkassen/${r.id}`); }}>
                <TableCell><SelectOne sel={sel} id={r.id} label={r.name} /></TableCell>
                <TableCell className="stack-main whitespace-normal"><Link href={`/krankenkassen/${r.id}`} className="font-medium text-primary hover:underline">{r.name}</Link>{r.incomplete && <Badge variant="warning" className="ml-2">Beitragssätze fehlen</Badge>}{r.expired && <Badge variant="warning" className="ml-2">Beitragssätze abgelaufen</Badge>}{r.inactive && <Badge variant="secondary" className="ml-2">inaktiv</Badge>}</TableCell>
                <TableCell data-label="Betriebsnummer">{r.betriebsnummer}</TableCell>
                <TableCell data-label="Zusatzbeitrag" className="text-right tabular">{pct(r, r.additionalRate)}</TableCell>
                <TableCell data-label="U1" className="text-right tabular">{pct(r, r.u1Rate)}</TableCell>
                <TableCell data-label="U2" className="text-right tabular">{pct(r, r.u2Rate)}</TableCell>
                <TableCell data-label="Mitarbeiter" className="text-right tabular">{r.members}</TableCell>
                <TableCell className="stack-end text-right"><ConfirmButton label={`${r.name} löschen`} title={`${r.name} löschen?`} text={deletionText([r])} action={() => deleteRecordsAction("insurer", [r.id])} /></TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Card>
    </>
  );
}
