"use client";

import * as React from "react";
import Link from "next/link";
import { AlertCircle, Loader2 } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { useAction } from "@/components/forms";
import { newEmployeeDefaults } from "@/lib/import/employee-master";
import { EMPLOYEE_SECTIONS, type FieldDef } from "@/lib/records/fields";
import { createEmployeeAction } from "../actions";
import { FieldGrid, MoreFields, useRecordForm, type Insurers } from "../record-form";

const MAIN = ["firstName", "lastName", "personnelNumber", "birthDate", "entryDate", "employment.employmentType", "employment.payType", "employment.monthlySalary", "employment.hourlyWage"];
const HINTS: Record<string, string> = { "employment.weeklyHours": "leer = 40 bei Vollzeit", "employment.vacationDaysPerYear": "leer = 30 bei Vollzeit", personnelNumber: "Vorschlag, änderbar" };

export function NewEmployeeForm({ personnelNumber, federalState, insurers, areas }: { personnelNumber: string; federalState: string; insurers: Insurers; areas: string[] }) {
  const [base] = React.useState(() => {
    const e = newEmployeeDefaults({ personnelNumber, federalState });
    // Unbekanntes bleibt leer und wird in der Akte als fehlend angezeigt
    Object.assign(e.tax, { taxClass: 0, denomination: "" });
    Object.assign(e.employment, { employmentType: "", weeklyHours: null, vacationDaysPerYear: null });
    return e;
  });
  const withHint = (f: FieldDef): FieldDef => (HINTS[f.path] ? { ...f, hint: HINTS[f.path] } : f);
  const sections = EMPLOYEE_SECTIONS.filter((s) => areas.includes(s.key)).map((s) => ({ ...s, fields: s.fields.map(withHint) }));
  const all = sections.flatMap((s) => s.fields), main = MAIN.map((p) => all.find((f) => f.path === p)).filter((f): f is FieldDef => !!f).map((f) => ({ ...f, wide: false }));
  const form = useRecordForm(base, all, insurers), { pending, run } = useAction();
  const [failed, setFailed] = React.useState("");
  const rest = (key: string) => sections.find((s) => s.key === key)?.fields.filter((f) => !MAIN.includes(f.path)) ?? [];

  return (
    <form
      noValidate className="grid max-w-4xl gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        setFailed("");
        run(() => createEmployeeAction({ ...form.changed(), personnelNumber: form.values.personnelNumber ?? "" }), {
          redirectTo: (d) => (d ? `/mitarbeiter/${d.id}` : undefined),
          onError: (r) => { setFailed(r.error); form.setErrors(r.fieldErrors ?? {}); },
        });
      }}
    >
      {failed && <Alert variant="destructive"><AlertCircle /><AlertDescription className="text-foreground">{failed}</AlertDescription></Alert>}
      <Card><CardContent className="pt-5"><FieldGrid form={form} fields={main} focusFirst /></CardContent></Card>
      <MoreFields title="Anschrift und Kontakt" form={form} fields={rest("person")} />
      <MoreFields title="Tätigkeit, Arbeitszeit und Urlaub" form={form} fields={rest("beschaeftigung")} />
      <MoreFields title="Steuerdaten" form={form} fields={rest("steuer")} />
      <MoreFields title="Krankenkasse und Sozialversicherung" form={form} fields={[...rest("kasse"), ...rest("sv")]} />
      <MoreFields title="Bankverbindung" form={form} fields={rest("bank")} />
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={pending}>{pending && <Loader2 className="animate-spin" />} Anlegen</Button>
        <Button type="button" variant="outline" asChild><Link href="/mitarbeiter">Abbrechen</Link></Button>
      </div>
    </form>
  );
}
