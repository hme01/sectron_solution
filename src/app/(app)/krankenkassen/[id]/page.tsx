import Link from "next/link";
import { notFound } from "next/navigation";
import { AlertTriangle, ArrowLeft } from "lucide-react";
import { requirePagePermission, can } from "@/lib/auth/guard";
import { PageHeader } from "@/components/page-header";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ActionForm, CheckboxField, Field, SelectField, SubmitButton } from "@/components/forms";
import { ConfirmButton } from "@/components/delete-dialog";
import { DOCUMENT_KINDS } from "@/lib/records/model";
import { formatDate, formatNumber } from "@/lib/utils";
import { getInsurer } from "@/server/services/insurers";
import { deleteRecordsAction } from "../../record-actions";
import { deleteRatePeriodAction, moveInsuredAction, saveInsurerAction } from "../actions";

export const metadata = { title: "Krankenkasse" };

export default async function InsurerPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePagePermission("settings.manage"), { id } = await params, isNew = id === "neu";
  const data = isNew ? null : await getInsurer(user, id);
  if (!isNew && !data) notFound();
  const i = data?.insurer, now = data?.now, blank = !i || i.incomplete, text = (v: number | null | undefined) => (v === null || v === undefined ? "" : formatNumber(v));
  return (
    <>
      <Link href="/krankenkassen" className="mb-2 inline-flex min-h-10 items-center gap-1 text-sm text-muted-foreground hover:text-foreground pointer-coarse:min-h-11"><ArrowLeft className="size-4" /> Alle Krankenkassen</Link>
      <PageHeader title={i?.name ?? "Neue Krankenkasse"} actions={i && <ConfirmButton label="Krankenkasse löschen" title={`${i.name} löschen?`} text={`${data!.members.length ? `${data!.members.length} Mitarbeiter ${data!.members.length === 1 ? "steht" : "stehen"} danach ohne Krankenkasse da. ` : ""}Abgeschlossene Abrechnungen bleiben unverändert. Im Papierkorb lässt sich die Krankenkasse wiederherstellen.`} action={deleteRecordsAction.bind(null, "insurer", [id])} redirectTo="/krankenkassen" />} />
      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="grid gap-6">
          {i?.incomplete && <Alert variant="warning"><AlertTriangle /><AlertDescription className="text-foreground">Zusatzbeitrag und Umlagesätze fehlen noch. Bis dahin lassen sich die Versicherten nicht abrechnen.</AlertDescription></Alert>}
          {data?.expired && <Alert variant="warning"><AlertTriangle /><AlertDescription className="text-foreground">Der letzte Beitragszeitraum ist abgelaufen. Bitte die aktuellen Sätze eintragen.</AlertDescription></Alert>}
          <Card>
            <CardContent className="pt-5">
              <ActionForm key={JSON.stringify([i, now])} action={saveInsurerAction.bind(null, i?.id ?? null)} {...(isNew ? { redirectToPrefix: "/krankenkassen/" } : {})} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                <Field name="name" label="Name" defaultValue={i?.name ?? ""} className="sm:col-span-2" autoFocus={isNew} />
                <Field name="betriebsnummer" label="Betriebsnummer der Kasse" inputMode="numeric" defaultValue={i?.betriebsnummer ?? ""} />
                <Field name="additionalRate" label="Zusatzbeitrag, %" inputMode="decimal" defaultValue={blank ? "" : text(now!.additionalRate)} hint="z. B. 2,9" />
                <Field name="u1Rate" label="Umlage U1, %" inputMode="decimal" defaultValue={blank ? "" : text(now!.u1Rate)} />
                <Field name="u2Rate" label="Umlage U2, %" inputMode="decimal" defaultValue={blank ? "" : text(now!.u2Rate)} />
                {i && !i.incomplete && <Field name="validFrom" label="Sätze gelten ab" type="date" hint="nur ausfüllen, wenn sich die Sätze ändern; leer = heutige Sätze berichtigen" className="sm:col-span-2" />}
                <details className="sm:col-span-2 lg:col-span-3">
                  <summary className="cursor-pointer pointer-coarse:py-3 text-sm text-muted-foreground">Weitere Angaben</summary>
                  <div className="mt-3 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                    <Field name="generalRate" label="Allgemeiner Beitragssatz, %" inputMode="decimal" defaultValue={text(now?.generalRate)} hint="leer = gesetzlicher Satz" />
                    <Field name="insolvencyRate" label="Insolvenzgeldumlage, %" inputMode="decimal" defaultValue={text(now?.insolvencyRate)} hint="leer = gesetzlicher Satz" />
                    <Field name="u1Reimbursement" label="Erstattung U1, %" inputMode="decimal" defaultValue={text(now?.u1Reimbursement)} hint="nur Dokumentation" />
                    <Field name="ikNumber" label="Institutionskennzeichen" inputMode="numeric" defaultValue={i?.ik ?? ""} />
                    <Field name="note" label="Bemerkung" defaultValue={i?.note ?? ""} className="sm:col-span-2" />
                    <CheckboxField name="active" label="Zur Auswahl anbieten" defaultChecked={!i?.inactive} />
                  </div>
                </details>
                <div className="flex flex-wrap gap-2 sm:col-span-2 lg:col-span-3"><SubmitButton>Speichern</SubmitButton><Button variant="outline" asChild><Link href="/krankenkassen">Abbrechen</Link></Button></div>
              </ActionForm>
            </CardContent>
          </Card>
          {!!i?.rates?.length && (
            <Card>
              <CardHeader><CardTitle>Beitragssätze nach Zeitraum</CardTitle></CardHeader>
              <ul className="divide-y border-t text-sm">
                {[...i.rates].reverse().map((r) => (
                  <li key={r.validFrom} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2 sm:px-6">
                    <span className="font-medium">ab {formatDate(r.validFrom)}{r.validTo ? ` bis ${formatDate(r.validTo)}` : ""}</span>
                    {now?.validFrom === r.validFrom && <Badge variant="success">heute</Badge>}
                    <span className="min-w-0 flex-1 text-muted-foreground">Zusatzbeitrag {formatNumber(r.additionalRate)} % · U1 {formatNumber(r.u1Rate)} % · U2 {formatNumber(r.u2Rate)} %</span>
                    <ConfirmButton label={`Zeitraum ab ${formatDate(r.validFrom)} löschen`} title="Zeitraum löschen?" text="Künftige Abrechnungen rechnen dann mit den übrigen Sätzen. Abgeschlossene bleiben unverändert." action={deleteRatePeriodAction.bind(null, i.id, r.validFrom)} />
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>
        {data && (
          <aside className="grid gap-4 md:grid-cols-2 xl:grid-cols-1">
            <Card>
              <CardHeader><CardTitle>Mitarbeiter</CardTitle></CardHeader>
              <CardContent className="grid gap-4 text-sm">
                {data.members.length ? <ul className="grid gap-1.5">{data.members.map((e) => <li key={e.id}><Link href={`/mitarbeiter/${e.id}`} className="text-primary hover:underline">{e.name}</Link></li>)}</ul> : <p className="text-muted-foreground">Niemand zugeordnet.</p>}
                {data.members.length > 0 && data.others.length > 0 && can(user, "employees.sv.edit") && (
                  <details>
                    <summary className="cursor-pointer pointer-coarse:py-3 text-muted-foreground">Alle auf eine andere Kasse umstellen</summary>
                    <ActionForm action={moveInsuredAction.bind(null, i!.id)} className="mt-3 grid gap-3"><SelectField name="to" label="Neue Krankenkasse" placeholder="– bitte wählen –" options={data.others.map((o) => ({ value: o.id, label: o.name }))} /><div><SubmitButton size="sm">Umstellen</SubmitButton></div></ActionForm>
                  </details>
                )}
              </CardContent>
            </Card>
            {can(user, "documents.view") && (
              <Card>
                <CardHeader><CardTitle>Schreiben und Dokumente</CardTitle></CardHeader>
                <CardContent className="text-sm">
                  {data.documents.length ? <ul className="grid gap-1.5">{data.documents.map((d) => <li key={d.id}><a href={`/api/dokumente/${d.id}`} target="_blank" rel="noopener" className="break-words text-primary hover:underline">{d.name}</a><span className="block text-xs text-muted-foreground">{DOCUMENT_KINDS[d.kind]}</span></li>)}</ul> : <p className="text-muted-foreground">Keine Dokumente abgelegt.</p>}
                </CardContent>
              </Card>
            )}
          </aside>
        )}
      </div>
    </>
  );
}
