"use client";

import * as React from "react";
import Link from "next/link";
import { AlertCircle, AlertTriangle, Check, HelpCircle, Loader2 } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { useAction } from "@/components/forms";
import { EMPLOYEE_SECTIONS, FIELD_BY_PATH } from "@/lib/records/fields";
import { RUN_COLUMNS, type FieldState, type FieldView, type RowState, type RowView, type RunEdit } from "@/lib/records/imports";
import type { RunKind } from "@/lib/records/model";
import { cn } from "@/lib/utils";
import { applyImportAction, editRunAction } from "../actions";

export type RowData = Omit<RowView, "row"> & { line: number; include: boolean; target: string; result: { action: string; entityId: string; exists: boolean; fields: string[]; reverted: boolean } | null };
type Person = { id: string; name: string; personnelNumber: string };
type Edit = (edit: RunEdit) => void;

const ROW_STATE: Record<RowState, [string, React.ComponentProps<typeof Badge>["variant"]]> = {
  neu: ["neu", "success"], geaendert: ["ändert Angaben", "default"], pruefen: ["bitte prüfen", "warning"], fehler: ["Fehler", "destructive"], unveraendert: ["unverändert", "secondary"], uebernommen: ["übernommen", "success"],
};
const FIELD_STATE: Record<FieldState | "leer", string> = { gleich: "gleich", neu: "neu", geaendert: "geändert", widerspruch: "Widerspruch", pruefen: "unsicher gelesen", unlesbar: "nicht verwertbar", leer: "fehlt – bitte ergänzen" };
const RESULT: Record<string, string> = { neu: "neu angelegt", aktualisiert: "aktualisiert", unverändert: "war bereits vorhanden" };
const FIELD_OF_COLUMN = new Map(EMPLOYEE_SECTIONS.flatMap((s) => s.fields.map((f) => [f.column, f] as const)));
const check = "size-4 shrink-0 cursor-pointer accent-[var(--primary)] pointer-coarse:size-6";

/** Speichert eine Entscheidung; die Seite rechnet den Abgleich danach neu. */
function useEdit(id: string): Edit {
  const { run } = useAction();
  return React.useCallback((edit) => run(() => editRunAction(id, edit)), [id, run]);
}

export function ApplyButton({ id, ready }: { id: string; ready: number }) {
  const { pending, run } = useAction();
  return <Button disabled={pending} onClick={() => run(() => applyImportAction(id), { redirectTo: (d) => (d?.employeeId ? `/mitarbeiter/${d.employeeId}` : undefined) })}>{pending ? <Loader2 className="animate-spin" /> : <Check />} {ready ? `${ready} übernehmen` : "Als erledigt abschließen"}</Button>;
}

export function RunOptions({ id, validFrom, all }: { id: string; validFrom: string | null; all: boolean | null }) {
  const edit = useEdit(id);
  return (
    <div className="flex flex-wrap items-end gap-4 sm:ml-auto">
      {validFrom !== null && (
        <div className="grid gap-1.5"><Label htmlFor="run-from">Änderungen gültig ab</Label><Input id="run-from" type="date" defaultValue={validFrom} className="w-44" title="leer = nach der letzten abgeschlossenen Abrechnung" onBlur={(e) => { if (e.target.value !== validFrom) edit({ type: "validFrom", value: e.target.value }); }} /></div>
      )}
      {all !== null && <label className="flex min-h-9 items-center gap-2 text-sm pointer-coarse:min-h-11"><input type="checkbox" className={check} checked={all} onChange={(e) => edit({ type: "includeAll", on: e.target.checked })} /> Alle auswählen</label>}
    </div>
  );
}

export function RunRows({ id, kind, rows, done, people, insurers, single, canOpen }: { id: string; kind: RunKind; rows: RowData[]; done: boolean; people: Person[]; insurers: string[]; single: boolean; canOpen: boolean }) {
  const edit = useEdit(id), [open, setOpen] = React.useState<Set<number>>(() => new Set(single ? rows.map((r) => r.line) : []));
  const toggle = (line: number) => setOpen((s) => { const n = new Set(s); if (!n.delete(line)) n.add(line); return n; });
  return <div className="grid gap-3">{rows.map((r) => <Row key={r.line} id={id} kind={kind} r={r} done={done} open={open.has(r.line)} onToggle={() => toggle(r.line)} edit={edit} people={people} insurers={insurers} single={single} canOpen={canOpen} />)}</div>;
}

function summary(r: RowData): string {
  if (r.result) return `${RESULT[r.result.action] ?? r.result.action}${r.result.reverted ? ", wieder zurückgenommen" : ""}${r.result.fields.length ? `: ${r.result.fields.slice(0, 6).join(", ")}${r.result.fields.length > 6 ? ` und ${r.result.fields.length - 6} weitere` : ""}` : ""}`;
  if (r.state === "geaendert") return r.fields.filter((f) => f.taken).map((f) => `${f.header}: ${f.current || "leer"} → ${f.value}`).slice(0, 3).join(" · ");
  if (r.state === "fehler") return r.errors[0] ?? "";
  if (r.state === "pruefen") return r.question ?? r.warnings[0] ?? "";
  return r.missing.length ? `es fehlt noch: ${r.missing.map((m) => m.label).join(", ")}` : "";
}

function Row({ id, kind, r, done, open, onToggle, edit, people, insurers, single, canOpen }: { id: string; kind: RunKind; r: RowData; done: boolean; open: boolean; onToggle: () => void; edit: Edit; people: Person[]; insurers: string[]; single: boolean; canOpen: boolean }) {
  const { pending, run } = useAction(), [added, setAdded] = React.useState<string[]>([]);
  const [text, variant] = ROW_STATE[r.state], employees = kind === "EMPLOYEES", line = r.line, nameOf = (pid: string) => people.find((p) => p.id === pid)?.name ?? "";
  const body = open && !r.result;
  // Fehlende Pflicht- und Abrechnungsangaben gleich als leere Felder anbieten
  const known = new Set(r.fields.map((f) => f.id)), wanted = done ? [] : [
    ...(employees ? [...r.missing.map((m) => FIELD_BY_PATH.get(m.field)?.column), ...(r.errors.some((e) => /Vorname fehlt/.test(e)) ? ["firstName"] : []), ...(r.errors.some((e) => /Nachname fehlt/.test(e)) ? ["lastName"] : [])] : []), ...added,
  ];
  const columns = RUN_COLUMNS[kind], empty = [...new Set(wanted.filter((x): x is string => !!x && !known.has(x)))];
  const extra = empty.map((x) => ({ id: x, header: columns.find((c) => c.id === x)?.header ?? x, group: "", value: "", current: "", state: "leer" as const, taken: false }));
  const same = r.fields.filter((f) => f.state === "gleich"), diff = r.fields.filter((f) => f.state !== "gleich");
  const rest = columns.filter((c) => !known.has(c.id) && !empty.includes(c.id) && !["employeeId", "status", "payFrom"].includes(c.id));
  const errors = r.errors.filter((e) => e !== r.question);
  return (
    <Card className="overflow-hidden">
      <div className="flex flex-wrap items-center gap-3 px-4 py-3">
        {!done && !r.result && !single && <input type="checkbox" className={check} checked={r.include} onChange={(e) => edit({ type: "include", line, on: e.target.checked })} aria-label={`${r.label} übernehmen`} />}
        <div className="min-w-0 flex-1 basis-52">
          <p className="break-words"><span className="font-medium">{r.label}</span>{r.matchedBy && <span className="ml-2 text-xs text-muted-foreground">erkannt über {r.matchedBy}</span>}</p>
          {!body && summary(r) && <p className="text-sm break-words text-muted-foreground">{summary(r)}</p>}
        </div>
        <Badge variant={variant}>{text}</Badge>
        {r.result?.exists && employees && canOpen && <Button size="sm" variant="outline" asChild><Link href={`/mitarbeiter/${r.result.entityId}`}>Personalakte öffnen</Link></Button>}
        {!r.result && !single && <Button size="sm" variant="outline" onClick={onToggle} aria-expanded={open}>{open ? "Schließen" : done ? "Ansehen" : "Prüfen"}</Button>}
      </div>
      {body && (
        <div className="grid gap-3 border-t px-4 py-4">
          {r.question && !done && (
            <Alert variant="warning"><HelpCircle /><AlertDescription className="grid gap-2 text-foreground">
              <p>{r.question}</p>
              <div className="flex flex-wrap gap-2">
                {r.candidates.filter(nameOf).map((c) => <Button key={c} size="sm" onClick={() => edit({ type: "target", line, value: c })}>{r.candidates.length > 1 ? nameOf(c) : `Ja, ${nameOf(c)}`}</Button>)}
                <Button size="sm" variant="outline" onClick={() => edit({ type: "target", line, value: "neu" })}>{r.candidates.length > 1 ? "Neuen Mitarbeiter anlegen" : "Nein, neuen Mitarbeiter anlegen"}</Button>
              </div>
            </AlertDescription></Alert>
          )}
          {errors.length > 0 && <Alert variant="destructive"><AlertCircle /><AlertDescription className="text-foreground">{errors.map((e) => <p key={e}>{e}</p>)}</AlertDescription></Alert>}
          {r.warnings.length > 0 && <Alert variant="warning"><AlertTriangle /><AlertDescription className="text-foreground">{r.warnings.map((e) => <p key={e}>{e}</p>)}</AlertDescription></Alert>}
          {diff.length + extra.length > 0 ? (
            <table className="stack-table w-full text-sm">
              <thead><tr className="border-b text-left text-xs text-muted-foreground"><th className="py-2 pr-3 font-medium">Angabe</th>{r.existingId && <th className="py-2 pr-3 font-medium">Bisher</th>}<th className="py-2 pr-3 font-medium">Aus der Datei</th>{!done && <th className="py-2 font-medium">Übernehmen</th>}</tr></thead>
              <tbody className="divide-y">{[...diff, ...extra].map((f) => <FieldRow key={f.id} line={line} f={f} done={done} compare={!!r.existingId} insurers={insurers} edit={edit} focus={added.at(-1) === f.id} />)}</tbody>
            </table>
          ) : <p className="text-sm text-muted-foreground">Keine Abweichungen zum gespeicherten Stand.</p>}
          {same.length > 0 && (
            <details className="text-sm"><summary className="cursor-pointer pointer-coarse:py-3 text-muted-foreground">{same.length === 1 ? "1 übereinstimmende Angabe" : `${same.length} übereinstimmende Angaben`}</summary>
              <dl className="mt-2 grid gap-x-6 gap-y-1 sm:grid-cols-2">{same.map((f) => <div key={f.id} className="flex flex-wrap gap-x-2"><dt className="text-muted-foreground">{f.header}:</dt><dd className="break-words">{f.value}</dd></div>)}</dl>
            </details>
          )}
          {!done && (
            <div className="flex flex-wrap items-end gap-3">
              {employees && (
                <div className="grid min-w-56 flex-1 gap-1.5"><Label htmlFor={`target-${line}`}>Gehört zu</Label>
                  <NativeSelect id={`target-${line}`} value={r.question ? "auto" : r.target} onChange={(e) => edit({ type: "target", line, value: e.target.value })}>
                    <option value="auto">{r.question ? "– bitte wählen –" : r.target !== "auto" ? "automatisch erkennen" : r.existingId ? `${nameOf(r.existingId)} (automatisch erkannt)` : "neuer Mitarbeiter (automatisch erkannt)"}</option>
                    <option value="neu">Neuen Mitarbeiter anlegen</option>
                    {people.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.personnelNumber})</option>)}
                  </NativeSelect>
                </div>
              )}
              {rest.length > 0 && (
                <div className="grid min-w-56 flex-1 gap-1.5"><Label htmlFor={`add-${line}`}>Weitere Angabe ergänzen</Label>
                  <NativeSelect id={`add-${line}`} value="" onChange={(e) => { if (e.target.value) setAdded((l) => [...l, e.target.value]); }}><option value="">– wählen –</option>{rest.map((c) => <option key={c.id} value={c.id}>{c.header}</option>)}</NativeSelect>
                </div>
              )}
              {r.ready && !single && <Button variant="secondary" disabled={pending} onClick={() => run(() => applyImportAction(id, [line]))}>{pending && <Loader2 className="animate-spin" />} Nur diesen übernehmen</Button>}
            </div>
          )}
        </div>
      )}
    </Card>
  );
}

function FieldRow({ line, f, done, compare, insurers, edit, focus }: { line: number; f: Omit<FieldView, "state"> & { state: FieldState | "leer" }; done: boolean; compare: boolean; insurers: string[]; edit: Edit; focus: boolean }) {
  const def = FIELD_OF_COLUMN.get(f.id), id = `v${line}-${f.id}`;
  const list = f.id === "insurer" ? insurers : def?.kind === "select" ? (def.options ?? []).filter(([k]) => k !== "" && k !== "0").map(([, t]) => t) : [];
  const note = f.state === "leer" ? FIELD_STATE.leer : [f.state === "neu" && !compare ? "" : FIELD_STATE[f.state], f.message].filter(Boolean).join(": ");
  const tone = f.state === "widerspruch" || f.state === "pruefen" || f.state === "leer" ? "text-[oklch(0.45_0.11_65)]" : f.state === "unlesbar" ? "text-destructive" : "text-muted-foreground";
  return (
    <tr>
      <td className="stack-full py-2 pr-3 font-medium">{f.header}</td>
      {compare && <td data-label="Bisher" className="stack-full py-2 pr-3 break-words text-muted-foreground">{f.current || "–"}</td>}
      <td className="stack-full py-2 pr-3">
        {done ? <span className="break-words">{f.value}</span> : (
          <>
            <Input
              key={f.value} id={id} defaultValue={f.value} list={list.length ? `${id}-liste` : undefined} aria-label={f.header} autoComplete="off" autoFocus={focus} className="md:max-w-md"
              onBlur={(e) => { const v = e.target.value.trim(); if (v !== f.value) edit({ type: "cell", line, field: f.id, value: v }); }}
              onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); e.currentTarget.blur(); } }}
            />
            {list.length > 0 && <datalist id={`${id}-liste`}>{list.map((x) => <option key={x} value={x} />)}</datalist>}
          </>
        )}
        {note && <p className={cn("mt-1 text-xs", tone)}>{note}</p>}
      </td>
      {!done && (
        <td className="stack-full py-2">
          {f.state !== "leer" && f.state !== "unlesbar" && (
            <label className="flex min-h-9 items-center gap-2 text-sm pointer-coarse:min-h-11">
              <input type="checkbox" className={check} checked={f.taken} onChange={(e) => edit({ type: "take", line, field: f.id, on: e.target.checked })} aria-label={`${f.header} übernehmen`} />
              {f.state === "widerspruch" ? "neuen Wert nehmen" : f.state === "pruefen" ? "ist richtig" : <span className="md:sr-only">übernehmen</span>}
            </label>
          )}
        </td>
      )}
    </tr>
  );
}
