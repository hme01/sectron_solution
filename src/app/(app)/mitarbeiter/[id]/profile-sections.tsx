"use client";

import * as React from "react";
import { AlertCircle, Loader2, PencilLine } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { ConfirmButton } from "@/components/delete-dialog";
import { useAction } from "@/components/forms";
import { EMPLOYEE_SECTIONS, FIELD_BY_PATH, type FieldDef } from "@/lib/records/fields";
import { formatDate, type Employee } from "@/lib/records/model";
import { asOf, masterOnly } from "@/lib/records/periods";
import { removePeriodAction, saveProfileAction } from "../actions";
import { FieldGrid, MoreFields, useRecordForm, type Insurers } from "../record-form";

export interface SectionView {
  key: string; title: string; validity: boolean; editable: boolean; restricted: boolean;
  rows: { label: string; text: string; missing: boolean; wide: boolean; source: string }[];
  /** Stände mit Gültigkeitsdatum, neuester zuerst (nur wenn es mehrere gibt) */
  periods: { validFrom: string; text: string; state: "heute" | "künftig" | ""; removable: boolean }[];
}
interface Shared { employee: Employee; version: number; insurers: Insurers; today: string; defaultValidFrom: string; problems: Record<string, string> }

export function ProfileSections({ sections, missing, note, noteEditable, initialEdit, ...shared }: Shared & { sections: SectionView[]; missing: string[]; note: string; noteEditable: boolean; initialEdit: string }) {
  const [edit, setEdit] = React.useState(initialEdit), [sources, setSources] = React.useState(false);
  const open = missing.map((p) => FIELD_BY_PATH.get(p)).filter((f): f is NonNullable<typeof f> => !!f && !!sections.find((s) => s.key === f.section)?.editable);
  return (
    <div className="grid content-start gap-4">
      {edit === "fehlt" && open.length > 0 && (
        <Card className="border-brand-orange/60">
          <CardHeader><CardTitle>Fehlende Angaben ergänzen</CardTitle></CardHeader>
          <CardContent><SectionForm key={`fehlt-${shared.version}`} {...shared} fields={open.map((f) => ({ ...f, wide: false, rare: false }))} validity={false} onClose={() => setEdit("")} /></CardContent>
        </Card>
      )}
      {edit !== "fehlt" && open.length > 0 && <div><Button onClick={() => { setEdit("fehlt"); window.scrollTo({ top: 0, behavior: "smooth" }); }} className="h-auto min-h-10 max-w-full whitespace-normal py-2"><PencilLine /> Mitarbeiterdaten vervollständigen</Button></div>}
      {sections.map((s) => (
        <Card key={s.key} id={s.key}>
          <CardHeader className="flex-row flex-wrap items-center justify-between gap-2">
            <CardTitle>{s.title}</CardTitle>
            {s.editable && edit !== s.key && <Button size="sm" variant="outline" onClick={() => setEdit(s.key)} aria-label={`${s.title} bearbeiten`}><PencilLine /> Bearbeiten</Button>}
          </CardHeader>
          <CardContent>
            {edit === s.key ? (
              <SectionForm key={`${s.key}-${shared.version}`} {...shared} fields={EMPLOYEE_SECTIONS.find((x) => x.key === s.key)!.fields} validity={s.validity} onClose={() => setEdit("")} />
            ) : s.restricted ? (
              <p className="text-sm text-muted-foreground">Für Ihre Rolle nicht freigegeben.</p>
            ) : (
              <>
                {s.rows.length === 0 && <p className="text-sm text-muted-foreground">Noch keine Angaben.</p>}
                <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
                  {s.rows.map((r) => (
                    <div key={r.label} className={r.wide ? "sm:col-span-2" : undefined}>
                      <dt className="text-xs text-muted-foreground">{r.label}</dt>
                      <dd className="text-sm font-medium break-words">{r.missing ? <Badge variant="warning">fehlt</Badge> : r.text || "–"}</dd>
                      {sources && r.source && <dd className="text-xs text-muted-foreground">{r.source}</dd>}
                    </div>
                  ))}
                </dl>
                {s.periods.length > 1 && <Periods section={s} employeeId={shared.employee.id} />}
              </>
            )}
          </CardContent>
        </Card>
      ))}
      <NoteCard id={shared.employee.id} version={shared.version} note={note} editable={noteEditable} />
      <div><Button size="sm" variant="ghost" onClick={() => setSources(!sources)}>{sources ? "Herkunft der Angaben ausblenden" : "Herkunft der Angaben anzeigen"}</Button></div>
    </div>
  );
}

function SectionForm({ employee, version, insurers, today, defaultValidFrom, problems, fields, validity, onClose }: Shared & { fields: FieldDef[]; validity: boolean; onClose: () => void }) {
  const [from, setFrom] = React.useState(validity ? defaultValidFrom : ""), [failed, setFailed] = React.useState("");
  const [base] = React.useState(() => masterOnly(asOf(employee, from || today)));
  const form = useRecordForm(base, fields, insurers), { pending, run } = useAction();
  const main = fields.filter((f) => !f.rare), rare = fields.filter((f) => f.rare);
  const wrong = fields.filter((f) => problems[f.path] && !form.errors[f.path]);
  return (
    <form
      noValidate className="grid gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        setFailed("");
        const values = form.changed();
        if (!Object.keys(values).length) { onClose(); return; }
        run(() => saveProfileAction(employee.id, values, { validFrom: from, version }), { onOk: onClose, onError: (r) => { setFailed(r.error); form.setErrors(r.fieldErrors ?? {}); } });
      }}
    >
      {failed && <Alert variant="destructive"><AlertCircle /><AlertDescription className="text-foreground">{failed}</AlertDescription></Alert>}
      {!failed && wrong.length > 0 && <Alert variant="warning"><AlertCircle /><AlertDescription className="text-foreground">{wrong.map((f) => problems[f.path]).join(" ")}</AlertDescription></Alert>}
      <FieldGrid form={form} fields={main} focusFirst />
      {rare.length > 0 && <MoreFields title="Weitere Angaben" form={form} fields={rare} />}
      {validity && (
        <div className="grid gap-1.5 sm:max-w-xs">
          <Label htmlFor="valid-from">Änderung gültig ab</Label>
          <Input id="valid-from" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
          <p className="text-xs text-muted-foreground">{defaultValidFrom ? `Davor ist bereits abgerechnet. Leer = Berichtigung des heutigen Stands.` : "leer = Berichtigung, gilt von Beginn an"}</p>
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={pending}>{pending && <Loader2 className="animate-spin" />} Speichern</Button>
        <Button type="button" variant="outline" onClick={onClose}>Abbrechen</Button>
      </div>
    </form>
  );
}

function Periods({ section: s, employeeId }: { section: SectionView; employeeId: string }) {
  return (
    <details className="mt-4 rounded-lg border" open={s.key === "gehalt"}>
      <summary className="flex min-h-10 cursor-pointer items-center px-3 text-sm font-medium">{s.key === "gehalt" ? "Vergütungshistorie" : "Frühere und künftige Stände"}</summary>
      <ul className="divide-y border-t">
        {s.periods.map((p) => (
          <li key={p.validFrom || "beginn"} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-sm">
            <span className="text-muted-foreground">{p.validFrom ? `ab ${formatDate(p.validFrom)}` : "von Beginn an"}</span>
            <span className="font-medium">{p.text}</span>
            {p.state && <Badge variant={p.state === "heute" ? "success" : "secondary"}>{p.state === "heute" ? "gilt heute" : "künftig"}</Badge>}
            {p.removable && (
              <span className="ml-auto">
                <ConfirmButton
                  label={`Stand ab ${formatDate(p.validFrom)} entfernen`} title={`Stand ab ${formatDate(p.validFrom)} entfernen?`} text="Danach gilt wieder der vorherige Stand. Abgeschlossene Abrechnungen bleiben unverändert."
                  confirm="Entfernen" action={() => removePeriodAction(employeeId, s.key, p.validFrom)}
                />
              </span>
            )}
          </li>
        ))}
      </ul>
    </details>
  );
}

function NoteCard({ id, version, note, editable }: { id: string; version: number; note: string; editable: boolean }) {
  const [edit, setEdit] = React.useState(false), [value, setValue] = React.useState(note), { pending, run } = useAction();
  if (!note && !editable) return null;
  return (
    <Card>
      <CardHeader className="flex-row flex-wrap items-center justify-between gap-2">
        <CardTitle>Notiz</CardTitle>
        {editable && !edit && <Button size="sm" variant="outline" onClick={() => { setValue(note); setEdit(true); }} aria-label="Notiz bearbeiten"><PencilLine /> Bearbeiten</Button>}
      </CardHeader>
      <CardContent>
        {edit ? (
          <form className="grid gap-3" onSubmit={(e) => { e.preventDefault(); run(() => saveProfileAction(id, { note: value }, { version }), { onOk: () => setEdit(false) }); }}>
            <Textarea value={value} onChange={(e) => setValue(e.target.value)} rows={4} maxLength={2000} aria-label="Notiz" autoFocus />
            <div className="flex gap-2"><Button type="submit" disabled={pending}>{pending && <Loader2 className="animate-spin" />} Speichern</Button><Button type="button" variant="outline" onClick={() => setEdit(false)}>Abbrechen</Button></div>
          </form>
        ) : <p className="text-sm whitespace-pre-line break-words">{note || <span className="text-muted-foreground">Keine Notiz.</span>}</p>}
      </CardContent>
    </Card>
  );
}
