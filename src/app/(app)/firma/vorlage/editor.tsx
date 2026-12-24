"use client";

import * as React from "react";
import { AlertCircle, ExternalLink, Loader2, RotateCcw } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { request } from "@/components/download";
import { CheckboxField, Field, SelectField, TextareaField, useAction } from "@/components/forms";
import { LINE_WIDTHS, LOGO_SIZES, PAYSLIP_FONTS, PAYSLIP_TEXTS, resolvePayslipTemplate, validatePayslipTemplate, type PayslipDesign, type PayslipTemplateInput, type PayslipTextKey } from "@/lib/pdf/payslip-template";
import { saveTemplateAction } from "./actions";

const PREVIEW_URL = "/api/abrechnungsvorlage/vorschau", JSON_TYPE = { "Content-Type": "application/json" };
const GROUPS = Object.entries(Object.groupBy(Object.entries(PAYSLIP_TEXTS), ([, d]) => d.group));
const labels = (o: Record<string, { label: string }>) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v.label]));
const same = (a: PayslipTemplateInput, b: PayslipTemplateInput) => JSON.stringify(validatePayslipTemplate(a).template) === JSON.stringify(validatePayslipTemplate(b).template);

/** Texte und Gestaltung der PDF-Abrechnung mit sofortiger Vorschau */
export function TemplateEditor({ saved, savedAt, hasLogo, slips }: { saved: PayslipTemplateInput; savedAt: string | null; hasLogo: boolean; slips: { id: string; label: string }[] }) {
  const [draft, setDraft] = React.useState(saved), [sample, setSample] = React.useState(""), [mark, setMark] = React.useState(false), { pending, run } = useAction();
  const design = resolvePayslipTemplate(draft).design, { errors } = validatePayslipTemplate(draft), changed = !same(draft, saved);
  const set = <K extends keyof PayslipDesign>(key: K, value: PayslipDesign[K]) => setDraft((d) => ({ ...d, design: { ...d.design, [key]: value } }));
  const text = (key: PayslipTextKey, value: string) => setDraft((d) => ({ ...d, texts: { ...d.texts, [key]: value } }));
  const save = (t: PayslipTemplateInput) => run(() => saveTemplateAction(validatePayslipTemplate(t).template, savedAt));

  return (
    <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <form noValidate className="grid gap-4" onSubmit={(e) => { e.preventDefault(); if (!errors.length) save(draft); }}>
        <Card>
          <CardHeader><CardTitle>Gestaltung</CardTitle><CardDescription>Bereits abgeschlossene Abrechnungen behalten ihr bisheriges Aussehen.</CardDescription></CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2">
            <SelectField name="font" label="Schrift" options={labels(PAYSLIP_FONTS)} value={design.font} onChange={(e) => set("font", e.target.value as PayslipDesign["font"])} />
            <SelectField name="lineWidth" label="Linienstärke" options={LINE_WIDTHS as unknown as Record<string, string>} value={String(design.lineWidth)} onChange={(e) => set("lineWidth", Number(e.target.value))} />
            <ColorField name="textColor" label="Schriftfarbe" value={design.textColor} onChange={(v) => set("textColor", v)} />
            <ColorField name="accentColor" label="Titel, Überschriften, Summen" value={design.accentColor} onChange={(v) => set("accentColor", v)} />
            <ColorField name="lineColor" label="Linienfarbe" value={design.lineColor} onChange={(v) => set("lineColor", v)} />
            <div className="grid content-end gap-2">
              <CheckboxField name="fill" label="Tabellenköpfe farbig hinterlegen" checked={!!design.headerFill} onChange={(e) => set("headerFill", e.target.checked ? "#eef2f6" : "")} />
              {design.headerFill && <ColorField name="headerFill" label="Farbe der Hinterlegung" value={design.headerFill} onChange={(v) => set("headerFill", v)} />}
            </div>
            <CheckboxField name="logoShow" label="Firmenlogo drucken" hint={hasLogo ? undefined : "Noch kein Logo – unter „Firma“ hochladen."} checked={design.logoShow} onChange={(e) => set("logoShow", e.target.checked)} className="sm:col-span-2" />
            {design.logoShow && <SelectField name="logoSize" label="Logogröße" options={labels(LOGO_SIZES)} value={design.logoSize} onChange={(e) => set("logoSize", e.target.value as PayslipDesign["logoSize"])} />}
            {design.logoShow && <SelectField name="logoAlign" label="Logo-Ausrichtung" options={{ left: "links", center: "mittig", right: "rechts" }} value={design.logoAlign} onChange={(e) => set("logoAlign", e.target.value as PayslipDesign["logoAlign"])} />}
            <CheckboxField name="showVacation" label="Urlaubsangaben zeigen" checked={design.showVacation} onChange={(e) => set("showVacation", e.target.checked)} />
            <CheckboxField name="showBank" label="Bankverbindung zeigen" checked={design.showBank} onChange={(e) => set("showBank", e.target.checked)} />
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle>Mitteilung an alle Mitarbeiter</CardTitle></CardHeader>
          <CardContent><TextareaField name="message" label="Erscheint oben rechts auf jeder Abrechnung" hint="Höchstens 2 Zeilen mit je 140 Zeichen" rows={2} value={draft.message ?? ""} onChange={(e) => setDraft((d) => ({ ...d, message: e.target.value }))} placeholder="z. B. Bitte Adressänderungen der Personalabteilung melden." /></CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle>Texte</CardTitle><CardDescription>Leeres Feld = Standardtext. Gesetzlich nötige Angaben bleiben immer enthalten.</CardDescription></CardHeader>
          <CardContent className="grid gap-2">
            {GROUPS.map(([group, list], i) => (
              <details key={group} open={i === 0} className="rounded-lg border">
                <summary className="flex min-h-11 cursor-pointer items-center px-4 text-sm font-medium">{group}</summary>
                <div className="grid gap-4 border-t p-4 sm:grid-cols-2">
                  {list!.map(([key, def]) => (
                    <Field key={key} name={key} label={def.label} placeholder={def.default} maxLength={200} autoComplete="off" value={draft.texts?.[key] ?? def.default} onChange={(e) => text(key as PayslipTextKey, e.target.value)} className={def.default.length > 60 ? "sm:col-span-2" : undefined} />
                  ))}
                </div>
              </details>
            ))}
          </CardContent>
        </Card>
        <div className="sticky bottom-0 z-10 -mx-1 grid gap-3 border-t bg-background/95 px-1 py-3 backdrop-blur">
          {errors.length > 0 && <Alert variant="destructive"><AlertCircle /><AlertDescription className="text-foreground">{errors.map((e) => <p key={e}>{e}</p>)}</AlertDescription></Alert>}
          <div className="flex flex-wrap items-center gap-2">
            <Button type="submit" disabled={pending || !changed || errors.length > 0}>{pending && <Loader2 className="animate-spin" />} Als Vorlage übernehmen</Button>
            {changed && <Button type="button" variant="outline" onClick={() => setDraft(saved)}>Änderungen verwerfen</Button>}
            {!same(draft, {}) && <Button type="button" variant="ghost" onClick={() => setDraft({ texts: {}, message: "", design: {} })}><RotateCcw /> Standardvorlage laden</Button>}
            {changed && <Badge variant="warning">noch nicht übernommen</Badge>}
          </div>
        </div>
      </form>
      <Preview draft={draft} sample={sample} mark={mark}>
        <SelectField name="sample" label="Vorschau mit" options={[{ value: "", label: "Beispiel-Mitarbeiterin (erfunden)" }, ...slips.map((s) => ({ value: s.id, label: s.label }))]} value={sample} onChange={(e) => setSample(e.target.value)} />
        <CheckboxField name="mark" label="Mit Wasserzeichen für Entwürfe" checked={mark} onChange={(e) => setMark(e.target.checked)} />
      </Preview>
    </div>
  );
}

function ColorField({ name, label, value, onChange }: { name: string; label: string; value: string; onChange: (v: string) => void }) {
  const [typed, setTyped] = React.useState<string | null>(null);
  return (
    <div className="grid content-start gap-1.5">
      <Label htmlFor={name}>{label}</Label>
      <div className="flex gap-2">
        <input type="color" id={name} value={value} onChange={(e) => { setTyped(null); onChange(e.target.value); }} className="h-9 w-12 shrink-0 cursor-pointer rounded-md border border-input bg-card p-1 pointer-coarse:h-11" />
        <Input
          value={typed ?? value} maxLength={7} spellCheck={false} aria-label={`${label} als Farbcode`} onBlur={() => setTyped(null)}
          onChange={(e) => { const v = e.target.value.trim(); setTyped(v); if (/^#[0-9a-fA-F]{6}$/.test(v)) onChange(v.toLowerCase()); }}
        />
      </div>
    </div>
  );
}

function Preview({ draft, sample, mark, children }: { draft: PayslipTemplateInput; sample: string; mark: boolean; children: React.ReactNode }) {
  const [image, setImage] = React.useState(""), [shown, setShown] = React.useState(""), [error, setError] = React.useState("");
  const input = { template: validatePayslipTemplate(draft).template, payslipId: sample || null, draft: mark }, body = JSON.stringify(input), busy = shown !== body;

  React.useEffect(() => {
    const abort = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(PREVIEW_URL, { method: "POST", headers: JSON_TYPE, body, signal: abort.signal });
        if (!res.ok) throw new Error(((await res.json().catch(() => null)) as { error?: string } | null)?.error);
        const url = URL.createObjectURL(await res.blob());
        if (abort.signal.aborted) { URL.revokeObjectURL(url); return; }
        setError("");
        setImage((old) => { if (old) URL.revokeObjectURL(old); return url; });
        setShown(body);
      } catch (e) {
        if (abort.signal.aborted) return;
        setError((e instanceof Error && e.message) || "Die Vorschau konnte nicht erstellt werden.");
        setShown(body);
      }
    }, 350);
    return () => { clearTimeout(timer); abort.abort(); };
  }, [body]);

  const openPdf = async () => {
    // Fenster sofort öffnen, sonst blockiert der Browser es nach der Wartezeit
    const tab = window.open("", "_blank"), res = await request(PREVIEW_URL, { method: "POST", headers: JSON_TYPE, body: JSON.stringify({ ...input, format: "PDF" }) });
    if (!res) { tab?.close(); return; }
    const url = URL.createObjectURL(await res.blob());
    if (tab) tab.location.href = url; else window.location.href = url;
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  };

  return (
    <aside aria-label="Vorschau" className="grid gap-4 xl:sticky xl:top-4">
      <Card>
        <CardHeader><CardTitle>Vorschau</CardTitle><CardDescription>Zeigt Ihre Änderungen sofort. Gespeichert wird erst mit „Als Vorlage übernehmen“.</CardDescription></CardHeader>
        <CardContent className="grid gap-4">
          {children}
          <div className="relative aspect-[210/297] overflow-hidden rounded-md border bg-white" aria-busy={busy}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {image && !error && <img src={image} alt="Vorschau der Lohnabrechnung mit der bearbeiteten Vorlage" className="size-full" />}
            {error && <p className="p-6 text-sm text-destructive">{error}</p>}
            {busy && <span className="absolute top-3 right-3 rounded-full bg-card p-2 shadow"><Loader2 className="size-4 animate-spin" /><span className="sr-only">Vorschau wird erstellt</span></span>}
          </div>
          <div><Button type="button" variant="outline" onClick={openPdf}><ExternalLink /> Als PDF ansehen</Button></div>
        </CardContent>
      </Card>
    </aside>
  );
}
