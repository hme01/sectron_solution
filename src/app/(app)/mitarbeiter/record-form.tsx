"use client";

import * as React from "react";
import { FieldInput } from "@/components/field-input";
import { getPath, type FieldDef } from "@/lib/records/fields";
import { applyFields, inputValue, type FormValues } from "@/lib/records/form";
import type { EmployeeMasterData } from "@/lib/import/employee-master";
import type { Store } from "@/lib/records/model";

export type Insurers = { id: string; name: string }[];
/** Diese Angaben ergeben sich aus der Beschäftigungsart */
const FROM_TYPE = /^(sv\.(personGroup|kvKey|rvKey|avKey|pvKey|midijob)|tax\.(minijobFlatTax|shortTermFlatTax)|employment\.payType)$/;

/** Eingaben zu Feldern der Personalakte: blendet abhängige Felder ein und merkt sich, was geändert wurde. */
export function useRecordForm(base: EmployeeMasterData, fields: FieldDef[], insurers: Insurers) {
  const store = React.useMemo(() => ({ insurers }) as unknown as Store, [insurers]);
  const [start] = React.useState<FormValues>(() => Object.fromEntries(fields.map((f) => [f.path, inputValue(f, getPath(base, f.path))])));
  const [values, setValues] = React.useState(start), [errors, setErrors] = React.useState<Record<string, string>>({});
  const set = (path: string, value: string) => {
    setValues((now) => {
      const next = { ...now, [path]: value };
      if (path === "employment.employmentType" && value) {
        const defaults = applyFields(store, base, { [path]: value }).next;
        for (const f of fields) if (FROM_TYPE.test(f.path)) next[f.path] = inputValue(f, getPath(defaults, f.path));
      }
      return next;
    });
    setErrors((e) => { const next = { ...e }; delete next[path]; return next; });
  };
  const current = applyFields(store, base, values).next;
  const visible = (f: FieldDef) => !f.when || f.when(current as Parameters<NonNullable<FieldDef["when"]>>[0]);
  /** Nur geänderte Angaben: Unberührtes bleibt auch bei einem anderen „Gültig ab“ wie gespeichert */
  const changed = (): FormValues => Object.fromEntries(fields.filter((f) => visible(f) && values[f.path] !== start[f.path]).map((f) => [f.path, values[f.path] ?? ""]));
  return { values, errors, setErrors, set, visible, changed, insurers };
}
export type RecordForm = ReturnType<typeof useRecordForm>;

export function FieldGrid({ form, fields, focusFirst }: { form: RecordForm; fields: FieldDef[]; focusFirst?: boolean }) {
  const shown = fields.filter(form.visible);
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      {shown.map((f, i) => (
        <FieldInput key={f.path} field={f} value={form.values[f.path] ?? ""} onChange={(v) => form.set(f.path, v)} insurers={form.insurers} error={form.errors[f.path]} className={f.wide ? "sm:col-span-2" : undefined} autoFocus={focusFirst && i === 0} />
      ))}
    </div>
  );
}

/** Zugeklappte Gruppe weiterer Felder; öffnet sich, wenn darin etwas zu berichtigen ist */
export function MoreFields({ title, form, fields }: { title: string; form: RecordForm; fields: FieldDef[] }) {
  const bad = fields.some((f) => form.errors[f.path]);
  const [open, setOpen] = React.useState(false);
  if (!fields.some(form.visible)) return null;
  return (
    <details open={open || bad} onToggle={(e) => setOpen(e.currentTarget.open)} className="rounded-lg border">
      <summary className="flex min-h-11 cursor-pointer items-center px-4 text-sm font-medium">{title}</summary>
      <div className="border-t p-4"><FieldGrid form={form} fields={fields} /></div>
    </details>
  );
}
