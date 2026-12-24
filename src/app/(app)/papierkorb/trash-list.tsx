"use client";

import * as React from "react";
import { Loader2, RotateCcw, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { NativeSelect } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ConfirmButton } from "@/components/delete-dialog";
import { useAction } from "@/components/forms";
import { EmptyState } from "@/components/page-header";
import { BulkBar, SelectAll, SelectOne, useSelection } from "@/components/selection";
import type { TrashItem } from "@/lib/records/model";
import { formatDateTime } from "@/lib/utils";
import { purgeTrashAction, restoreTrashAction } from "../record-actions";

type Item = { id: string; type: TrashItem["type"]; label: string; detail: string; deletedAt: string; user: string };
const TYPE: Record<Item["type"], string> = { employee: "Mitarbeiter", insurer: "Krankenkasse", document: "Dokument", import: "Importvorgang", payslip: "Entwurf", absence: "Abwesenheit" };
const purgeText = (list: Item[]) => `Das lässt sich nicht rückgängig machen.${list.some((t) => t.type === "employee") ? " Abgeschlossene Lohnabrechnungen bleiben im Archiv erhalten." : ""}`;

export function TrashList({ items, purge }: { items: Item[]; purge: boolean }) {
  const [type, setType] = React.useState(""), list = items.filter((t) => !type || t.type === type), sel = useSelection(list.map((t) => t.id)), { pending, run } = useAction();
  if (!items.length) return <EmptyState title="Der Papierkorb ist leer" />;
  const types = [...new Set(items.map((t) => t.type))];
  return (
    <>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        {types.length > 1 && <div className="w-52"><NativeSelect value={type} onChange={(e) => setType(e.target.value)} aria-label="Art"><option value="">Alle Arten</option>{types.map((t) => <option key={t} value={t}>{TYPE[t]}</option>)}</NativeSelect></div>}
        {purge && <div className="ml-auto"><ConfirmButton size="default" title="Papierkorb leeren?" text={`${items.length} ${items.length === 1 ? "Eintrag wird" : "Einträge werden"} endgültig gelöscht. ${purgeText(items)}`} confirm="Endgültig löschen" action={() => purgeTrashAction(null)}><Trash2 /> Papierkorb leeren</ConfirmButton></div>}
      </div>
      <BulkBar sel={sel}>
        <Button size="sm" disabled={pending} onClick={() => run(() => restoreTrashAction(sel.ids), { onOk: sel.clear })}>{pending ? <Loader2 className="animate-spin" /> : <RotateCcw />} Wiederherstellen</Button>
        {purge && <ConfirmButton variant="destructive" title={sel.ids.length === 1 ? "Endgültig löschen?" : `${sel.ids.length} Einträge endgültig löschen?`} text={purgeText(list.filter((t) => sel.has(t.id)))} confirm="Endgültig löschen" action={() => purgeTrashAction(sel.ids)} onDone={sel.clear}><Trash2 /> Endgültig löschen</ConfirmButton>}
      </BulkBar>
      <Card className="overflow-hidden">
        <Table className="stack-table">
          <TableHeader><TableRow><TableHead className="w-10"><SelectAll sel={sel} /></TableHead><TableHead>Bezeichnung</TableHead><TableHead>Art</TableHead><TableHead>Gelöscht</TableHead><TableHead><span className="sr-only">Aktionen</span></TableHead></TableRow></TableHeader>
          <TableBody>
            {list.map((t) => (
              <TableRow key={t.id}>
                <TableCell><SelectOne sel={sel} id={t.id} label={t.label} /></TableCell>
                <TableCell className="stack-main max-w-96 whitespace-normal break-words"><span className="font-medium">{t.label}</span>{t.detail && <span className="block text-xs text-muted-foreground">{t.detail}</span>}</TableCell>
                <TableCell><Badge variant="secondary">{TYPE[t.type]}</Badge></TableCell>
                <TableCell className="text-muted-foreground">{formatDateTime(t.deletedAt)}{t.user && ` von ${t.user}`}</TableCell>
                <TableCell className="stack-end whitespace-nowrap text-right">
                  <Button size="sm" variant="outline" disabled={pending} onClick={() => run(() => restoreTrashAction([t.id]))}><RotateCcw /> Wiederherstellen</Button>
                  {purge && <ConfirmButton label={`${t.label} endgültig löschen`} title={`${t.label} endgültig löschen?`} text={purgeText([t])} confirm="Endgültig löschen" action={() => purgeTrashAction([t.id])} />}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Card>
    </>
  );
}
