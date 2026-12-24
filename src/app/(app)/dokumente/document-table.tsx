"use client";

import * as React from "react";
import Link from "next/link";
import { FolderInput, Loader2, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { NativeSelect } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ConfirmButton } from "@/components/delete-dialog";
import { useAction } from "@/components/forms";
import { BulkBar, SelectAll, SelectOne, useSelection } from "@/components/selection";
import { DOCUMENT_KINDS } from "@/lib/records/model";
import { formatDateTime } from "@/lib/utils";
import type { DocumentItem } from "@/server/services/documents";
import { assignDocumentsAction, deleteRecordsAction } from "../record-actions";

type Option = { id: string; name: string };
const owner = (value: string) => ({ employeeId: value.startsWith("e:") ? value.slice(2) : null, insurerId: value.startsWith("k:") ? value.slice(2) : null });

function OwnerOptions({ people, insurers, current }: { people: Option[]; insurers: Option[]; current?: DocumentItem }) {
  const extra = current?.employeeId && !people.some((p) => p.id === current.employeeId) ? [{ id: current.employeeId, name: current.owner }] : [];
  return (
    <>
      <optgroup label="Mitarbeiter">{[...extra, ...people].map((p) => <option key={p.id} value={`e:${p.id}`}>{p.name}</option>)}</optgroup>
      {insurers.length > 0 && <optgroup label="Krankenkassen">{insurers.map((i) => <option key={i.id} value={`k:${i.id}`}>{i.name}</option>)}</optgroup>}
    </>
  );
}

/** Dokumente mit direkter Zuordnung; in der Personalakte (`person={false}`) ohne die Spalte „Gehört zu“. */
export function DocumentTable({ documents, people, insurers, person = true, editable, imports }: { documents: DocumentItem[]; people: Option[]; insurers: Option[]; person?: boolean; editable: boolean; imports: boolean }) {
  const sel = useSelection(documents.map((d) => d.id)), { pending, run } = useAction(), [assign, setAssign] = React.useState(false);
  return (
    <>
      <BulkBar sel={sel}>
        <Button size="sm" variant="outline" onClick={() => setAssign(true)}><FolderInput /> Zuordnen</Button>
        <ConfirmButton variant="destructive" title={sel.ids.length === 1 ? "Dokument löschen?" : `${sel.ids.length} Dokumente löschen?`} text={DELETE_TEXT} action={() => deleteRecordsAction("document", sel.ids)} onDone={sel.clear}><Trash2 /> Löschen</ConfirmButton>
      </BulkBar>
      <Card className="overflow-hidden">
        <Table className="stack-table">
          <TableHeader>
            <TableRow>{editable && <TableHead className="w-10"><SelectAll sel={sel} label="Alle Dokumente auswählen" /></TableHead>}<TableHead>Dokument</TableHead><TableHead>Art</TableHead>{person && <TableHead>Gehört zu</TableHead>}<TableHead>Abgelegt</TableHead>{editable && <TableHead className="w-12"><span className="sr-only">Löschen</span></TableHead>}</TableRow>
          </TableHeader>
          <TableBody>
            {documents.map((d) => (
              <TableRow key={d.id}>
                {editable && <TableCell><SelectOne sel={sel} id={d.id} label={d.name} /></TableCell>}
                <TableCell className="stack-main max-w-80 whitespace-normal">
                  <a href={`/api/dokumente/${d.id}`} target="_blank" rel="noopener" className="break-words font-medium text-primary hover:underline">{d.name}</a>
                  <div className="text-xs text-muted-foreground">
                    {Math.max(1, Math.round(d.size / 1024)).toLocaleString("de-DE")} KB{d.ocr ? " · Scan" : ""}
                    {imports && d.importId && <> · <Link href={`/datenimport/${d.importId}`} className="text-primary hover:underline">Import ansehen</Link></>}
                  </div>
                </TableCell>
                <TableCell className="stack-full">
                  {editable ? (
                    <NativeSelect className="md:min-w-48" value={d.kind} disabled={pending} onChange={(e) => { const kind = e.target.value; run(() => assignDocumentsAction([d.id], { kind })); }} aria-label={`Art von ${d.name}`}>
                      {Object.entries(DOCUMENT_KINDS).map(([k, t]) => <option key={k} value={k}>{t}</option>)}
                    </NativeSelect>
                  ) : DOCUMENT_KINDS[d.kind]}
                </TableCell>
                {person && (
                  <TableCell className="stack-full">
                    {editable ? (
                      <div className="grid gap-1.5">
                        {d.suggestion && (
                          <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                            Vorschlag: {d.suggestion.name} ({d.suggestion.reason})
                            <Button size="sm" variant="secondary" disabled={pending} onClick={() => run(() => assignDocumentsAction([d.id], { employeeId: d.suggestion!.employeeId, insurerId: null }))}>Ja, zuordnen</Button>
                          </div>
                        )}
                        <NativeSelect className="md:min-w-52" value={d.employeeId ? `e:${d.employeeId}` : d.insurerId ? `k:${d.insurerId}` : ""} disabled={pending} onChange={(e) => { const to = owner(e.target.value); run(() => assignDocumentsAction([d.id], to)); }} aria-label={`Zuordnung von ${d.name}`}>
                          <option value="">– nicht zugeordnet –</option><OwnerOptions people={people} insurers={insurers} current={d} />
                        </NativeSelect>
                      </div>
                    ) : d.owner || "nicht zugeordnet"}
                  </TableCell>
                )}
                <TableCell className="text-xs text-muted-foreground">{formatDateTime(d.uploadedAt)}</TableCell>
                {editable && <TableCell className="stack-end text-right"><ConfirmButton label={`${d.name} löschen`} title={`„${d.name}“ löschen?`} text={DELETE_TEXT} action={() => deleteRecordsAction("document", [d.id])} /></TableCell>}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Card>
      {assign && <AssignDialog count={sel.ids.length} people={people} insurers={insurers} pending={pending} onClose={() => setAssign(false)} onAssign={(v) => run(() => assignDocumentsAction(sel.ids, owner(v)), { onOk: () => { setAssign(false); sel.clear(); } })} />}
    </>
  );
}
const DELETE_TEXT = "Bereits übernommene Angaben bleiben in der Personalakte. Das Original liegt danach im Papierkorb.";

function AssignDialog({ count, people, insurers, pending, onClose, onAssign }: { count: number; people: Option[]; insurers: Option[]; pending: boolean; onClose: () => void; onAssign: (value: string) => void }) {
  const [value, setValue] = React.useState("");
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent>
        <DialogHeader><DialogTitle>{count === 1 ? "Dokument zuordnen" : `${count} Dokumente zuordnen`}</DialogTitle><DialogDescription>Wozu gehören die ausgewählten Dokumente?</DialogDescription></DialogHeader>
        <NativeSelect value={value} onChange={(e) => setValue(e.target.value)} aria-label="Gehört zu"><option value="">– bitte wählen –</option><OwnerOptions people={people} insurers={insurers} /></NativeSelect>
        <DialogFooter>
          <DialogClose asChild><Button variant="outline">Abbrechen</Button></DialogClose>
          <Button disabled={!value || pending} onClick={() => onAssign(value)}>{pending && <Loader2 className="animate-spin" />} Zuordnen</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
