"use client";

import * as React from "react";
import { CalendarPlus, PencilLine } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ConfirmButton } from "@/components/delete-dialog";
import { ActionForm, Field, SelectField, SubmitButton } from "@/components/forms";
import { weekdays } from "@/lib/records/absences";
import { ABSENCE_TYPES, formatDate } from "@/lib/records/model";
import { formatNumber } from "@/lib/utils";
import type { AbsenceItem } from "@/server/services/vacation";
import { deleteRecordsAction } from "../record-actions";
import { saveAbsenceAction, saveVacationYearAction } from "./actions";

type Option = { id: string; name: string };
const VARIANT = { URLAUB: "success", SONDERURLAUB: "success", KRANK: "warning", SONSTIGES: "secondary" } as const;
const days = (n: number) => formatNumber(n, Number.isInteger(n) ? 0 : 1);

/** Schaltfläche „Abwesenheit eintragen“ mit Eingabedialog; mit `absence` zum Bearbeiten */
export function AbsenceButton({ people, employeeId, absence }: { people: Option[]; employeeId?: string; absence?: AbsenceItem }) {
  const [open, setOpen] = React.useState(false);
  return (
    <>
      {absence
        ? <Button size="icon" variant="ghost" aria-label="Eintrag bearbeiten" title="Bearbeiten" onClick={() => setOpen(true)}><PencilLine /></Button>
        : <Button onClick={() => setOpen(true)} disabled={!people.length}><CalendarPlus /> Abwesenheit eintragen</Button>}
      {open && <AbsenceDialog people={people} employeeId={employeeId} absence={absence} onClose={() => setOpen(false)} />}
    </>
  );
}

function AbsenceDialog({ people, employeeId, absence: a, onClose }: { people: Option[]; employeeId?: string; absence?: AbsenceItem; onClose: () => void }) {
  const [from, setFrom] = React.useState(a?.from ?? ""), [to, setTo] = React.useState(a?.to ?? ""), [amount, setAmount] = React.useState(a ? String(a.days).replace(".", ",") : "");
  const suggest = (f: string, t: string) => { if (f && t && t >= f) setAmount(String(weekdays(f, t) || 1)); };
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent>
        <DialogHeader><DialogTitle>{a ? "Eintrag bearbeiten" : "Abwesenheit eintragen"}</DialogTitle><DialogDescription className="sr-only">Mitarbeiter, Art und Zeitraum</DialogDescription></DialogHeader>
        <ActionForm action={saveAbsenceAction} onSuccess={onClose} className="grid gap-4">
          {a && <input type="hidden" name="id" value={a.id} />}
          {employeeId ? <input type="hidden" name="employeeId" value={employeeId} /> : <SelectField name="employeeId" label="Mitarbeiter" defaultValue={a?.employeeId ?? ""} placeholder="– bitte wählen –" options={people.map((p) => ({ value: p.id, label: p.name }))} />}
          <SelectField name="type" label="Art" options={ABSENCE_TYPES} defaultValue={a?.type ?? "URLAUB"} />
          <div className="grid gap-4 sm:grid-cols-2">
            <Field name="from" label="Von" type="date" value={from} onChange={(e) => { const f = e.target.value, t = !to || to < f ? f : to; setFrom(f); setTo(t); suggest(f, t); }} />
            <Field name="to" label="Bis" type="date" value={to} onChange={(e) => { setTo(e.target.value); suggest(from, e.target.value); }} />
            <Field name="days" label="Arbeitstage" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} hint="Montag bis Freitag; Feiertage bitte abziehen" />
            <Field name="note" label="Notiz" defaultValue={a?.note ?? ""} maxLength={300} />
          </div>
          <DialogFooter><DialogClose asChild><Button type="button" variant="outline">Abbrechen</Button></DialogClose><SubmitButton>Speichern</SubmitButton></DialogFooter>
        </ActionForm>
      </DialogContent>
    </Dialog>
  );
}

export function AbsenceTable({ absences, people, editable, showName }: { absences: AbsenceItem[]; people: Option[]; editable: boolean; showName: boolean }) {
  return (
    <Card className="overflow-hidden">
      <Table className="stack-table">
        <TableHeader><TableRow>{showName && <TableHead>Mitarbeiter</TableHead>}<TableHead>Art</TableHead><TableHead>Zeitraum</TableHead><TableHead className="text-right">Tage</TableHead><TableHead>Notiz</TableHead>{editable && <TableHead className="w-24"><span className="sr-only">Aktionen</span></TableHead>}</TableRow></TableHeader>
        <TableBody>
          {absences.length === 0 && <TableRow><TableCell colSpan={6} className="text-muted-foreground">Keine Einträge.</TableCell></TableRow>}
          {absences.map((a) => {
            const span = `${formatDate(a.from)}${a.to !== a.from ? ` – ${formatDate(a.to)}` : ""}`;
            return (
              <TableRow key={a.id}>
                {showName && <TableCell className="stack-main font-medium">{a.name}</TableCell>}
                <TableCell><Badge variant={VARIANT[a.type]}>{ABSENCE_TYPES[a.type]}</Badge></TableCell>
                <TableCell>{span}</TableCell>
                <TableCell data-label="Tage" className="text-right tabular">{days(a.days)}</TableCell>
                <TableCell className="max-w-72 whitespace-normal break-words">{a.note}</TableCell>
                {editable && (
                  <TableCell className="stack-end whitespace-nowrap text-right">
                    <AbsenceButton people={people} absence={a} />
                    <ConfirmButton label={`Eintrag ${span} löschen`} title="Eintrag löschen?" text={`${ABSENCE_TYPES[a.type]} ${span}${showName ? `, ${a.name}` : ""}. Der Eintrag lässt sich im Papierkorb wiederherstellen.`} action={() => deleteRecordsAction("absence", [a.id])} />
                  </TableCell>
                )}
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </Card>
  );
}

/** Anspruch und Resturlaub aus dem Vorjahr für ein Jahr festlegen */
export function VacationYearButton({ employeeId, year, entitlement, carryOver }: { employeeId: string; year: number; entitlement: number | null; carryOver: number }) {
  const [open, setOpen] = React.useState(false);
  return (
    <>
      <Button variant="outline" onClick={() => setOpen(true)}><PencilLine /> Anspruch {year}</Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>Urlaubsanspruch {year}</DialogTitle><DialogDescription>Ohne eigene Angabe gelten die Urlaubstage aus der Beschäftigung.</DialogDescription></DialogHeader>
          <ActionForm action={saveVacationYearAction.bind(null, employeeId, year)} onSuccess={() => setOpen(false)} className="grid gap-4">
            <Field name="entitlementDays" label={`Anspruch ${year} (Tage)`} inputMode="decimal" defaultValue={entitlement === null ? "" : String(entitlement).replace(".", ",")} hint="leer = laut Beschäftigung" />
            <Field name="carryOverDays" label={`Resturlaub aus ${year - 1} (Tage)`} inputMode="decimal" defaultValue={String(carryOver).replace(".", ",")} />
            <DialogFooter><DialogClose asChild><Button type="button" variant="outline">Abbrechen</Button></DialogClose><SubmitButton>Speichern</SubmitButton></DialogFooter>
          </ActionForm>
        </DialogContent>
      </Dialog>
    </>
  );
}
