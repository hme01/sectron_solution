"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { AlertTriangle, Check, CircleAlert, Loader2, RefreshCw, Save, Trash2 } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import type { Recognized } from "@/lib/import/recognize";
import { applyImportAction, discardImportAction, saveImportDraftAction } from "../actions";

export interface PreviewColumn { id: string; header: string; help: string; group?: string }

export interface PreviewRow {
  line: number;
  action: "new" | "update" | "unchanged" | "error";
  label: string;
  errors: string[];
  warnings: string[];
  changes: { header: string; from: string; to: string }[];
  defaults: { header: string; value: string }[];
  needsConfirmation: boolean;
  include: boolean;
  confirmed: boolean;
  values: Record<string, string>;
  hints: Record<string, Recognized> | null;
}

export interface PreviewProps {
  runId: string;
  kind: "EMPLOYEES" | "INSURERS";
  isPdf: boolean;
  fingerprint: string;
  columns: PreviewColumn[];
  rows: PreviewRow[];
  fileErrors: string[];
  notes: string[];
  ignoredColumns: string[];
  validFrom: string;
  updateInsuredRates: boolean;
  affected: { insurer: string; rate: number; employees: { id: string; label: string; current: number }[] }[];
  newInsurers: string[];
}

/** Felder, die immer angezeigt werden; fehlende Angaben werden bei Neuanlagen markiert. */
const IMPORTANT: Record<PreviewProps["kind"], string[]> = {
  EMPLOYEES: ["firstName", "lastName", "birthDate", "street", "zip", "city", "entryDate", "employmentType", "payType", "monthlySalary", "hourlyWage", "weeklyHours",
    "taxId", "taxClass", "childAllowances", "denomination", "svNumber", "insurer", "accountHolder", "iban"],
  INSURERS: ["name", "betriebsnummer", "ik", "additionalRate", "u1Rate", "u2Rate", "insolvencyRate", "validFrom", "validTo"],
};

const ACTION_BADGE = {
  new: <Badge variant="success">Neu anlegen</Badge>,
  update: <Badge>Änderung</Badge>,
  unchanged: <Badge variant="secondary">Unverändert</Badge>,
  error: <Badge variant="destructive">Fehler – wird nicht übernommen</Badge>,
} as const;

const selectable = (r: PreviewRow) => r.action === "new" || r.action === "update";
const percent = (v: number) => `${v.toLocaleString("de-DE", { minimumFractionDigits: 2 })} %`;

type Editable = Record<number, { values: Record<string, string>; include: boolean; confirmed: boolean }>;

const editableFrom = (rows: PreviewRow[]): Editable => Object.fromEntries(rows.map((r) => [r.line, { values: { ...r.values }, include: r.include, confirmed: r.confirmed }]));

export function ImportPreview(props: PreviewProps) {
  const { runId, kind, columns, rows } = props;
  const router = useRouter();
  const [edit, setEdit] = React.useState<Editable>(() => editableFrom(rows));
  const [validFrom, setValidFrom] = React.useState(props.validFrom);
  const [updateRates, setUpdateRates] = React.useState(props.updateInsuredRates);
  const [dirty, setDirty] = React.useState(false);
  const [pending, startTransition] = React.useTransition();

  const state = (row: PreviewRow) => edit[row.line] ?? { values: row.values, include: row.include, confirmed: row.confirmed };
  function change(row: PreviewRow, patch: Partial<Editable[number]>) {
    setEdit((all) => ({ ...all, [row.line]: { ...state(row), ...patch } }));
    setDirty(true);
  }

  const chosen = rows.filter((r) => selectable(r) && state(r).include);
  const counts = { new: rows.filter((r) => r.action === "new").length, update: rows.filter((r) => r.action === "update").length, unchanged: rows.filter((r) => r.action === "unchanged").length, error: rows.filter((r) => r.action === "error").length };

  function save() {
    startTransition(async () => {
      const res = await saveImportDraftAction(runId, {
        rows: rows.map((r) => {
          const s = state(r);
          const values = Object.fromEntries(columns.map((c) => [c.id, s.values[c.id] ?? ""]));
          return { line: r.line, values, include: s.include, confirmed: s.confirmed };
        }),
        ...(kind === "EMPLOYEES" ? { validFrom } : { updateInsuredRates: updateRates }),
      });
      if (res.ok) {
        setDirty(false);
        router.refresh();
      } else toast.error(res.error);
    });
  }

  function apply() {
    const created = chosen.filter((r) => r.action === "new").length;
    const updated = chosen.length - created;
    const what = kind === "EMPLOYEES" ? "Mitarbeiter" : "Krankenkassen-Einträge";
    if (!window.confirm(`Jetzt speichern?\n\n${created} ${what} neu anlegen, ${updated} ändern.${updateRates && props.affected.length ? "\nDer Zusatzbeitrag der betroffenen Versicherten wird angepasst." : ""}`)) return;
    startTransition(async () => {
      const res = await applyImportAction(runId, props.fingerprint);
      if (res.ok) {
        toast.success(res.message ?? "Import übernommen.");
        router.refresh();
      } else {
        toast.error(res.error);
        router.refresh();
      }
    });
  }

  function discard() {
    if (!window.confirm("Import verwerfen? Die hochgeladene Datei wird gelöscht, an den Stammdaten ändert sich nichts.")) return;
    startTransition(async () => {
      const res = await discardImportAction(runId);
      if (res.ok) {
        toast.success(res.message ?? "Verworfen.");
        router.push("/datenimport");
      } else toast.error(res.error);
    });
  }

  return (
    <div className="grid gap-4">
      {props.fileErrors.length > 0 && (
        <Alert variant="destructive"><CircleAlert /><div><AlertTitle>Die Datei kann so nicht übernommen werden</AlertTitle><AlertDescription>{props.fileErrors.join(" ")}</AlertDescription></div></Alert>
      )}
      {(props.notes.length > 0 || props.ignoredColumns.length > 0 || props.newInsurers.length > 0) && (
        <Alert variant="warning">
          <AlertTriangle />
          <AlertDescription className="text-foreground">
            <ul className="grid gap-1">
              {props.notes.map((n) => <li key={n}>{n}</li>)}
              {props.ignoredColumns.length > 0 && <li>Nicht zugeordnete Spalten (werden ignoriert): {props.ignoredColumns.join(", ")}</li>}
              {props.newInsurers.length > 0 && <li>Diese Krankenkassen werden neu angelegt: {props.newInsurers.join(", ")}</li>}
            </ul>
          </AlertDescription>
        </Alert>
      )}

      <div className="flex flex-wrap gap-2 text-sm">
        <Badge variant="success">{counts.new} neu</Badge>
        <Badge>{counts.update} Änderung(en)</Badge>
        <Badge variant="secondary">{counts.unchanged} unverändert</Badge>
        <Badge variant={counts.error ? "destructive" : "secondary"}>{counts.error} mit Fehlern</Badge>
      </div>

      {kind === "EMPLOYEES" && (
        <Card>
          <CardContent className="flex flex-wrap items-end gap-3 pt-4">
            <div className="grid gap-1.5">
              <Label htmlFor="validFrom">Geänderte Vergütungs- und Beschäftigungsangaben gültig ab</Label>
              <Input id="validFrom" type="date" value={validFrom} onChange={(e) => { setValidFrom(e.target.value); setDirty(true); }} className="w-48" />
            </div>
            <p className="max-w-md text-xs text-muted-foreground">Gilt nur für Änderungen an bestehenden Personalakten. Neuanlagen gelten ab dem Eintrittsdatum.</p>
          </CardContent>
        </Card>
      )}

      {props.affected.length > 0 && (
        <Card>
          <CardHeader><CardTitle>Versicherte mit abweichendem Zusatzbeitrag</CardTitle></CardHeader>
          <CardContent className="grid gap-3 text-sm">
            {props.affected.map((a) => (
              <div key={a.insurer}>
                <p className="font-medium">{a.insurer}: künftig {percent(a.rate)}</p>
                <p className="text-muted-foreground">{a.employees.map((e) => `${e.label}: ${percent(e.current)}`).join(" · ")}</p>
              </div>
            ))}
            <label className="flex items-start gap-2">
              <input type="checkbox" className="mt-0.5 size-5 accent-[var(--primary)] md:size-4" checked={updateRates} onChange={(e) => { setUpdateRates(e.target.checked); setDirty(true); }} />
              <span>Den neuen Zusatzbeitrag in diese Personalakten übernehmen. (Ohne Haken rechnet die Abrechnung weiter mit dem bisherigen Wert und warnt.)</span>
            </label>
          </CardContent>
        </Card>
      )}

      {rows.map((row) => (
        <RowCard key={row.line} row={row} state={state(row)} columns={columns} kind={kind} isPdf={props.isPdf} onChange={(patch) => change(row, patch)} />
      ))}

      <div className="sticky bottom-0 z-10 -mx-1 flex flex-wrap items-center gap-2 border-t bg-background/95 px-1 py-3 backdrop-blur">
        <Button type="button" variant={dirty ? "default" : "outline"} onClick={save} disabled={pending || !dirty}>
          <RefreshCw /> Änderungen prüfen
        </Button>
        <Button type="button" onClick={apply} disabled={pending || dirty || !chosen.length}>
          {pending ? <Loader2 className="animate-spin" /> : <Save />} Freigeben und speichern ({chosen.length})
        </Button>
        <Button type="button" variant="ghost" onClick={discard} disabled={pending}><Trash2 /> Verwerfen</Button>
        {dirty && <p className="text-sm text-muted-foreground">Sie haben Werte geändert – bitte zuerst prüfen lassen.</p>}
      </div>
    </div>
  );
}

function RowCard({ row, state, columns, kind, isPdf, onChange }: {
  row: PreviewRow;
  state: Editable[number];
  columns: PreviewColumn[];
  kind: PreviewProps["kind"];
  isPdf: boolean;
  onChange: (patch: Partial<Editable[number]>) => void;
}) {
  const important = new Set(IMPORTANT[kind]);
  const shown = columns.filter((c) => important.has(c.id) || row.values[c.id] || row.hints?.[c.id]);
  const others = columns.filter((c) => !shown.includes(c));
  // Bei Änderungen bleiben nicht genannte Angaben unverändert – nur bei Neuanlagen „fehlt“ markieren
  const markMissing = row.action === "new" || (row.action === "error" && !row.changes.length);
  const noPay = !state.values.monthlySalary && !state.values.hourlyWage;

  const field = (c: PreviewColumn) => {
    const value = state.values[c.id] ?? "";
    const hint = row.hints?.[c.id];
    const open = hint && hint.state !== "sicher" && value !== hint.value;
    const unclear = hint && hint.state !== "sicher" && !value;
    const missing = markMissing && !value && !hint && important.has(c.id) && c.id !== "validTo" && (c.id !== "monthlySalary" && c.id !== "hourlyWage" ? true : noPay);
    const id = `f-${row.line}-${c.id}`;
    return (
      <div key={c.id} className="grid content-start gap-1">
        <Label htmlFor={id} className="flex flex-wrap items-center gap-1.5">
          {c.header}
          {hint?.state === "sicher" && value === hint.value && <Badge variant="success"><Check className="size-3" />erkannt</Badge>}
          {open && <Badge variant={hint.state === "ungueltig" ? "destructive" : "warning"}>{hint.state === "ungueltig" ? "ungültig" : "unklar – prüfen"}</Badge>}
          {missing && <Badge variant="warning">fehlt</Badge>}
        </Label>
        <Input
          id={id}
          value={value}
          title={hint?.source || c.help}
          onChange={(e) => onChange({ values: { ...state.values, [c.id]: e.target.value } })}
          className={cn(unclear && hint.state === "pruefen" && "border-warning bg-warning/5", unclear && hint.state === "ungueltig" && "border-destructive bg-destructive/5", missing && "border-warning")}
        />
        {open && (
          <div className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
            <span className="break-all">Gelesen: „{hint.value}“{hint.reason ? ` – ${hint.reason}` : ""}</span>
            {hint.state === "pruefen" && (
              <button type="button" className="min-h-8 font-medium text-primary underline underline-offset-4" onClick={() => onChange({ values: { ...state.values, [c.id]: hint.value } })}>Übernehmen</button>
            )}
          </div>
        )}
        {isPdf && hint?.source && <p className="line-clamp-2 text-xs text-muted-foreground/80">Fundstelle: {hint.source}</p>}
      </div>
    );
  };

  return (
    <Card className={cn(row.action === "error" && "border-destructive/50")}>
      <CardHeader className="gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <CardTitle className="min-w-0 break-words">{row.label}</CardTitle>
          {ACTION_BADGE[row.action]}
          <span className="text-xs text-muted-foreground">{isPdf ? "Datensatz" : "Zeile"} {row.line}</span>
        </div>
        {selectable(row) && (
          <label className="flex min-h-9 items-center gap-2 text-sm">
            <input type="checkbox" className="size-5 accent-[var(--primary)] md:size-4" checked={state.include} onChange={(e) => onChange({ include: e.target.checked })} />
            Diesen Datensatz übernehmen
          </label>
        )}
        {(row.needsConfirmation || state.confirmed) && (
          <label className="flex items-start gap-2 rounded-md border border-warning/50 bg-warning/10 p-2 text-sm">
            <input type="checkbox" className="mt-0.5 size-5 accent-[var(--primary)] md:size-4" checked={state.confirmed} onChange={(e) => onChange({ confirmed: e.target.checked })} />
            <span>Ich habe die Zuordnung geprüft (mögliche Dublette bzw. abweichende Kennung) und bestätige sie. Danach „Änderungen prüfen“.</span>
          </label>
        )}
      </CardHeader>
      <CardContent className="grid gap-4">
        {row.errors.length > 0 && (
          <ul className="grid gap-1 rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">
            {row.errors.map((e) => <li key={e} className="flex gap-2"><CircleAlert className="mt-0.5 size-4 shrink-0" />{e}</li>)}
          </ul>
        )}
        {row.warnings.length > 0 && (
          <ul className="grid gap-1 rounded-md border border-warning/40 bg-warning/10 p-3 text-sm">
            {row.warnings.map((w) => <li key={w} className="flex gap-2"><AlertTriangle className="mt-0.5 size-4 shrink-0" />{w}</li>)}
          </ul>
        )}
        {row.changes.length > 0 && (
          <div className="overflow-x-auto rounded-md border">
            <table className="w-full text-sm">
              <thead className="bg-muted/50 text-left text-xs uppercase tracking-wide text-muted-foreground"><tr><th className="p-2">Geändertes Feld</th><th className="p-2">Bisher</th><th className="p-2">Neu</th></tr></thead>
              <tbody>{row.changes.map((c) => <tr key={c.header} className="border-t"><td className="p-2 font-medium">{c.header}</td><td className="p-2 text-muted-foreground line-through">{c.from || "–"}</td><td className="p-2 font-medium">{c.to || "–"}</td></tr>)}</tbody>
            </table>
          </div>
        )}
        {row.defaults.length > 0 && (
          <p className="text-sm text-muted-foreground">Nicht aus der Datei, sondern Vorgabe des Programms: {row.defaults.map((d) => `${d.header} ${d.value}`).join(" · ")}</p>
        )}
        <details open={row.action === "error" || row.action === "new" || isPdf}>
          <summary className="cursor-pointer text-sm font-medium text-primary">Angaben ansehen und bearbeiten</summary>
          <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{shown.map(field)}</div>
          {others.length > 0 && (
            <details className="mt-3">
              <summary className="cursor-pointer text-sm text-muted-foreground">Weitere Felder ({others.length})</summary>
              <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{others.map(field)}</div>
            </details>
          )}
        </details>
      </CardContent>
    </Card>
  );
}
