"use client";

import * as React from "react";
import { CheckboxField, Field, FormSection, SelectField } from "@/components/forms";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Info } from "lucide-react";
import { AV_KEYS, DENOMINATIONS, EMPLOYMENT_TYPES, KV_KEYS, PAY_TYPES, PERSON_GROUPS, PV_KEYS, RV_KEYS, defaultsForEmploymentType, type EmploymentType } from "@/lib/payroll/sv-keys";
import { FEDERAL_STATES } from "@/lib/payroll/params/types";

const s = (v: unknown) => (v === null || v === undefined ? "" : String(v));
const num = (v: number | null | undefined) => (v === null || v === undefined ? "" : String(v).replace(".", ","));
const date = (v: Date | string | null | undefined) => (!v ? "" : typeof v === "string" ? v.slice(0, 10) : v.toISOString().slice(0, 10));

export interface PersonalDefaults {
  personnelNumber?: string; salutation?: string | null; firstName?: string; lastName?: string; birthDate?: Date | string | null;
  street?: string | null; zip?: string | null; city?: string | null; email?: string | null; phone?: string | null;
  department?: string | null; costCenter?: string | null; jobTitle?: string | null; entryDate?: Date | string | null; exitDate?: Date | string | null; notes?: string | null;
}

export function PersonalFields({ d = {} }: { d?: PersonalDefaults }) {
  return (
    <div className="grid gap-8">
      <FormSection title="Person">
        <div className="grid gap-4 sm:grid-cols-6">
          <Field name="personnelNumber" label="Personalnummer" defaultValue={s(d.personnelNumber)} required className="sm:col-span-2" />
          <SelectField name="salutation" label="Anrede" options={{ "": "–", Herr: "Herr", Frau: "Frau", Divers: "Divers" }} defaultValue={s(d.salutation)} className="sm:col-span-2" />
          <Field name="birthDate" label="Geburtsdatum" type="date" defaultValue={date(d.birthDate)} required className="sm:col-span-2" />
          <Field name="firstName" label="Vorname" defaultValue={s(d.firstName)} required className="sm:col-span-3" />
          <Field name="lastName" label="Nachname" defaultValue={s(d.lastName)} required className="sm:col-span-3" />
        </div>
      </FormSection>
      <FormSection title="Anschrift & Kontakt">
        <div className="grid gap-4 sm:grid-cols-6">
          <Field name="street" label="Straße und Hausnummer" defaultValue={s(d.street)} className="sm:col-span-6" />
          <Field name="zip" label="PLZ" defaultValue={s(d.zip)} className="sm:col-span-2" />
          <Field name="city" label="Ort" defaultValue={s(d.city)} className="sm:col-span-4" />
          <Field name="email" label="E-Mail" type="email" defaultValue={s(d.email)} className="sm:col-span-3" />
          <Field name="phone" label="Telefon" defaultValue={s(d.phone)} className="sm:col-span-3" />
        </div>
      </FormSection>
      <FormSection title="Beschäftigung">
        <div className="grid gap-4 sm:grid-cols-6">
          <Field name="department" label="Abteilung" defaultValue={s(d.department)} className="sm:col-span-2" />
          <Field name="costCenter" label="Kostenstelle" defaultValue={s(d.costCenter)} className="sm:col-span-1" />
          <Field name="jobTitle" label="Tätigkeit" defaultValue={s(d.jobTitle)} className="sm:col-span-3" />
          <Field name="entryDate" label="Eintrittsdatum" type="date" defaultValue={date(d.entryDate)} required className="sm:col-span-3" />
          <Field name="exitDate" label="Austrittsdatum" type="date" defaultValue={date(d.exitDate)} className="sm:col-span-3" />
          <Field name="notes" label="Notizen" defaultValue={s(d.notes)} className="sm:col-span-6" />
        </div>
      </FormSection>
    </div>
  );
}

export interface EmploymentDefaults {
  validFrom?: Date | string | null; employmentType?: string; payType?: string | null; hourlyWage?: number | null; monthlySalary?: number | null;
  weeklyHours?: number | null; vacationDaysPerYear?: number | null; note?: string | null;
}

export function EmploymentFields({ d = {}, canSalary, showValidFrom = true, onTypeChange }: { d?: EmploymentDefaults; canSalary: boolean; showValidFrom?: boolean; onTypeChange?: (t: EmploymentType) => void }) {
  const [payType, setPayType] = React.useState(d.payType ?? "HOURLY");
  return (
    <div className="grid gap-4 sm:grid-cols-6">
      {showValidFrom && <Field name="validFrom" label="Gültig ab" type="date" defaultValue={date(d.validFrom)} required className="sm:col-span-2" hint="Neuer Stand bei neuem Datum (z. B. Lohnerhöhung)" />}
      <SelectField name="employmentType" label="Beschäftigungsart" options={EMPLOYMENT_TYPES} defaultValue={d.employmentType ?? "VOLLZEIT"} className="sm:col-span-2" onChange={(e) => onTypeChange?.(e.target.value as EmploymentType)} />
      <Field name="weeklyHours" label="Wochenstunden" inputMode="decimal" defaultValue={num(d.weeklyHours)} className="sm:col-span-1" />
      <Field name="vacationDaysPerYear" label="Urlaubstage/Jahr" inputMode="decimal" defaultValue={num(d.vacationDaysPerYear)} className="sm:col-span-1" />
      {canSalary ? (
        <>
          <SelectField name="payType" label="Vergütungsart" options={PAY_TYPES} value={payType} onChange={(e) => setPayType(e.target.value)} className="sm:col-span-2" />
          {payType === "HOURLY" ? (
            <Field key="hw" name="hourlyWage" label="Stundenlohn (€)" inputMode="decimal" defaultValue={num(d.hourlyWage)} required className="sm:col-span-2" />
          ) : (
            <Field key="ms" name="monthlySalary" label="Monatsgehalt (€)" inputMode="decimal" defaultValue={num(d.monthlySalary)} required className="sm:col-span-2" />
          )}
        </>
      ) : (
        <p className="text-xs text-muted-foreground sm:col-span-6">Vergütungsdaten sind für Ihre Rolle nicht freigegeben.</p>
      )}
      <Field name="note" label="Bemerkung" defaultValue={s(d.note)} className="sm:col-span-6" />
    </div>
  );
}

export interface TaxDefaults {
  taxId?: string | null; taxClass?: number; factor?: number | null; childAllowances?: number; denomination?: string; federalState?: string;
  monthlyAllowance?: number; monthlyAddition?: number; minijobFlatTax?: boolean; shortTermFlatTax?: boolean;
}

export function TaxFields({ d = {}, isMinijob, isShortTerm = false, companyState }: { d?: TaxDefaults; isMinijob: boolean; isShortTerm?: boolean; companyState: string }) {
  const [flat, setFlat] = React.useState(d.minijobFlatTax ?? isMinijob);
  const [shortFlat, setShortFlat] = React.useState(d.shortTermFlatTax ?? false);
  const [taxClass, setTaxClass] = React.useState(String(d.taxClass ?? 1));
  const individual = !(isMinijob && flat) && !(isShortTerm && shortFlat);
  return (
    <div className="grid gap-4 sm:grid-cols-6">
      <Field name="taxId" label="Steuer-ID" defaultValue={s(d.taxId)} className="sm:col-span-3" autoComplete="off" hint="11-stellig, wird verschlüsselt gespeichert" />
      <SelectField name="federalState" label="Bundesland (Betriebsstätte)" options={FEDERAL_STATES} defaultValue={d.federalState ?? companyState} className="sm:col-span-3" />
      {isMinijob && (
        <CheckboxField name="minijobFlatTax" label="Pauschsteuer 2 % (§ 40a Abs. 2 EStG) – Arbeitgeber trägt die Steuer" checked={flat} onChange={(e) => setFlat(e.target.checked)} className="sm:col-span-6" />
      )}
      {!isMinijob && <input type="hidden" name="minijobFlatTax" value="" />}
      {isShortTerm && (
        <CheckboxField name="shortTermFlatTax" label="Pauschale Lohnsteuer 25 % (§ 40a Abs. 1 EStG) statt ELStAM" checked={shortFlat} onChange={(e) => setShortFlat(e.target.checked)} hint="Nur bei max. 18 zusammenhängenden Arbeitstagen, ≤ 150 €/Arbeitstag und ≤ 19 €/Stunde" className="sm:col-span-6" />
      )}
      {!isShortTerm && <input type="hidden" name="shortTermFlatTax" value="" />}
      {individual ? (
        <>
          <SelectField name="taxClass" label="Steuerklasse" options={{ "1": "I", "2": "II", "3": "III", "4": "IV", "5": "V", "6": "VI" }} value={taxClass} onChange={(e) => setTaxClass(e.target.value)} className="sm:col-span-2" />
          <Field name="childAllowances" label="Kinderfreibeträge" inputMode="decimal" defaultValue={num(d.childAllowances ?? 0)} className="sm:col-span-2" />
          <SelectField name="denomination" label="Konfession (Kirchensteuer)" options={DENOMINATIONS} defaultValue={d.denomination ?? "--"} className="sm:col-span-2" />
          {taxClass === "4" && <Field name="factor" label="Faktor (Faktorverfahren)" inputMode="decimal" defaultValue={num(d.factor)} className="sm:col-span-2" />}
          <Field name="monthlyAllowance" label="Freibetrag monatlich (€)" inputMode="decimal" defaultValue={num(d.monthlyAllowance ?? 0)} className="sm:col-span-2" />
          <Field name="monthlyAddition" label="Hinzurechnung monatlich (€)" inputMode="decimal" defaultValue={num(d.monthlyAddition ?? 0)} className="sm:col-span-2" />
        </>
      ) : (
        <>
          <input type="hidden" name="taxClass" value={d.taxClass ?? 1} />
          <input type="hidden" name="childAllowances" value={d.childAllowances ?? 0} />
          <input type="hidden" name="denomination" value={d.denomination ?? "--"} />
          <input type="hidden" name="monthlyAllowance" value="0" />
          <input type="hidden" name="monthlyAddition" value="0" />
          <p className="text-xs text-muted-foreground sm:col-span-6">Bei Pauschsteuer sind Steuerklasse, Kinderfreibeträge und Kirchensteuer nicht relevant.</p>
        </>
      )}
    </div>
  );
}

export interface SvDefaults {
  svNumber?: string | null; healthInsurerId?: string | null; kvAdditionalRate?: number; kvKey?: string; rvKey?: string; avKey?: string; pvKey?: string;
  personGroup?: string; numberOfChildren?: number; childrenUnder25?: number; midijob?: boolean; multipleEmployment?: boolean;
  privateKvPremium?: number | null; privatePvPremium?: number | null; privateBasisPremium?: number | null;
}

export function SvFields({ d = {}, insurers, employmentType }: { d?: SvDefaults; insurers: { id: string; name: string; additionalRate: number }[]; employmentType: string }) {
  const preset = defaultsForEmploymentType(employmentType as EmploymentType);
  const [zb, setZb] = React.useState(num(d.kvAdditionalRate ?? 0));
  const [kvKey, setKvKey] = React.useState<string>((d.kvKey as string | undefined) ?? (preset.kvKey as string));
  const isMinijob = employmentType === "MINIJOB";
  const key = (k: keyof typeof preset) => (d[k as keyof SvDefaults] as string | undefined) ?? (preset[k] as string);
  return (
    <div className="grid gap-4 sm:grid-cols-6">
      {isMinijob && (
        <Alert variant="info" className="sm:col-span-6">
          <Info />
          <AlertDescription className="text-foreground">Minijob: Beitragsgruppen 6/1/0/0 (bzw. RV 5 bei Befreiung), Personengruppe 109. Pauschalbeiträge an die Minijob-Zentrale.</AlertDescription>
        </Alert>
      )}
      <Field name="svNumber" label="Sozialversicherungsnummer" defaultValue={s(d.svNumber)} className="sm:col-span-3" autoComplete="off" hint="12-stellig, wird verschlüsselt gespeichert" />
      <SelectField
        name="healthInsurerId"
        label="Krankenkasse"
        options={insurers.map((i) => ({ value: i.id, label: i.name }))}
        placeholder="– bitte wählen –"
        defaultValue={s(d.healthInsurerId)}
        className="sm:col-span-3"
        onChange={(e) => {
          const ins = insurers.find((i) => i.id === e.target.value);
          if (ins && !isMinijob) setZb(String(ins.additionalRate).replace(".", ","));
        }}
        hint={insurers.length === 0 ? "Krankenkassen unter Einstellungen anlegen." : undefined}
      />
      {!isMinijob ? (
        <Field name="kvAdditionalRate" label="KV-Zusatzbeitrag (%)" inputMode="decimal" value={zb} onChange={(e) => setZb(e.target.value)} className="sm:col-span-2" />
      ) : (
        <input type="hidden" name="kvAdditionalRate" value="0" />
      )}
      <SelectField name="personGroup" label="Personengruppe" options={PERSON_GROUPS} defaultValue={key("personGroup")} className="sm:col-span-4" />
      <SelectField name="kvKey" label="Krankenversicherung" options={KV_KEYS} value={kvKey} onChange={(e) => setKvKey(e.target.value)} className="sm:col-span-3" />
      <SelectField name="rvKey" label="Rentenversicherung" options={RV_KEYS} defaultValue={key("rvKey")} className="sm:col-span-3" />
      <SelectField name="avKey" label="Arbeitslosenversicherung" options={AV_KEYS} defaultValue={key("avKey")} className="sm:col-span-3" />
      <SelectField name="pvKey" label="Pflegeversicherung" options={PV_KEYS} defaultValue={key("pvKey")} className="sm:col-span-3" />
      <Field name="numberOfChildren" label="Anzahl Kinder (PV)" type="number" min={0} defaultValue={String(d.numberOfChildren ?? 0)} className="sm:col-span-2" hint="Elterneigenschaft nachgewiesen" />
      <Field name="childrenUnder25" label="davon unter 25 Jahre" type="number" min={0} defaultValue={String(d.childrenUnder25 ?? 0)} className="sm:col-span-2" />
      {kvKey === "0" && !isMinijob && employmentType !== "KURZFRISTIG" && (
        <div className="grid gap-4 rounded-lg border border-dashed p-4 sm:col-span-6 sm:grid-cols-3">
          <p className="text-sm font-medium sm:col-span-3">Private Kranken-/Pflegeversicherung (Arbeitgeberzuschuss)</p>
          <Field name="privateKvPremium" label="PKV-Beitrag mtl. (€)" inputMode="decimal" defaultValue={num(d.privateKvPremium)} />
          <Field name="privatePvPremium" label="PPV-Beitrag mtl. (€)" inputMode="decimal" defaultValue={num(d.privatePvPremium)} />
          <Field name="privateBasisPremium" label="davon Basisabsicherung KV+PV (€)" inputMode="decimal" defaultValue={num(d.privateBasisPremium)} hint="laut Bescheinigung/ELStAM, für die Lohnsteuer" />
        </div>
      )}
      {!isMinijob ? (
        <CheckboxField name="midijob" label="Midijob (Übergangsbereich)" defaultChecked={d.midijob ?? preset.midijob} hint="603,01 – 2.000 € monatlich (2026)" className="sm:col-span-2 self-end pb-2" />
      ) : (
        <input type="hidden" name="midijob" value="" />
      )}
      <CheckboxField name="multipleEmployment" label="Mehrfachbeschäftigung (MFB)" defaultChecked={d.multipleEmployment ?? false} hint="Weitere Beschäftigung bei einem anderen Arbeitgeber" className="sm:col-span-2 self-end pb-2" />
    </div>
  );
}

export interface BankDefaults { accountHolder?: string | null; iban?: string | null; bic?: string | null; bankName?: string | null }

export function BankFields({ d = {} }: { d?: BankDefaults }) {
  return (
    <div className="grid gap-4 sm:grid-cols-6">
      <Field name="accountHolder" label="Kontoinhaber" defaultValue={s(d.accountHolder)} className="sm:col-span-6" />
      <Field name="iban" label="IBAN" defaultValue={d.iban ? d.iban.replace(/(.{4})/g, "$1 ").trim() : ""} className="sm:col-span-4" autoComplete="off" hint="Wird verschlüsselt gespeichert" />
      <Field name="bic" label="BIC" defaultValue={s(d.bic)} className="sm:col-span-2" />
      <Field name="bankName" label="Bank" defaultValue={s(d.bankName)} className="sm:col-span-6" />
    </div>
  );
}
