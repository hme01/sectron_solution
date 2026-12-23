import Link from "next/link";
import { Trash2 } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { ActionButton, ActionForm, Field, SubmitButton } from "@/components/forms";
import type { CurrentUser } from "@/lib/auth/guard";
import { loadInsurerRecords } from "@/server/services/insurers";
import { insurerDeletionPreview } from "@/server/services/deletion";
import { todayIso } from "@/server/services/periods";
import { effectiveRates, type InsurerRecord } from "@/lib/import/insurer-csv";
import { prisma } from "@/lib/db";
import { formatDate, formatNumber } from "@/lib/utils";
import { deleteRatePeriodAction, saveInsurerAction } from "./actions";
import { DeleteInsurer } from "./delete-insurer";

const rate = (v: number | null) => (v === null ? "" : formatNumber(v));

/** Selten gebrauchte Angaben – im Formular eingeklappt, werden aber immer mitgesendet. */
function ExtraFields({ id, insurer }: { id: string; insurer?: InsurerRecord }) {
  return (
    <details className="col-span-full">
      <summary className="cursor-pointer text-sm text-muted-foreground">Weitere Angaben (IK, Beitragssätze, Bemerkung)</summary>
      <div className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        <Field name="ikNumber" id={`${id}-ik`} label="Institutionskennzeichen (IK)" defaultValue={insurer?.ik ?? ""} />
        <Field name="generalRate" id={`${id}-general`} label="Allg. Beitragssatz % (Info)" defaultValue={rate(insurer?.generalRate ?? null)} />
        <Field name="insolvencyRate" id={`${id}-insolvency`} label="Insolvenzgeldumlage % (Info)" defaultValue={rate(insurer?.insolvencyRate ?? null)} />
        <Field name="u1Reimbursement" id={`${id}-reimb`} label="U1-Erstattung % (Info)" defaultValue={rate(insurer?.u1Reimbursement ?? null)} />
        <Field name="note" id={`${id}-note`} label="Bemerkung" defaultValue={insurer?.note ?? ""} className="col-span-full" />
      </div>
    </details>
  );
}

export async function InsurersCard({ user }: { user: CurrentUser }) {
  const [insurers, rows] = await Promise.all([
    loadInsurerRecords(),
    prisma.healthInsurer.findMany({ select: { id: true, active: true, rates: { orderBy: { validFrom: "desc" }, select: { id: true, validFrom: true, validTo: true, additionalRate: true, u1Rate: true, u2Rate: true } } } }),
  ]);
  const admin = user.roleKey === "ADMIN";
  const previews = new Map(admin ? await Promise.all(insurers.map(async (i) => [i.id, await insurerDeletionPreview(user, i.id)] as const)) : []);
  const today = todayIso();
  return (
    <Card>
      <CardHeader>
        <CardTitle>Krankenkassen</CardTitle>
        <CardDescription>
          Kassenindividueller Zusatzbeitrag und Umlagesätze (U1/U2) – angezeigt werden die heute geltenden Werte. Kassendaten aus CSV- oder
          PDF-Dateien übernehmen Sie im{" "}
          <Link href="/datenimport#krankenkassen" className="text-primary underline underline-offset-4">Datenimport</Link>.
        </CardDescription>
      </CardHeader>
      <div className="divide-y border-t">
        {insurers.map((i) => {
          const now = effectiveRates(i, today);
          const row = rows.find((r) => r.id === i.id)!;
          const preview = previews.get(i.id);
          return (
            <div key={i.id} className="grid gap-2 px-4 py-3 sm:px-6">
              <ActionForm key={JSON.stringify([i, now.period?.validFrom])} action={saveInsurerAction.bind(null, i.id)} className="grid grid-cols-2 items-end gap-2 md:grid-cols-[2fr_1fr_1fr_1fr_1fr_auto_auto]">
                <Field name="name" id={`${i.id}-name`} label="Name" defaultValue={i.name} className="col-span-2 md:col-span-1" />
                <Field name="betriebsnummer" id={`${i.id}-bnr`} label="Betriebsnr." defaultValue={i.betriebsnummer ?? ""} />
                <Field name="additionalRate" id={`${i.id}-add`} label="Zusatzbeitrag %" defaultValue={formatNumber(now.additionalRate)} />
                <Field name="u1Rate" id={`${i.id}-u1`} label="U1 %" defaultValue={formatNumber(now.u1Rate)} />
                <Field name="u2Rate" id={`${i.id}-u2`} label="U2 %" defaultValue={formatNumber(now.u2Rate)} />
                <label className="flex h-11 items-center gap-2 text-sm md:h-9"><input type="checkbox" name="active" defaultChecked={row.active} className="size-5 md:size-4" /> aktiv</label>
                <SubmitButton size="sm" variant="outline">Speichern</SubmitButton>
                <ExtraFields id={i.id} insurer={{ ...i, ...now }} />
              </ActionForm>
              {now.expired && <p className="text-xs text-destructive">Der letzte Beitragssatz-Zeitraum ist abgelaufen – bitte aktuelle Kassendaten erfassen.</p>}
              {row.rates.length > 0 && (
                <details>
                  <summary className="cursor-pointer text-sm text-muted-foreground">Beitragssatz-Zeiträume ({row.rates.length})</summary>
                  <ul className="mt-2 grid gap-1 text-sm">
                    {row.rates.map((p) => (
                      <li key={p.id} className="flex flex-wrap items-center gap-x-3 gap-y-1">
                        <span className="font-medium">{formatDate(p.validFrom)} – {p.validTo ? formatDate(p.validTo) : "unbefristet"}</span>
                        <span className="text-muted-foreground">Zusatzbeitrag {formatNumber(p.additionalRate)} % · U1 {formatNumber(p.u1Rate)} % · U2 {formatNumber(p.u2Rate)} %</span>
                        <ActionButton action={deleteRatePeriodAction.bind(null, p.id)} variant="ghost" confirmMessage="Diesen Beitragssatz-Zeitraum löschen?"><Trash2 /></ActionButton>
                      </li>
                    ))}
                  </ul>
                </details>
              )}
              {preview && (
                <div>
                  <DeleteInsurer id={i.id} preview={preview} others={insurers.filter((o) => o.id !== i.id).map((o) => ({ id: o.id, name: o.name }))}>
                    <Button variant="ghost" size="sm" className="text-destructive"><Trash2 /> Krankenkasse löschen</Button>
                  </DeleteInsurer>
                </div>
              )}
            </div>
          );
        })}
        {insurers.length === 0 && <p className="px-4 py-3 text-sm text-muted-foreground sm:px-6">Noch keine Krankenkasse angelegt.</p>}
      </div>
      <CardContent className="border-t pt-4">
        <h4 className="mb-3 text-sm font-semibold">Neue Krankenkasse</h4>
        <ActionForm action={saveInsurerAction.bind(null, null)} resetOnSuccess className="grid grid-cols-2 items-end gap-3 lg:grid-cols-[2fr_1fr_1fr_1fr_1fr_auto]">
          <Field name="name" label="Name" className="col-span-2 lg:col-span-1" />
          <Field name="betriebsnummer" label="Betriebsnr." />
          <Field name="additionalRate" label="Zusatzbeitrag %" defaultValue="0" />
          <Field name="u1Rate" label="U1 %" defaultValue="0" />
          <Field name="u2Rate" label="U2 %" defaultValue="0" />
          <input type="hidden" name="active" value="on" />
          <div><SubmitButton>Hinzufügen</SubmitButton></div>
          <ExtraFields id="new" />
        </ActionForm>
      </CardContent>
    </Card>
  );
}
