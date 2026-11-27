"use client";

import * as React from "react";
import { ActionForm, CheckboxField, Field, SelectField, SubmitButton, type ClientActionResult } from "@/components/forms";
import { SFN_KINDS, SV_TREATMENTS, TAX_TREATMENTS, UNITS, WAGE_CATEGORIES } from "@/lib/payroll/wage-types";

export interface WageTypeFormValues {
  code?: string; name?: string; category?: string; unit?: string; taxTreatment?: string; svTreatment?: string;
  flatTaxRate?: number | null; sfnKind?: string | null; defaultPercent?: number | null; description?: string | null; active?: boolean; sortOrder?: number; isSystem?: boolean;
}

export function WageTypeForm({ action, d = {} }: { action: (fd: FormData) => Promise<ClientActionResult>; d?: WageTypeFormValues }) {
  const [tax, setTax] = React.useState(d.taxTreatment ?? "LAUFEND");
  const locked = !!d.isSystem;
  const n = (v: number | null | undefined) => (v === null || v === undefined ? "" : String(v).replace(".", ","));
  return (
    <ActionForm action={action} resetOnSuccess={!d.code} className="grid gap-4 sm:grid-cols-6">
      <Field name="code" label="Nummer" defaultValue={d.code ?? ""} readOnly={locked} className="sm:col-span-1" />
      <Field name="name" label="Bezeichnung" defaultValue={d.name ?? ""} className="sm:col-span-3" />
      <Field name="sortOrder" label="Reihenfolge" type="number" defaultValue={String(d.sortOrder ?? 100)} className="sm:col-span-1" />
      <div className="sm:col-span-1 self-end pb-2">{locked ? <input type="hidden" name="active" value="on" /> : <CheckboxField name="active" label="aktiv" defaultChecked={d.active ?? true} />}</div>
      <fieldset disabled={locked} className="contents">
        <SelectField name="category" label="Kategorie" options={WAGE_CATEGORIES} defaultValue={d.category ?? "SONSTIGES"} className="sm:col-span-2" />
        <SelectField name="unit" label="Einheit" options={UNITS} defaultValue={d.unit ?? "EUR"} className="sm:col-span-1" />
        <SelectField name="taxTreatment" label="Steuer" options={TAX_TREATMENTS} value={tax} onChange={(e) => setTax(e.target.value)} className="sm:col-span-3" />
        <SelectField name="svTreatment" label="Sozialversicherung" options={SV_TREATMENTS} defaultValue={d.svTreatment ?? "LAUFEND"} className="sm:col-span-3" />
        {tax === "PAUSCHAL" && <Field name="flatTaxRate" label="Pauschsteuersatz %" defaultValue={n(d.flatTaxRate)} className="sm:col-span-1" />}
        {tax === "SFN" && <SelectField name="sfnKind" label="SFN-Art" options={SFN_KINDS} defaultValue={d.sfnKind ?? "SONNTAG"} className="sm:col-span-2" />}
      </fieldset>
      {locked && (
        <>
          {["category", "unit", "taxTreatment", "svTreatment"].map((k) => <input key={k} type="hidden" name={k} value={String(d[k as keyof WageTypeFormValues] ?? "")} />)}
          {d.flatTaxRate != null && <input type="hidden" name="flatTaxRate" value={String(d.flatTaxRate)} />}
          {d.sfnKind && <input type="hidden" name="sfnKind" value={d.sfnKind} />}
        </>
      )}
      <Field name="defaultPercent" label="Vorgabe-%" defaultValue={n(d.defaultPercent)} className="sm:col-span-1" />
      <Field name="description" label="Beschreibung" defaultValue={d.description ?? ""} className="sm:col-span-5" />
      <div className="sm:col-span-6 flex items-center gap-3">
        <SubmitButton size="sm">{d.code ? "Speichern" : "Lohnart anlegen"}</SubmitButton>
        {locked && <span className="text-xs text-muted-foreground">Systemlohnart: steuer-/SV-rechtliche Behandlung ist fest hinterlegt.</span>}
      </div>
    </ActionForm>
  );
}
