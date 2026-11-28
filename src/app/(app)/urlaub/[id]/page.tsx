import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Trash2 } from "lucide-react";
import { requirePagePermission, can } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";
import { PageHeader } from "@/components/page-header";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ActionButton, ActionForm, Field, SelectField, SubmitButton } from "@/components/forms";
import { vacationOverview } from "@/server/services/vacation";
import { currentPayrollMonth } from "@/server/services/periods";
import { formatDate, formatNumber } from "@/lib/utils";
import { addVacationAction, deleteVacationAction, saveEntitlementAction } from "../actions";

export const metadata = { title: "Urlaub" };

function Stat({ label, value, tone }: { label: string; value: string; tone?: string }) {
  return (
    <Card><CardContent className="pt-5"><p className="text-sm text-muted-foreground">{label}</p><p className={`mt-1 text-2xl font-semibold tabular ${tone ?? ""}`}>{value}</p></CardContent></Card>
  );
}

export default async function EmployeeVacationPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ jahr?: string }> }) {
  const user = await requirePagePermission("vacation.view");
  const { id } = await params;
  const sp = await searchParams;
  const cur = currentPayrollMonth();
  const year = Number(sp.jahr) || cur.year;
  const e = await prisma.employee.findUnique({ where: { id }, select: { id: true, firstName: true, lastName: true, personnelNumber: true } });
  if (!e) notFound();
  const o = await vacationOverview(id, year);
  const editable = can(user, "vacation.edit");
  return (
    <>
      <Link href={`/urlaub?jahr=${year}`} className="mb-2 inline-flex min-h-10 items-center gap-1 text-sm text-muted-foreground hover:text-foreground pointer-coarse:min-h-11"><ArrowLeft className="size-4" /> Urlaubsübersicht</Link>
      <PageHeader title={`Urlaub ${year}: ${e.firstName} ${e.lastName}`} description={`Pers.-Nr. ${e.personnelNumber}`} actions={
        <form className="flex items-center gap-2">
          <NativeSelect name="jahr" defaultValue={String(year)}>{[cur.year - 2, cur.year - 1, cur.year, cur.year + 1].map((y) => <option key={y} value={y}>{y}</option>)}</NativeSelect>
          <Button type="submit" variant="secondary">Jahr</Button>
        </form>
      } />
      <div className="mb-6 grid gap-4 sm:grid-cols-4">
        <Stat label="Jahresurlaub" value={formatNumber(o.entitlement, 1)} />
        <Stat label="Resturlaub Vorjahr" value={formatNumber(o.carryOver, 1)} />
        <Stat label="Genommen" value={formatNumber(o.taken, 1)} />
        <Stat label="Verbleibend" value={formatNumber(o.remaining, 1)} tone={o.remaining < 0 ? "text-destructive" : "text-success"} />
      </div>
      <div className="grid gap-6 lg:grid-cols-[1fr_380px]">
        <Card>
          <CardHeader><CardTitle>Urlaubshistorie {year}</CardTitle></CardHeader>
          <Table>
            <TableHeader><TableRow><TableHead>Von</TableHead><TableHead>Bis</TableHead><TableHead>Art</TableHead><TableHead className="text-right">Tage</TableHead><TableHead>Notiz</TableHead><TableHead /></TableRow></TableHeader>
            <TableBody>
              {o.entries.length === 0 && <TableRow><TableCell colSpan={6} className="text-muted-foreground">Keine Einträge.</TableCell></TableRow>}
              {o.entries.map((v) => (
                <TableRow key={v.id}>
                  <TableCell>{formatDate(v.startDate)}</TableCell>
                  <TableCell>{formatDate(v.endDate)}</TableCell>
                  <TableCell>{v.type === "URLAUB" ? "Urlaub" : "Sonderurlaub"}</TableCell>
                  <TableCell className="text-right tabular">{formatNumber(Number(v.days), 1)}</TableCell>
                  <TableCell className="text-muted-foreground">{v.note ?? ""}</TableCell>
                  <TableCell className="text-right">{editable && <ActionButton action={deleteVacationAction.bind(null, id, v.id)} variant="ghost" confirmMessage="Eintrag löschen?"><Trash2 /></ActionButton>}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <CardContent />
        </Card>
        {editable && (
          <div className="grid h-fit gap-6">
            <Card>
              <CardHeader><CardTitle>Urlaub eintragen</CardTitle><CardDescription>Tage = Arbeitstage (Feiertage bitte abziehen). Wird im Abrechnungsassistenten vorbelegt.</CardDescription></CardHeader>
              <CardContent>
                <ActionForm action={addVacationAction.bind(null, id)} resetOnSuccess className="grid gap-3 sm:grid-cols-2">
                  <Field name="startDate" label="Von" type="date" required />
                  <Field name="endDate" label="Bis" type="date" required />
                  <Field name="days" label="Arbeitstage" inputMode="decimal" required />
                  <SelectField name="type" label="Art" options={{ URLAUB: "Urlaub", SONDERURLAUB: "Sonderurlaub" }} defaultValue="URLAUB" />
                  <Field name="note" label="Notiz" className="sm:col-span-2" />
                  <div className="sm:col-span-2"><SubmitButton>Eintragen</SubmitButton></div>
                </ActionForm>
              </CardContent>
            </Card>
            <Card>
              <CardHeader><CardTitle>Anspruch {year}</CardTitle><CardDescription>{o.stored ? "Gespeicherter Anspruch." : "Vorschlag aus Beschäftigungsstand (anteilig bei Ein-/Austritt)."}{o.suggestedCarryOver !== null ? ` Rest aus ${year - 1}: ${formatNumber(o.suggestedCarryOver, 1)} Tage.` : ""}</CardDescription></CardHeader>
              <CardContent>
                <ActionForm action={saveEntitlementAction.bind(null, id, year)} className="grid gap-3 sm:grid-cols-2">
                  <Field name="entitlementDays" label="Jahresurlaub" defaultValue={formatNumber(o.entitlement, 1)} />
                  <Field name="carryOverDays" label="Resturlaub Vorjahr" defaultValue={formatNumber(o.stored ? o.carryOver : (o.suggestedCarryOver ?? 0), 1)} />
                  <Field name="note" label="Notiz" defaultValue={o.note ?? ""} className="sm:col-span-2" />
                  <div className="sm:col-span-2"><SubmitButton variant="outline">Anspruch speichern</SubmitButton></div>
                </ActionForm>
              </CardContent>
            </Card>
          </div>
        )}
      </div>
    </>
  );
}
