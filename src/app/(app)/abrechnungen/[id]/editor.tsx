"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Calculator, Loader2, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { ClientActionResult } from "@/components/forms";

export interface WageTypeOption {
  code: string;
  name: string;
  unit: string;
  category: string;
  taxTreatment: string;
  svTreatment: string;
  defaultPercent: number | null;
  sfnKind: string | null;
}

interface TimeState {
  regularHours: number; overtimeHours: number; sundayHours: number; holidayHours: number; nightHours: number;
  vacationDays: number; sickDays: number; otherAbsenceDays: number;
  sundayPercent: number; holidayPercent: number; nightPercent: number; overtimePercent: number;
}

interface ManualItem {
  code: string; name: string; category: string; unit: string | null; quantity: number | null; rate: number | null; percent: number | null; amount: number | null;
  taxTreatment: string; svTreatment: string;
}

const parse = (s: string): number => {
  const t = s.trim();
  if (!t) return 0;
  const n = Number(t.includes(",") ? t.replace(/\./g, "").replace(",", ".") : t);
  return Number.isFinite(n) ? n : 0;
};
const fmt = (n: number | null | undefined) => (n === null || n === undefined || n === 0 ? "" : String(n).replace(".", ","));
const eur = (n: number) => n.toLocaleString("de-DE", { style: "currency", currency: "EUR" });

function NumField({ label, value, onChange, hint, disabled, suffix }: { label: string; value: number; onChange: (n: number) => void; hint?: string; disabled?: boolean; suffix?: string }) {
  const [text, setText] = React.useState(fmt(value));
  const id = React.useId();
  return (
    <div className="grid content-start gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      <div className="relative">
        <Input id={id} inputMode="decimal" value={text} disabled={disabled} onChange={(e) => { setText(e.target.value); onChange(parse(e.target.value)); }} placeholder="0" className={suffix ? "pr-10" : undefined} />
        {suffix && <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">{suffix}</span>}
      </div>
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

export function PayslipEditor({
  lockVersion, initialTime, initialItems, wageTypes, payType, hourlyRate, disabled, calculateAction,
}: {
  lockVersion: number;
  initialTime: TimeState;
  initialItems: ManualItem[];
  wageTypes: WageTypeOption[];
  payType: string;
  hourlyRate: number | null;
  disabled: boolean;
  calculateAction: (lockVersion: number, inputJson: string) => Promise<ClientActionResult>;
}) {
  const router = useRouter();
  const [time, setTime] = React.useState<TimeState>(initialTime);
  const [items, setItems] = React.useState<ManualItem[]>(initialItems);
  const [newCode, setNewCode] = React.useState("");
  const [pending, start] = React.useTransition();
  const set = (k: keyof TimeState) => (n: number) => setTime((t) => ({ ...t, [k]: n }));
  const manualTypes = wageTypes.filter((w) => !["100", "102", "120", "130", "200", "450", "451"].includes(w.code));

  function addItem() {
    const wt = wageTypes.find((w) => w.code === newCode);
    if (!wt) return;
    const hourlyUnit = wt.unit === "STD";
    setItems((xs) => [
      ...xs,
      {
        code: wt.code, name: wt.name, category: wt.category, unit: wt.unit, taxTreatment: wt.taxTreatment, svTreatment: wt.svTreatment,
        quantity: hourlyUnit ? 0 : null, rate: hourlyUnit ? hourlyRate : null, percent: wt.defaultPercent, amount: hourlyUnit ? null : 0,
      },
    ]);
    setNewCode("");
  }

  function lineAmount(it: ManualItem): number {
    if (it.amount !== null && it.unit !== "STD") return it.amount;
    const base = (it.quantity ?? 0) * (it.rate ?? 0);
    return Math.round((it.percent !== null && it.percent !== undefined && it.category === "ZUSCHLAG" ? (base * it.percent) / 100 : base) * 100) / 100;
  }

  function submit() {
    const payload = {
      time,
      manualItems: items.map((it) => ({
        code: it.code, name: it.name, category: it.category, unit: it.unit, taxTreatment: it.taxTreatment, svTreatment: it.svTreatment,
        quantity: it.unit === "STD" ? it.quantity : null,
        rate: it.unit === "STD" ? it.rate : null,
        percent: it.category === "ZUSCHLAG" ? it.percent : null,
        amount: it.unit === "STD" ? null : it.amount,
      })),
    };
    start(async () => {
      const r = await calculateAction(lockVersion, JSON.stringify(payload));
      if (r.ok) {
        toast.success(r.message ?? "Berechnet");
        router.refresh();
      } else toast.error(r.error);
    });
  }

  return (
    <div className="grid gap-6">
      <Card>
        <CardHeader>
          <CardTitle>4. Arbeitszeiten & Fehlzeiten</CardTitle>
          <CardDescription>
            {payType === "HOURLY"
              ? `Stundenlohn ${hourlyRate ? eur(hourlyRate) : "–"}. Urlaubs- und Krankheitstage werden mit Wochenstunden/5 je Tag vergütet.`
              : "Gehaltsempfänger: Das Monatsgehalt wird automatisch angesetzt (Teilmonat anteilig). Stunden dienen der Dokumentation und Zuschlagsberechnung."}
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-4">
          <NumField label="Reguläre Arbeitsstunden" value={time.regularHours} onChange={set("regularHours")} disabled={disabled} suffix="Std" />
          <NumField label="Überstunden" value={time.overtimeHours} onChange={set("overtimeHours")} disabled={disabled} suffix="Std" />
          <NumField label="Überstundenzuschlag" value={time.overtimePercent} onChange={set("overtimePercent")} disabled={disabled} suffix="%" hint="steuerpflichtig" />
          <div />
          <NumField label="Sonntagsstunden" value={time.sundayHours} onChange={set("sundayHours")} disabled={disabled} suffix="Std" />
          <NumField label="Feiertagsstunden" value={time.holidayHours} onChange={set("holidayHours")} disabled={disabled} suffix="Std" />
          <NumField label="Nachtstunden (20–6 Uhr)" value={time.nightHours} onChange={set("nightHours")} disabled={disabled} suffix="Std" />
          <div />
          <NumField label="Urlaubstage" value={time.vacationDays} onChange={set("vacationDays")} disabled={disabled} suffix="Tage" hint="aus Urlaubsverwaltung vorbelegt" />
          <NumField label="Krankheitstage" value={time.sickDays} onChange={set("sickDays")} disabled={disabled} suffix="Tage" />
          <NumField label="Sonstige Fehlzeiten" value={time.otherAbsenceDays} onChange={set("otherAbsenceDays")} disabled={disabled} suffix="Tage" />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>5. Zuschläge & weitere Lohnarten</CardTitle>
          <CardDescription>SFN-Zuschläge sind bis zu den gesetzlichen Höchstsätzen steuerfrei (§ 3b EStG). Beliebig viele weitere Lohnarten können hinzugefügt werden.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-6">
          <div className="grid gap-4 sm:grid-cols-4">
            <NumField label="Sonntagszuschlag" value={time.sundayPercent} onChange={set("sundayPercent")} disabled={disabled} suffix="%" hint="steuerfrei bis 50 %" />
            <NumField label="Feiertagszuschlag" value={time.holidayPercent} onChange={set("holidayPercent")} disabled={disabled} suffix="%" hint="steuerfrei bis 125 %" />
            <NumField label="Nachtzuschlag" value={time.nightPercent} onChange={set("nightPercent")} disabled={disabled} suffix="%" hint="steuerfrei bis 25 % (0–4 Uhr: 40 %)" />
          </div>

          <div className="overflow-x-auto rounded-lg border">
            <table className="w-full text-sm">
              <thead className="bg-muted/50 text-xs uppercase text-muted-foreground">
                <tr>
                  <th className="px-3 py-2 text-left">Lohnart</th><th className="px-3 py-2 text-left">Bezeichnung</th>
                  <th className="px-3 py-2 text-right">Menge</th><th className="px-3 py-2 text-right">Satz €</th><th className="px-3 py-2 text-right">%</th>
                  <th className="px-3 py-2 text-right">Betrag €</th><th />
                </tr>
              </thead>
              <tbody>
                {items.length === 0 && (
                  <tr><td colSpan={7} className="px-3 py-4 text-center text-muted-foreground">Keine zusätzlichen Lohnarten.</td></tr>
                )}
                {items.map((it, idx) => {
                  const upd = (patch: Partial<ManualItem>) => setItems((xs) => xs.map((x, i) => (i === idx ? { ...x, ...patch } : x)));
                  const isStd = it.unit === "STD";
                  return (
                    <tr key={idx} className="border-t">
                      <td className="px-3 py-2 tabular">{it.code}</td>
                      <td className="px-3 py-2"><Input value={it.name} disabled={disabled} onChange={(e) => upd({ name: e.target.value })} className="h-8" /></td>
                      <td className="px-3 py-2 w-24">{isStd ? <Input inputMode="decimal" defaultValue={fmt(it.quantity)} disabled={disabled} onChange={(e) => upd({ quantity: parse(e.target.value) })} className="h-8 text-right" /> : null}</td>
                      <td className="px-3 py-2 w-28">{isStd ? <Input inputMode="decimal" defaultValue={fmt(it.rate)} disabled={disabled} onChange={(e) => upd({ rate: parse(e.target.value) })} className="h-8 text-right" /> : null}</td>
                      <td className="px-3 py-2 w-20">{it.category === "ZUSCHLAG" ? <Input inputMode="decimal" defaultValue={fmt(it.percent)} disabled={disabled} onChange={(e) => upd({ percent: parse(e.target.value) })} className="h-8 text-right" /> : null}</td>
                      <td className="px-3 py-2 w-32 text-right tabular">
                        {isStd ? eur(lineAmount(it)) : <Input inputMode="decimal" defaultValue={fmt(it.amount)} disabled={disabled} onChange={(e) => upd({ amount: parse(e.target.value) })} className="h-8 text-right" />}
                      </td>
                      <td className="px-2 py-2 text-right">
                        {!disabled && <Button type="button" size="icon" variant="ghost" onClick={() => setItems((xs) => xs.filter((_, i) => i !== idx))} aria-label="Entfernen"><Trash2 /></Button>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {!disabled && (
            <div className="flex flex-wrap items-end gap-2">
              <div className="w-80">
                <Label className="mb-1.5 block">Lohnart hinzufügen</Label>
                <NativeSelect value={newCode} onChange={(e) => setNewCode(e.target.value)}>
                  <option value="">– Lohnart wählen –</option>
                  {manualTypes.map((w) => <option key={w.code} value={w.code}>{w.code} – {w.name}</option>)}
                </NativeSelect>
              </div>
              <Button type="button" variant="outline" onClick={addItem} disabled={!newCode}><Plus /> Hinzufügen</Button>
            </div>
          )}
        </CardContent>
      </Card>

      {!disabled && (
        <div className="flex flex-col items-start gap-3 sm:flex-row sm:items-center">
          <Button size="lg" onClick={submit} disabled={pending}>
            {pending ? <Loader2 className="animate-spin" /> : <Calculator />} 6. Speichern & berechnen
          </Button>
          <span className="text-sm text-muted-foreground">Eingaben werden gespeichert; eine bereits geprüfte Abrechnung muss danach erneut geprüft werden.</span>
        </div>
      )}
    </div>
  );
}
