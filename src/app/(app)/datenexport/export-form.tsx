"use client";

import * as React from "react";
import { Download, FileArchive, FileSpreadsheet, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { downloadPost, useBusy } from "@/components/download";
import { Segments } from "@/components/selection";
import type { DatasetInfo, ExportPreview, ExportRequest } from "@/server/services/export";
import { previewExportAction } from "./actions";

const SCOPE = { alle: "Alle", aktiv: "Aktive", ausgeschieden: "Ausgeschiedene", archiviert: "Archivierte", auswahl: "Einzelne auswählen" } as const;
const WITH_DRAFTS = ["payslips", "yearly", "wageLines", "wageTypes"];
const check = "size-4 shrink-0 cursor-pointer accent-[var(--primary)] pointer-coarse:size-6";
const line = "flex min-h-8 cursor-pointer items-center gap-2 text-sm pointer-coarse:min-h-11";
type Scope = keyof typeof SCOPE;

export function ExportForm({ datasets, people, year, initial, payslips }: { datasets: DatasetInfo[]; people: { id: string; name: string; personnelNumber: string }[]; year: number; initial: { sets: string[]; employeeIds: string[] }; payslips: boolean }) {
  const [sets, setSets] = React.useState(initial.sets), [scope, setScope] = React.useState<Scope>(initial.employeeIds.length ? "auswahl" : "alle"), [ids, setIds] = React.useState(initial.employeeIds);
  const [from, setFrom] = React.useState(`${year}-01`), [to, setTo] = React.useState(`${year}-12`), [format, setFormat] = React.useState<"XLSX" | "CSV" | "PDF">("XLSX"), [drafts, setDrafts] = React.useState(false);
  const [columns, setColumns] = React.useState<Record<string, string[]>>({}), [shown, setShown] = React.useState(initial.sets[0] ?? ""), [preview, setPreview] = React.useState<ExportPreview | null>(null), [error, setError] = React.useState("");
  const [busy, run] = useBusy(), [loading, setLoading] = React.useState(false);
  const chosen = datasets.filter((d) => sets.includes(d.key)), show = chosen.some((d) => d.key === shown) ? shown : chosen[0]?.key ?? "", groups = [...new Set(datasets.map((d) => d.group))];
  const who = chosen.some((d) => d.usesEmployees), period = chosen.some((d) => d.usesPeriod);
  const request = React.useMemo<ExportRequest>(() => ({ sets, scope, employeeIds: scope === "auswahl" ? ids : [], from: from || `${year}-01`, to: to || `${year}-12`, drafts, columns, format }), [sets, scope, ids, from, to, drafts, columns, format, year]);

  // Vorschau nach jeder Änderung neu laden (kurz gesammelt); veraltete Antworten werden verworfen
  const previewKey = JSON.stringify({ ...request, format: "", sets: "", show });
  React.useEffect(() => {
    if (!show) return;
    let current = true;
    const timer = setTimeout(async () => {
      setLoading(true);
      try {
        const res = await previewExportAction(request, show);
        if (!current) return;
        setPreview(res.ok ? res.data ?? null : null);
        setError(res.ok ? "" : res.error);
      } catch { if (current) setError("Der Server ist gerade nicht erreichbar."); }
      if (current) setLoading(false);
    }, 200);
    return () => { current = false; clearTimeout(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `previewKey` fasst alles zusammen, was die Vorschau ändert
  }, [previewKey]);

  const view = preview?.key === show ? preview : null, picked = new Set(columns[show] ?? view?.picked ?? []);
  const shownColumns = view?.columns.filter((c) => view.picked.includes(c.id)) ?? [];
  const toggleColumn = (id: string, on: boolean) => { if (view) setColumns((c) => ({ ...c, [show]: view.columns.map((x) => x.id).filter((x) => (x === id ? on : picked.has(x))) })); };
  const empty = chosen.find((d) => columns[d.key]?.length === 0);
  return (
    <div className="grid items-start gap-6 lg:grid-cols-[17rem_minmax(0,1fr)]">
      <Card>
        <CardHeader><CardTitle>Daten</CardTitle></CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2 lg:grid-cols-1">
          {groups.map((g) => (
            <fieldset key={g}>
              <legend className="mb-1 text-xs font-medium text-muted-foreground">{g}</legend>
              {datasets.filter((d) => d.group === g).map((d) => (
                <label key={d.key} className={line} title={d.hint}><input type="checkbox" className={check} checked={sets.includes(d.key)} onChange={(e) => { const on = e.target.checked; setSets((s) => (on ? [...s, d.key] : s.filter((k) => k !== d.key))); if (on) setShown(d.key); }} /> {d.title}</label>
              ))}
            </fieldset>
          ))}
        </CardContent>
      </Card>
      <div className="grid min-w-0 gap-6">
        <Card>
          <CardContent className="grid gap-4 pt-5">
            <div className="flex flex-wrap items-end gap-4">
              {who && <div className="grid w-full gap-1.5 sm:w-48"><Label htmlFor="exp-scope">Mitarbeiter</Label><NativeSelect id="exp-scope" value={scope} onChange={(e) => setScope(e.target.value as Scope)}>{Object.entries(SCOPE).map(([k, t]) => <option key={k} value={k}>{t}</option>)}</NativeSelect></div>}
              {period && <><div className="grid gap-1.5"><Label htmlFor="exp-from">Von Monat</Label><Input id="exp-from" type="month" value={from} onChange={(e) => setFrom(e.target.value)} className="w-40" /></div><div className="grid gap-1.5"><Label htmlFor="exp-to">Bis Monat</Label><Input id="exp-to" type="month" value={to} onChange={(e) => setTo(e.target.value)} className="w-40" /></div></>}
              <div className="grid gap-1.5"><Label htmlFor="exp-format">Format</Label><NativeSelect id="exp-format" value={format} onChange={(e) => setFormat(e.target.value as typeof format)}><option value="XLSX">Excel (XLSX)</option><option value="CSV">CSV</option><option value="PDF">PDF</option></NativeSelect></div>
              <Button disabled={busy || !chosen.length || !!empty || (who && scope === "auswahl" && !ids.length)} onClick={() => run(() => downloadPost("/api/export", request, "Export"))}>{busy ? <Loader2 className="animate-spin" /> : <Download />} {chosen.length > 1 ? `${chosen.length} Tabellen exportieren` : "Exportieren"}</Button>
            </div>
            {who && scope === "auswahl" && (
              <div role="group" aria-label="Mitarbeiter auswählen" className="grid max-h-56 gap-x-4 overflow-y-auto rounded-md border p-3 sm:grid-cols-2 xl:grid-cols-3">
                {people.map((p) => <label key={p.id} className={line}><input type="checkbox" className={check} checked={ids.includes(p.id)} onChange={(e) => { const on = e.target.checked; setIds((s) => (on ? [...s, p.id] : s.filter((x) => x !== p.id))); }} /> {p.name} ({p.personnelNumber})</label>)}
              </div>
            )}
            {chosen.some((d) => WITH_DRAFTS.includes(d.key)) && <label className={line}><input type="checkbox" className={check} checked={drafts} onChange={(e) => setDrafts(e.target.checked)} /> Auch berechnete Entwürfe</label>}
            {empty && <p className="text-sm text-destructive">Bitte für „{empty.title}“ mindestens eine Spalte auswählen.</p>}
          </CardContent>
        </Card>
        {!show ? <Card className="p-6 text-sm text-muted-foreground">Bitte auswählen, welche Daten exportiert werden sollen.</Card> : (
          <Card>
            <CardHeader className="flex flex-row flex-wrap items-center gap-3">
              <CardTitle>Vorschau</CardTitle>
              {chosen.length > 1 ? <Segments label="Tabelle" value={show} onChange={setShown} options={chosen.map((d) => [d.key, d.title])} /> : <span className="text-sm text-muted-foreground">{chosen[0]!.title}</span>}
              {loading && <Loader2 className="size-4 animate-spin text-muted-foreground" aria-label="wird geladen" />}
            </CardHeader>
            {error && <CardContent><p className="text-sm text-destructive">{error}</p></CardContent>}
            {view && !error && (
              <>
                <CardContent className="grid gap-3">
                  <details>
                    <summary className="cursor-pointer text-sm pointer-coarse:py-3 font-medium">Spalten auswählen ({picked.size} von {view.columns.length})</summary>
                    <div className="mt-3 grid gap-3">
                      <div><Button size="sm" variant="outline" onClick={() => setColumns((c) => ({ ...c, [show]: picked.size === view.columns.length ? [] : view.columns.map((x) => x.id) }))}>{picked.size === view.columns.length ? "Alle abwählen" : "Alle auswählen"}</Button></div>
                      {[...new Set(view.columns.map((c) => c.group))].map((g) => (
                        <fieldset key={g}>{g && <legend className="mb-1 text-xs font-medium text-muted-foreground">{g}</legend>}
                          <div className="grid gap-x-4 sm:grid-cols-2 xl:grid-cols-3">{view.columns.filter((c) => c.group === g).map((c) => <label key={c.id} className={line}><input type="checkbox" className={check} checked={picked.has(c.id)} onChange={(e) => toggleColumn(c.id, e.target.checked)} /> {c.header}</label>)}</div>
                        </fieldset>
                      ))}
                    </div>
                  </details>
                  <p className="text-sm text-muted-foreground">{view.total === 0 ? "Für diese Auswahl gibt es keine Daten." : `${view.total} ${view.total === 1 ? "Zeile" : "Zeilen"}${view.total > view.rows.length ? `, die ersten ${view.rows.length} werden angezeigt` : ""}`}</p>
                </CardContent>
                {view.rows.length > 0 && view.picked.length > 0 && (
                  <Table>
                    <TableHeader><TableRow>{shownColumns.map((c) => <TableHead key={c.id} className={c.numeric ? "text-right" : undefined}>{c.header}</TableHead>)}</TableRow></TableHeader>
                    <TableBody>{view.rows.map((r, i) => <TableRow key={i}>{shownColumns.map((c, k) => <TableCell key={c.id} className={c.numeric ? "text-right tabular" : "max-w-72 truncate"} title={r[k]}>{r[k]}</TableCell>)}</TableRow>)}</TableBody>
                  </Table>
                )}
              </>
            )}
          </Card>
        )}
        <Card>
          <CardHeader><CardTitle>Alles auf einmal</CardTitle></CardHeader>
          <CardContent className="flex flex-wrap gap-2">
            <Button variant="outline" className="h-auto min-h-10 max-w-full whitespace-normal py-2" asChild><a href="/api/export/vollstaendig"><FileSpreadsheet /> Vollständiger Systemexport (Excel)</a></Button>
            {payslips && <Button variant="outline" className="h-auto min-h-10 max-w-full whitespace-normal py-2" asChild><a href="/api/export/lohnabrechnungen"><FileArchive /> Alle Lohnabrechnungen (PDF)</a></Button>}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
