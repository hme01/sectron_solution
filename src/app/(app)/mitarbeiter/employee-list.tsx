"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Archive, ArchiveRestore, FileDown, FolderInput, ListChecks, Loader2, PencilLine, Search, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ConfirmButton } from "@/components/delete-dialog";
import { useAction } from "@/components/forms";
import { FieldInput } from "@/components/field-input";
import { EmptyState } from "@/components/page-header";
import { BulkBar, SelectAll, SelectOne, useSelection } from "@/components/selection";
import { StateBadge } from "@/components/status-badges";
import { FIELD_BY_PATH } from "@/lib/records/fields";
import { DOCUMENT_KINDS, type DocumentKind } from "@/lib/records/model";
import type { EmployeeListRow } from "@/server/services/employees";
import type { EmployeeIssues } from "@/server/services/overview";
import { deleteRecordsAction, employeeDeletionText } from "../record-actions";
import { archiveAction, bulkUpdateAction, checkEmployeesAction, distributeDocumentsAction } from "./actions";

interface OpenDocument { id: string; name: string; kind: DocumentKind; suggestion: string | null }
type Option = { id: string; name: string };

export function EmployeeList({ rows, initial, perms, fields, insurers, documents }: {
  rows: EmployeeListRow[];
  initial: { q: string; state: string; check: string };
  perms: { remove: boolean; archive: boolean; export: boolean; pay: boolean; sv: boolean };
  fields: { path: string; validity: boolean }[];
  insurers: Option[];
  documents: OpenDocument[] | null;
}) {
  const router = useRouter();
  const [q, setQ] = React.useState(initial.q), [state, setState] = React.useState(initial.state), [check, setCheck] = React.useState(initial.check);
  const [dialog, setDialog] = React.useState<"" | "bulk" | "docs" | "check">("");
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const list = rows.filter((r) => {
    if (state !== "alle" && r.state !== state) return false;
    if (check === "luecken" && !r.gaps) return false;
    if (check === "fehler" && !r.problems) return false;
    const text = [r.name, r.personnelNumber, r.jobTitle, r.department, r.employmentType, r.insurer].join(" ").toLowerCase();
    return words.every((w) => text.includes(w));
  });
  const sel = useSelection(list.map((r) => r.id)), { pending, run } = useAction();
  const chosen = rows.filter((r) => sel.has(r.id));
  const canSelect = perms.remove || perms.archive || perms.export || fields.length > 0;
  const archive = (on: boolean) => run(() => archiveAction(sel.ids, on), { onOk: sel.clear });

  return (
    <>
      <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-end">
        <div className="relative flex-1 sm:min-w-64">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name, Personalnummer, Abteilung, Krankenkasse …" className="pl-9" aria-label="Mitarbeiter suchen" />
        </div>
        <div className="sm:w-44"><NativeSelect value={state} onChange={(e) => setState(e.target.value)} aria-label="Status">
          <option value="aktiv">Aktiv</option><option value="ausgeschieden">Ausgeschieden</option><option value="archiviert">Archiviert</option><option value="alle">Alle</option>
        </NativeSelect></div>
        <div className="sm:w-56"><NativeSelect value={check} onChange={(e) => setCheck(e.target.value)} aria-label="Angaben">
          <option value="">Alle Angaben</option><option value="luecken">Mit fehlenden Angaben</option><option value="fehler">Mit Fehlern</option>
        </NativeSelect></div>
      </div>

      <BulkBar sel={sel}>
        {perms.remove && (
          <ConfirmButton
            title={sel.ids.length === 1 ? `${chosen[0]?.name} löschen?` : `${sel.ids.length} Mitarbeiter löschen?`} text="Einen Moment …" loadText={() => employeeDeletionText(sel.ids)}
            action={() => deleteRecordsAction("employee", sel.ids)} onDone={sel.clear} variant="destructive"
          ><Trash2 /> Löschen</ConfirmButton>
        )}
        {perms.archive && <Button size="sm" variant="outline" disabled={pending} onClick={() => archive(true)}><Archive /> Archivieren</Button>}
        {perms.archive && <Button size="sm" variant="outline" disabled={pending} onClick={() => archive(false)}><ArchiveRestore /> Reaktivieren</Button>}
        {fields.length > 0 && <Button size="sm" variant="outline" onClick={() => setDialog("bulk")}><PencilLine /> Daten ändern</Button>}
        {documents && <Button size="sm" variant="outline" onClick={() => setDialog("docs")}><FolderInput /> Dokumente zuordnen</Button>}
        <Button size="sm" variant="outline" onClick={() => setDialog("check")}><ListChecks /> Daten prüfen</Button>
        {perms.export && <Button size="sm" variant="outline" onClick={() => router.push(`/datenexport?daten=employees&mitarbeiter=${sel.ids.join(",")}`)}><FileDown /> Exportieren</Button>}
      </BulkBar>

      {list.length === 0 ? (
        <EmptyState title="Keine Treffer" description="Zu dieser Suche und diesen Filtern gibt es keine Mitarbeiter." action={<Button variant="outline" onClick={() => { setQ(""); setState("alle"); setCheck(""); }}>Filter zurücksetzen</Button>} />
      ) : (
        <Card className="overflow-hidden">
          <Table className="stack-table">
            <TableHeader>
              <TableRow>
                {canSelect && <TableHead className="w-10"><SelectAll sel={sel} label="Alle angezeigten Mitarbeiter auswählen" /></TableHead>}
                <TableHead>Name</TableHead><TableHead>Beschäftigung</TableHead>{perms.sv && <TableHead>Krankenkasse</TableHead>}{perms.pay && <TableHead className="text-right">Vergütung</TableHead>}<TableHead>Status</TableHead>
                {perms.remove && <TableHead className="w-12"><span className="sr-only">Löschen</span></TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {list.map((r) => (
                <TableRow key={r.id} className="cursor-pointer" onClick={(e) => { if (!(e.target as HTMLElement).closest("a,button,input,label,[role=dialog]")) router.push(`/mitarbeiter/${r.id}`); }}>
                  {canSelect && <TableCell><SelectOne sel={sel} id={r.id} label={r.name} /></TableCell>}
                  <TableCell className="stack-main">
                    <Link href={`/mitarbeiter/${r.id}`} className="font-medium text-primary hover:underline">{r.name}</Link>
                    <div className="text-xs text-muted-foreground">{[r.personnelNumber, r.jobTitle, r.department].filter(Boolean).join(" · ")}</div>
                  </TableCell>
                  <TableCell>{r.employmentType}</TableCell>
                  {perms.sv && <TableCell>{r.insurer}</TableCell>}
                  {perms.pay && <TableCell className="text-right tabular">{r.pay}</TableCell>}
                  <TableCell className="stack-full">
                    <div className="flex flex-wrap gap-1">
                      <StateBadge state={r.state} />
                      {r.problems > 0 && <Badge variant="destructive">Fehler</Badge>}
                      {r.gaps > 0 && <Badge variant={r.blocking ? "warning" : "secondary"}>{r.gaps === 1 ? "1 Angabe fehlt" : `${r.gaps} Angaben fehlen`}</Badge>}
                    </div>
                  </TableCell>
                  {perms.remove && (
                    <TableCell className="text-right">
                      <ConfirmButton label={`${r.name} löschen`} title={`${r.name} löschen?`} text="Einen Moment …" loadText={() => employeeDeletionText([r.id])} action={() => deleteRecordsAction("employee", [r.id])} />
                    </TableCell>
                  )}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      )}
      <p className="mt-3 text-xs text-muted-foreground">{list.length === rows.length ? `${rows.length} Einträge` : `${list.length} von ${rows.length} Einträgen`}</p>

      {dialog === "bulk" && <BulkDialog ids={sel.ids} fields={fields} insurers={insurers} onClose={() => setDialog("")} onDone={() => { setDialog(""); sel.clear(); }} />}
      {dialog === "docs" && documents && <DocumentsDialog people={chosen} documents={documents} onClose={() => setDialog("")} onDone={() => { setDialog(""); sel.clear(); }} />}
      {dialog === "check" && <CheckDialog ids={sel.ids} onClose={() => setDialog("")} />}
    </>
  );
}

function Shell({ title, description, onClose, children, className }: { title: string; description?: string; onClose: () => void; children: React.ReactNode; className?: string }) {
  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className={className}>
        <DialogHeader><DialogTitle className="pr-6">{title}</DialogTitle><DialogDescription className={description ? undefined : "sr-only"}>{description ?? title}</DialogDescription></DialogHeader>
        {children}
      </DialogContent>
    </Dialog>
  );
}

/** Eine Angabe bei allen ausgewählten Mitarbeitern ändern */
function BulkDialog({ ids, fields, insurers, onClose, onDone }: { ids: string[]; fields: { path: string; validity: boolean }[]; insurers: Option[]; onClose: () => void; onDone: () => void }) {
  const [path, setPath] = React.useState(fields[0]!.path), [value, setValue] = React.useState(""), [from, setFrom] = React.useState(""), [error, setError] = React.useState("");
  const { pending, run } = useAction(), field = FIELD_BY_PATH.get(path)!;
  return (
    <Shell title={ids.length === 1 ? "1 Mitarbeiter ändern" : `${ids.length} Mitarbeiter ändern`} onClose={onClose}>
      <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); run(() => bulkUpdateAction(ids, path, value, from), { onOk: onDone, onError: (r) => setError(r.fieldErrors?.[path] ?? r.error) }); }}>
        <div className="grid gap-1.5">
          <Label htmlFor="bulk-field">Angabe</Label>
          <NativeSelect id="bulk-field" value={path} onChange={(e) => { setPath(e.target.value); setValue(""); setError(""); }}>
            {fields.map((f) => <option key={f.path} value={f.path}>{FIELD_BY_PATH.get(f.path)!.label}</option>)}
          </NativeSelect>
        </div>
        <FieldInput field={field} value={value} onChange={(v) => { setValue(v); setError(""); }} insurers={insurers} label="Neuer Wert" error={error} placeholderOption="– bitte wählen –" />
        {fields.find((f) => f.path === path)?.validity && (
          <div className="grid gap-1.5">
            <Label htmlFor="bulk-from">Gültig ab</Label>
            <Input id="bulk-from" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
            <p className="text-xs text-muted-foreground">leer = nach der letzten abgeschlossenen Abrechnung</p>
          </div>
        )}
        <DialogFooter>
          <DialogClose asChild><Button type="button" variant="outline">Abbrechen</Button></DialogClose>
          <Button type="submit" disabled={pending}>{pending && <Loader2 className="animate-spin" />} Übernehmen</Button>
        </DialogFooter>
      </form>
    </Shell>
  );
}

/** Noch nicht zugeordnete Dokumente auf die ausgewählten Mitarbeiter verteilen */
function DocumentsDialog({ people, documents, onClose, onDone }: { people: EmployeeListRow[]; documents: OpenDocument[]; onClose: () => void; onDone: () => void }) {
  const [links, setLinks] = React.useState<Record<string, string>>(() => Object.fromEntries(documents.map((d) => [d.id, people.some((p) => p.id === d.suggestion) ? d.suggestion! : people.length === 1 && documents.length === 1 ? people[0]!.id : ""])));
  const { pending, run } = useAction(), list = Object.entries(links).filter(([, id]) => id).map(([documentId, employeeId]) => ({ documentId, employeeId }));
  if (!documents.length) {
    return (
      <Shell title="Dokumente zuordnen" description="Es gibt keine Dokumente ohne Zuordnung. Neue Dokumente fügen Sie unter „Dokumente“ oder direkt in der Personalakte hinzu." onClose={onClose}>
        <DialogFooter><DialogClose asChild><Button variant="outline">Schließen</Button></DialogClose></DialogFooter>
      </Shell>
    );
  }
  return (
    <Shell title="Dokumente zuordnen" onClose={onClose} className="max-w-2xl">
      <ul className="grid gap-3">
        {documents.map((d) => (
          <li key={d.id} className="grid items-center gap-1.5 sm:grid-cols-2 sm:gap-3">
            <span className="min-w-0 text-sm"><span className="break-words font-medium">{d.name}</span><span className="block text-xs text-muted-foreground">{DOCUMENT_KINDS[d.kind]}</span></span>
            <NativeSelect value={links[d.id]} onChange={(e) => setLinks((l) => ({ ...l, [d.id]: e.target.value }))} aria-label={`Mitarbeiter für ${d.name}`}>
              <option value="">– nicht zuordnen –</option>
              {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </NativeSelect>
          </li>
        ))}
      </ul>
      <DialogFooter>
        <DialogClose asChild><Button variant="outline">Abbrechen</Button></DialogClose>
        <Button disabled={pending || !list.length} onClick={() => run(() => distributeDocumentsAction(list), { onOk: onDone })}>{pending && <Loader2 className="animate-spin" />} Zuordnen</Button>
      </DialogFooter>
    </Shell>
  );
}

/** Fehlende und falsche Angaben der ausgewählten Mitarbeiter auf einen Blick */
function CheckDialog({ ids, onClose }: { ids: string[]; onClose: () => void }) {
  const [list, setList] = React.useState<EmployeeIssues[] | null>(null), [error, setError] = React.useState("");
  const key = ids.join(",");
  React.useEffect(() => {
    let live = true;
    checkEmployeesAction(key.split(",")).then((r) => { if (!live) return; if (r.ok) setList(r.data ?? []); else setError(r.error); }, () => { if (live) setError("Der Server ist gerade nicht erreichbar."); });
    return () => { live = false; };
  }, [key]);
  return (
    <Shell title="Daten prüfen" onClose={onClose} className="max-w-2xl">
      {error ? <p className="text-sm text-destructive">{error}</p> : !list ? <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" /> Angaben werden geprüft …</p> : (
        <ul className="divide-y">
          {list.map((e) => (
            <li key={e.id} className="flex flex-wrap items-start justify-between gap-2 py-3 text-sm">
              <div className="min-w-0 flex-1 basis-60">
                <p className="font-medium">{e.name}</p>
                {!e.problems.length && !e.gaps.length && <Badge variant="success" className="mt-1">vollständig</Badge>}
                <ul className="mt-1 grid gap-1">
                  {e.problems.map((p) => <li key={p} className="flex gap-2"><Badge variant="destructive" className="self-start">Fehler</Badge><span>{p}</span></li>)}
                  {e.gaps.map((g) => <li key={g.label} className="flex gap-2"><Badge variant={g.blocking ? "warning" : "secondary"} className="self-start">{g.blocking ? "Warnung" : "Hinweis"}</Badge><span>{g.label} fehlt</span></li>)}
                </ul>
              </div>
              {(e.problems.length > 0 || e.gaps.length > 0) && <Button size="sm" variant="outline" asChild><Link href={`/mitarbeiter/${e.id}${e.gaps.length ? "?bearbeiten=fehlt" : ""}`}>Vervollständigen</Link></Button>}
            </li>
          ))}
        </ul>
      )}
      <DialogFooter><DialogClose asChild><Button variant="outline">Schließen</Button></DialogClose></DialogFooter>
    </Shell>
  );
}
