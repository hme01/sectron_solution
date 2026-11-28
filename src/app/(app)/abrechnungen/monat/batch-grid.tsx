"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Calculator, CheckCircle2, FileText, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { PayslipStatusBadge } from "@/components/status-badges";
import type { ClientActionResult } from "@/components/forms";

export interface BatchRow {
  employeeId: string;
  personnelNumber: string;
  name: string;
  typeLabel: string;
  payType: string | null;
  payslipId: string | null;
  lockVersion: number | null;
  status: string | null;
  payout: number | null;
  blocking: number;
  warnings: number;
  time: Record<string, number>;
}

interface RowResult {
  employeeId: string;
  payslipId: string | null;
  ok: boolean;
  message: string;
}

const FIELDS: { key: string; label: string; short: string }[] = [
  { key: "regularHours", label: "Reguläre Stunden", short: "Std." },
  { key: "overtimeHours", label: "Überstunden", short: "Überst." },
  { key: "sundayHours", label: "Sonntagsstunden", short: "So." },
  { key: "holidayHours", label: "Feiertagsstunden", short: "Feiert." },
  { key: "nightHours", label: "Nachtstunden", short: "Nacht" },
  { key: "vacationDays", label: "Urlaubstage", short: "Url." },
  { key: "sickDays", label: "Krankheitstage", short: "Krank" },
];

const parse = (s: string) => {
  const t = s.trim();
  if (!t) return 0;
  const n = Number(t.includes(",") ? t.replace(/\./g, "").replace(",", ".") : t);
  return Number.isFinite(n) && n >= 0 ? n : NaN;
};
const fmt = (n: number | undefined) => (!n ? "" : String(n).replace(".", ","));
const eur = (n: number | null) => (n === null ? "–" : n.toLocaleString("de-DE", { style: "currency", currency: "EUR" }));
const EDITABLE = (s: string | null) => s === null || s === "DRAFT" || s === "CALCULATED" || s === "CHECKED";

export function BatchGrid({
  rows, perms, calculate, check, finalize,
}: {
  rows: BatchRow[];
  perms: { create: boolean; check: boolean; finalize: boolean };
  calculate: (rowsJson: string, copyPrevious: boolean) => Promise<ClientActionResult<RowResult[]>>;
  check: (acknowledge: boolean) => Promise<ClientActionResult<RowResult[]>>;
  finalize: () => Promise<ClientActionResult<RowResult[]>>;
}) {
  const router = useRouter();
  const [values, setValues] = React.useState<Record<string, Record<string, string>>>(() =>
    Object.fromEntries(rows.map((r) => [r.employeeId, Object.fromEntries(FIELDS.map((f) => [f.key, fmt(r.time[f.key])]))])),
  );
  const [selected, setSelected] = React.useState<Set<string>>(() => new Set(rows.filter((r) => EDITABLE(r.status)).map((r) => r.employeeId)));
  const [copyPrevious, setCopyPrevious] = React.useState(true);
  const [ack, setAck] = React.useState(false);
  const [results, setResults] = React.useState<RowResult[] | null>(null);
  const [pending, start] = React.useTransition();

  const nameOf = (id: string) => rows.find((r) => r.employeeId === id)?.name ?? id;
  const run = (fn: () => Promise<ClientActionResult<RowResult[]>>) =>
    start(async () => {
      const res = await fn();
      if (res.ok) {
        toast.success(res.message ?? "Erledigt");
        setResults(res.data ?? []);
        router.refresh();
      } else toast.error(res.error);
    });

  function onCalculate() {
    const payload: { employeeId: string; payslipId: string | null; lockVersion: number | null; time: Record<string, number> }[] = [];
    for (const r of rows) {
      if (!selected.has(r.employeeId) || !EDITABLE(r.status)) continue;
      const time: Record<string, number> = {};
      for (const f of FIELDS) {
        const n = parse(values[r.employeeId]?.[f.key] ?? "");
        if (Number.isNaN(n)) {
          toast.error(`${r.name}: ungültiger Wert bei „${f.label}“.`);
          return;
        }
        time[f.key] = n;
      }
      payload.push({ employeeId: r.employeeId, payslipId: r.payslipId, lockVersion: r.lockVersion, time });
    }
    if (payload.length === 0) {
      toast.error("Keine bearbeitbaren Zeilen ausgewählt.");
      return;
    }
    run(() => calculate(JSON.stringify(payload), copyPrevious));
  }

  const editableRows = rows.filter((r) => EDITABLE(r.status));
  const selectedEditable = editableRows.filter((r) => selected.has(r.employeeId)).length;
  const counts = {
    calculated: rows.filter((r) => r.status === "CALCULATED").length,
    checked: rows.filter((r) => r.status === "CHECKED").length,
    finalized: rows.filter((r) => r.status === "FINALIZED").length,
  };

  return (
    <div className="grid gap-6">
      {/* Smartphone: eine Karte je Mitarbeiter */}
      <div className="grid gap-3 md:hidden">
        {rows.map((r) => {
          const editable = EDITABLE(r.status) && perms.create;
          return (
            <Card key={r.employeeId} className="p-4">
              <div className="flex items-start gap-3">
                <input
                  type="checkbox"
                  aria-label={`${r.name} auswählen`}
                  disabled={!editable}
                  checked={selected.has(r.employeeId)}
                  onChange={(e) => setSelected((s) => { const n = new Set(s); if (e.target.checked) n.add(r.employeeId); else n.delete(r.employeeId); return n; })}
                  className="mt-0.5 size-6 shrink-0"
                />
                <div className="min-w-0 flex-1">
                  <div className="font-medium">{r.name}</div>
                  <div className="text-xs text-muted-foreground">{r.personnelNumber} · {r.typeLabel}{r.payType === "SALARY" ? " · Gehalt" : ""}</div>
                </div>
                <div className="text-right">
                  {r.status ? <PayslipStatusBadge status={r.status} /> : <span className="text-xs text-muted-foreground">offen</span>}
                  <div className="mt-1 text-sm font-medium tabular">{eur(r.payout)}</div>
                </div>
              </div>
              {(r.blocking > 0 || (r.warnings > 0 && r.status === "CALCULATED")) && (
                <p className={`mt-2 text-xs ${r.blocking ? "text-destructive" : "text-[oklch(0.55_0.13_65)]"}`}>{r.blocking ? `${r.blocking} blockierende(r) Hinweis(e)` : `${r.warnings} Warnung(en)`}</p>
              )}
              <div className="mt-3 grid grid-cols-2 gap-2 min-[400px]:grid-cols-3">
                {FIELDS.map((f) => (
                  <label key={f.key} className="grid gap-1 text-xs text-muted-foreground">
                    {f.label}
                    <input
                      inputMode="decimal"
                      disabled={!editable}
                      value={values[r.employeeId]?.[f.key] ?? ""}
                      onChange={(e) => setValues((v) => ({ ...v, [r.employeeId]: { ...v[r.employeeId], [f.key]: e.target.value } }))}
                      className="h-11 w-full min-w-0 rounded-md border border-input bg-card px-2 text-right text-base text-foreground disabled:bg-muted/50 disabled:text-muted-foreground"
                      placeholder={r.payType === "SALARY" && f.key === "regularHours" ? "–" : "0"}
                    />
                  </label>
                ))}
              </div>
              {r.payslipId && (
                <Button variant="outline" size="sm" className="mt-3 w-full" asChild><Link href={`/abrechnungen/${r.payslipId}`}>Details</Link></Button>
              )}
            </Card>
          );
        })}
      </div>

      {/* Tablet, Laptop, PC, TV: Tabelle */}
      <Card className="hidden md:block">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-muted/50 text-xs uppercase tracking-wide text-muted-foreground">
              <tr>
                <th className="px-3 py-2 text-left">
                  <input
                    type="checkbox"
                    aria-label="Alle auswählen"
                    disabled={editableRows.length === 0}
                    checked={editableRows.length > 0 && editableRows.every((r) => selected.has(r.employeeId))}
                    onChange={(e) => setSelected(e.target.checked ? new Set(rows.filter((r) => EDITABLE(r.status)).map((r) => r.employeeId)) : new Set())}
                  />
                </th>
                <th className="px-3 py-2 text-left">Mitarbeiter</th>
                {FIELDS.map((f) => <th key={f.key} className="px-2 py-2 text-right" title={f.label}>{f.short}</th>)}
                <th className="px-3 py-2 text-left">Status</th>
                <th className="px-3 py-2 text-right">Auszahlung</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const editable = EDITABLE(r.status) && perms.create;
                return (
                  <tr key={r.employeeId} className="border-t align-middle">
                    <td className="px-3 py-2">
                      <input
                        type="checkbox"
                        aria-label={`${r.name} auswählen`}
                        disabled={!editable}
                        checked={selected.has(r.employeeId)}
                        onChange={(e) => setSelected((s) => { const n = new Set(s); if (e.target.checked) n.add(r.employeeId); else n.delete(r.employeeId); return n; })}
                      />
                    </td>
                    <td className="px-3 py-2">
                      <div className="font-medium">{r.name}</div>
                      <div className="text-xs text-muted-foreground">{r.personnelNumber} · {r.typeLabel}{r.payType === "SALARY" ? " · Gehalt" : ""}</div>
                    </td>
                    {FIELDS.map((f) => (
                      <td key={f.key} className="px-1 py-2">
                        <input
                          aria-label={`${r.name}: ${f.label}`}
                          inputMode="decimal"
                          disabled={!editable}
                          value={values[r.employeeId]?.[f.key] ?? ""}
                          onChange={(e) => setValues((v) => ({ ...v, [r.employeeId]: { ...v[r.employeeId], [f.key]: e.target.value } }))}
                          className="h-8 w-16 rounded-md border border-input bg-card px-2 text-right text-sm disabled:bg-muted/50 disabled:text-muted-foreground"
                          placeholder={r.payType === "SALARY" && f.key === "regularHours" ? "–" : "0"}
                        />
                      </td>
                    ))}
                    <td className="px-3 py-2">
                      {r.status ? <PayslipStatusBadge status={r.status} /> : <span className="text-xs text-muted-foreground">offen</span>}
                      {r.blocking > 0 && <div className="text-xs text-destructive">{r.blocking} blockierend</div>}
                      {r.blocking === 0 && r.warnings > 0 && r.status === "CALCULATED" && <div className="text-xs text-[oklch(0.55_0.13_65)]">{r.warnings} Warnung(en)</div>}
                    </td>
                    <td className="px-3 py-2 text-right tabular">{eur(r.payout)}</td>
                    <td className="px-3 py-2 text-right">
                      {r.payslipId && <Button variant="ghost" size="sm" asChild><Link href={`/abrechnungen/${r.payslipId}`}>Details</Link></Button>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>

      <div className="grid gap-4 lg:grid-cols-3">
        {perms.create && (
          <Card>
            <CardHeader>
              <CardTitle>1. Speichern & berechnen</CardTitle>
              <CardDescription>Für alle ausgewählten Zeilen. Gehälter werden automatisch angesetzt; zusätzliche Lohnarten über „Details“.</CardDescription>
            </CardHeader>
            <CardContent className="grid gap-3">
              <label className="flex items-start gap-2 text-sm">
                <input type="checkbox" className="mt-0.5" checked={copyPrevious} onChange={(e) => setCopyPrevious(e.target.checked)} />
                Wiederkehrende Lohnarten aus dem Vormonat übernehmen (nur wenn noch keine erfasst; ohne Einmalzahlungen und Vorschüsse)
              </label>
              <Button onClick={onCalculate} disabled={pending || selectedEditable === 0}>{pending ? <Loader2 className="animate-spin" /> : <Calculator />} Ausgewählte berechnen ({selectedEditable})</Button>
            </CardContent>
          </Card>
        )}
        {perms.check && (
          <Card>
            <CardHeader>
              <CardTitle>2. Prüfen</CardTitle>
              <CardDescription>{counts.calculated} berechnete Abrechnung(en). Blockierende Fälle werden übersprungen.</CardDescription>
            </CardHeader>
            <CardContent className="grid gap-3">
              <label className="flex items-start gap-2 text-sm">
                <input type="checkbox" className="mt-0.5" checked={ack} onChange={(e) => setAck(e.target.checked)} />
                Ich habe die Warnhinweise der betroffenen Abrechnungen geprüft.
              </label>
              <Button variant="outline" disabled={pending || counts.calculated === 0} onClick={() => run(() => check(ack))}><CheckCircle2 /> Alle berechneten prüfen</Button>
            </CardContent>
          </Card>
        )}
        {perms.finalize && (
          <Card>
            <CardHeader>
              <CardTitle>3. Abschließen</CardTitle>
              <CardDescription>{counts.checked} geprüfte Abrechnung(en) · {counts.finalized} bereits abgeschlossen. PDFs werden archiviert.</CardDescription>
            </CardHeader>
            <CardContent>
              <Button
                variant="outline"
                disabled={pending || counts.checked === 0}
                onClick={() => { if (window.confirm(`${counts.checked} geprüfte Abrechnung(en) endgültig abschließen?`)) run(finalize); }}
              >
                <FileText /> Alle geprüften abschließen
              </Button>
            </CardContent>
          </Card>
        )}
      </div>

      {results && (
        <Card>
          <CardHeader><CardTitle>Ergebnis</CardTitle></CardHeader>
          <CardContent>
            <ul className="divide-y text-sm">
              {results.map((r, i) => (
                <li key={i} className="flex items-center justify-between gap-4 py-2">
                  <span className="font-medium">{nameOf(r.employeeId)}</span>
                  <span className={r.ok ? "text-success" : "text-destructive"}>{r.message}</span>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
