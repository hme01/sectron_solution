import { requirePagePermission, can } from "@/lib/auth/guard";
import { PageHeader } from "@/components/page-header";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ActionButton, ActionForm, CheckboxField, Field, FormSection, SelectField, SubmitButton } from "@/components/forms";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Info } from "lucide-react";
import { getCompanyView } from "@/server/services/company";
import { FEDERAL_STATES } from "@/lib/payroll/params/types";
import { maskValue } from "@/lib/crypto";
import { formatIban } from "@/lib/validation/identifiers";
import { removeLogoAction, updateCompanyAction, uploadLogoAction } from "./actions";

export const metadata = { title: "Firma" };

export default async function CompanyPage() {
  const user = await requirePagePermission("company.view");
  const c = await getCompanyView();
  const editable = can(user, "company.edit");
  const v = (x: string | null | undefined) => x ?? "";

  return (
    <>
      <PageHeader title="Firmeninformationen" description="Änderungen gelten für künftige Abrechnungen. Abgeschlossene Abrechnungen behalten die damaligen Firmendaten." />
      <Alert variant="info" className="mb-6">
        <Info />
        <AlertDescription className="text-foreground">Jede abgeschlossene Abrechnung speichert eine unveränderliche Kopie der Firmendaten zum Abrechnungszeitpunkt.</AlertDescription>
      </Alert>
      <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
        <Card>
          <CardContent className="pt-6">
            <ActionForm action={updateCompanyAction} className="grid gap-8">
              <input type="hidden" name="version" value={c.version} />
              <fieldset disabled={!editable} className="grid gap-8">
                <FormSection title="Unternehmen">
                  <div className="grid gap-4 sm:grid-cols-2">
                    <Field name="name" label="Firmenname" defaultValue={c.name} required className="sm:col-span-2" />
                    <Field name="legalForm" label="Rechtsform" defaultValue={v(c.legalForm)} placeholder="z. B. GmbH" />
                    <Field name="managingDirector" label="Geschäftsführer" defaultValue={v(c.managingDirector)} />
                  </div>
                </FormSection>
                <FormSection title="Anschrift & Kontakt">
                  <div className="grid gap-4 sm:grid-cols-6">
                    <Field name="street" label="Straße und Hausnummer" defaultValue={v(c.street)} className="sm:col-span-6" />
                    <Field name="zip" label="PLZ" defaultValue={v(c.zip)} className="sm:col-span-2" />
                    <Field name="city" label="Ort" defaultValue={v(c.city)} className="sm:col-span-4" />
                    <SelectField name="federalState" label="Bundesland (Betriebsstätte)" options={FEDERAL_STATES} defaultValue={c.federalState} className="sm:col-span-3" />
                    <Field name="phone" label="Telefon" defaultValue={v(c.phone)} className="sm:col-span-3" />
                    <Field name="email" label="E-Mail-Adresse" type="email" defaultValue={v(c.email)} className="sm:col-span-6" />
                  </div>
                </FormSection>
                <FormSection title="Steuer & Sozialversicherung">
                  <div className="grid gap-4 sm:grid-cols-2">
                    <Field name="taxNumber" label="Steuernummer" defaultValue={v(c.taxNumber)} />
                    <Field name="taxOffice" label="Finanzamt" defaultValue={v(c.taxOffice)} />
                    <Field name="betriebsnummer" label="Betriebsnummer" defaultValue={v(c.betriebsnummer)} hint="8-stellig (Bundesagentur für Arbeit)" />
                    <CheckboxField name="u1Participation" label="Teilnahme am Umlageverfahren U1" defaultChecked={c.u1Participation} hint="Nur Betriebe mit bis zu 30 Beschäftigten" className="self-end pb-2" />
                  </div>
                </FormSection>
                <FormSection title="Bankverbindung">
                  <div className="grid gap-4 sm:grid-cols-2">
                    {editable ? (
                      <Field name="iban" label="IBAN" defaultValue={c.iban ? formatIban(c.iban) : ""} className="sm:col-span-2" autoComplete="off" />
                    ) : (
                      <Field name="ibanMasked" label="IBAN" defaultValue={maskValue(c.iban)} readOnly className="sm:col-span-2" />
                    )}
                    <Field name="bic" label="BIC" defaultValue={v(c.bic)} />
                    <Field name="bankName" label="Bankname" defaultValue={v(c.bankName)} />
                  </div>
                </FormSection>
              </fieldset>
              {editable && <div><SubmitButton>Firmendaten speichern</SubmitButton></div>}
            </ActionForm>
          </CardContent>
        </Card>
        <Card className="h-fit">
          <CardHeader>
            <CardTitle>Firmenlogo</CardTitle>
            <CardDescription>Optional, PNG oder JPEG, max. 1 MB. Wird auf der PDF-Abrechnung links oberhalb der Anschrift gedruckt – ohne Logo bleibt die Abrechnung im neutralen Standardlayout.</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4">
            <div className="flex h-32 items-center justify-center rounded-lg border bg-muted/40">
              {c.logoDocumentId ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={`/api/company/logo?v=${c.logoDocumentId}`} alt="Firmenlogo" className="max-h-28 max-w-full object-contain" />
              ) : (
                <span className="text-sm text-muted-foreground">Kein Logo hinterlegt</span>
              )}
            </div>
            {editable && (
              <>
                <ActionForm action={uploadLogoAction} className="grid gap-3">
                  <input type="file" name="logo" accept="image/png,image/jpeg" className="w-full min-w-0 text-sm file:mr-3 file:rounded-md file:border file:bg-card file:px-3 file:py-2" />
                  <SubmitButton variant="outline">Logo hochladen</SubmitButton>
                </ActionForm>
                {c.logoDocumentId && <ActionButton action={removeLogoAction} variant="ghost" confirmMessage="Logo entfernen?">Logo entfernen</ActionButton>}
              </>
            )}
          </CardContent>
        </Card>
      </div>
    </>
  );
}
