import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, CheckCircle2, FileDown, FileText, Lock, Undo2, Trash2, Eye } from "lucide-react";
import { requirePagePermission, can } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";
import { PageHeader, DataRow } from "@/components/page-header";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ActionButton, ActionForm, CheckboxField, Field, SubmitButton } from "@/components/forms";
import { PayslipStatusBadge } from "@/components/status-badges";
import { EMPLOYMENT_TYPES } from "@/lib/payroll/sv-keys";
import type { PayrollResult } from "@/lib/payroll/engine/types";
import { timeInputSchema } from "@/lib/payroll/engine/types";
import { formatDateTime, formatEuro, formatNumber, monthLabel } from "@/lib/utils";
import { laterFinalizedMonths, type PayslipInput } from "@/server/services/payroll";
import { baseHourlyRate } from "@/lib/payroll/engine/automatic-items";
import { PayslipEditor, type WageTypeOption } from "./editor";
import { IssuesList, ResultView } from "./result-view";
import { calculateAction, checkAction, correctionAction, discardAction, finalizeAction } from "../actions";

export const metadata = { title: "Lohnabrechnung" };

const ROMAN = ["", "I", "II", "III", "IV", "V", "VI"];

function StepBar({ status }: { status: string }) {
  const steps = ["Mitarbeiter", "Monat", "Stammdaten", "Arbeitszeit", "Lohnarten", "Berechnen", "Prüfen", "Abschließen"];
  const active = status === "DRAFT" ? 5 : status === "CALCULATED" ? 6 : status === "CHECKED" ? 7 : 8;
  return (
    <ol className="mb-6 grid grid-cols-2 gap-1.5 text-xs min-[400px]:grid-cols-4 lg:grid-cols-8">
      {steps.map((s, i) => (
        <li key={s} className={`rounded-md border px-2 py-1.5 text-center ${i + 1 <= active ? "border-primary bg-primary/10 font-medium text-primary" : "text-muted-foreground"}`}>
          {i + 1}. {s}
        </li>
      ))}
    </ol>
  );
}

export default async function PayslipPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePagePermission("payroll.view");
  const { id } = await params;
  const p = await prisma.payslip.findUnique({
    where: { id },
    include: {
      employee: { include: { taxData: true, socialInsurance: { include: { healthInsurer: true } }, employments: { orderBy: { validFrom: "desc" } } } },
      createdBy: { select: { displayName: true } },
      checkedBy: { select: { displayName: true } },
      finalizedBy: { select: { displayName: true } },
    },
  });
  if (!p) notFound();
  const [versions, wageTypes, later] = await Promise.all([
    prisma.payslip.findMany({ where: { employeeId: p.employeeId, year: p.year, month: p.month }, orderBy: { version: "asc" }, select: { id: true, version: true, status: true, payout: true, finalizedAt: true, correctionReason: true } }),
    prisma.wageType.findMany({ where: { active: true }, orderBy: [{ sortOrder: "asc" }, { code: "asc" }] }),
    p.status === "FINALIZED" ? laterFinalizedMonths(p.employeeId, p.year, p.month) : Promise.resolve(0),
  ]);
  const editable = ["DRAFT", "CALCULATED", "CHECKED"].includes(p.status);
  const canEdit = editable && can(user, "payroll.create");
  const result = p.result as unknown as PayrollResult | null;
  const input = p.input as unknown as PayslipInput;
  const time = timeInputSchema.parse(input?.time ?? {});
  const monthEnd = new Date(Date.UTC(p.year, p.month, 0));
  const emp = p.employee.employments.find((e) => e.validFrom <= monthEnd) ?? null;
  const empData = emp ? { employmentType: emp.employmentType, payType: emp.payType as "HOURLY" | "SALARY", hourlyWage: emp.hourlyWage ? Number(emp.hourlyWage) : null, monthlySalary: emp.monthlySalary ? Number(emp.monthlySalary) : null, weeklyHours: emp.weeklyHours ? Number(emp.weeklyHours) : null } : null;
  const blocking = result?.issues.some((i) => i.level === "BLOCKING") ?? false;
  const hasWarnings = result?.issues.some((i) => i.level === "WARNING") ?? false;
  const isLatest = versions[versions.length - 1]?.id === p.id;
  const e = p.employee;

  const wageOptions: WageTypeOption[] = wageTypes.map((w) => ({
    code: w.code, name: w.name, unit: w.unit, category: w.category, taxTreatment: w.taxTreatment, svTreatment: w.svTreatment,
    defaultPercent: w.defaultPercent ? Number(w.defaultPercent) : null, sfnKind: w.sfnKind,
  }));

  return (
    <>
      <Link href="/abrechnungen" className="mb-2 inline-flex min-h-10 items-center gap-1 text-sm text-muted-foreground hover:text-foreground pointer-coarse:min-h-11"><ArrowLeft className="size-4" /> Abrechnungsarchiv</Link>
      <PageHeader
        title={`Lohnabrechnung ${monthLabel(p.year, p.month)}`}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <Link href={`/mitarbeiter/${e.id}`} className="inline-flex items-center font-medium text-primary hover:underline pointer-coarse:min-h-11">{e.lastName}, {e.firstName}</Link> · Pers.-Nr. {e.personnelNumber} · Version {p.version}
            <PayslipStatusBadge status={p.status} />
          </span>
        }
        actions={
          <>
            {p.pdfDocumentId && can(user, "payroll.pdf") && (
              <Button asChild><a href={`/api/payslips/${p.id}/pdf`}><FileDown /> PDF herunterladen</a></Button>
            )}
            {!p.pdfDocumentId && result && can(user, "payroll.pdf") && (
              <Button variant="outline" asChild><a href={`/api/payslips/${p.id}/pdf`} target="_blank" rel="noopener"><Eye /> PDF-Vorschau (Entwurf)</a></Button>
            )}
            {editable && can(user, "payroll.create") && (
              <ActionButton action={discardAction.bind(null, p.id)} variant="ghost" redirectTo="/abrechnungen/neu" confirmMessage="Diesen Entwurf verwerfen?"><Trash2 /> Verwerfen</ActionButton>
            )}
          </>
        }
      />
      <StepBar status={p.status} />

      {p.correctionReason && (
        <Alert variant="info" className="mb-6">
          <Undo2 />
          <div><AlertTitle>Korrekturabrechnung (Version {p.version})</AlertTitle><AlertDescription>Grund: {p.correctionReason}. Die ursprüngliche Version bleibt unverändert im Archiv.</AlertDescription></div>
        </Alert>
      )}
      {p.status === "FINALIZED" && (
        <Alert variant="success" className="mb-6">
          <Lock />
          <div>
            <AlertTitle>Abgeschlossen und unveränderlich archiviert</AlertTitle>
            <AlertDescription>
              Abgeschlossen am {formatDateTime(p.finalizedAt)} von {p.finalizedBy?.displayName}. PDF-Prüfsumme (SHA-256): <span className="break-all font-mono text-xs">{p.pdfSha256}</span>
              {later > 0 && <p className="mt-1 text-foreground">Hinweis: Für spätere Monate existieren bereits {later} abgeschlossene Abrechnungen. Eine Korrektur dieses Monats wird nicht automatisch in Folgemonate übernommen (keine automatische Rückrechnung).</p>}
            </AlertDescription>
          </div>
        </Alert>
      )}
      {p.status === "CORRECTED" && (
        <Alert variant="warning" className="mb-6">
          <Lock />
          <AlertDescription className="text-foreground">Diese Version wurde durch eine Korrektur ersetzt. Sie bleibt zur Nachvollziehbarkeit unverändert erhalten.</AlertDescription>
        </Alert>
      )}

      {/* Schritt 3: Stammdaten */}
      <Card className="mb-6">
        <CardHeader>
          <CardTitle>3. Stammdaten {editable ? "(aktueller Stand, automatisch geladen)" : "(Stand zum Abrechnungszeitpunkt)"}</CardTitle>
          {editable && <CardDescription>Änderungen bitte in der <Link href={`/mitarbeiter/${e.id}`} className="text-primary hover:underline">Personalakte</Link> vornehmen und danach neu berechnen.</CardDescription>}
        </CardHeader>
        <CardContent className="grid gap-x-8 sm:grid-cols-3">
          {editable ? (
            <>
              <dl>
                <DataRow label="Beschäftigungsart" value={emp ? EMPLOYMENT_TYPES[emp.employmentType as keyof typeof EMPLOYMENT_TYPES] : <span className="text-destructive">fehlt</span>} />
                <DataRow label="Vergütung" value={!emp ? "–" : !can(user, "employees.salary.view") ? "nicht freigegeben" : emp.payType === "HOURLY" ? `${formatEuro(emp.hourlyWage)} / Std.` : `${formatEuro(emp.monthlySalary)} / Monat`} />
                <DataRow label="Wochenstunden" value={formatNumber(emp?.weeklyHours)} />
              </dl>
              <dl>
                <DataRow label="Steuerklasse" value={e.taxData ? (e.taxData.minijobFlatTax && emp?.employmentType === "MINIJOB" ? "Pauschsteuer 2 %" : ROMAN[e.taxData.taxClass]) : "–"} />
                <DataRow label="Kinderfreibeträge" value={e.taxData ? formatNumber(Number(e.taxData.childAllowances), 1) : "–"} />
                <DataRow label="Konfession / Land" value={e.taxData ? `${e.taxData.denomination === "--" ? "keine" : e.taxData.denomination} / ${e.taxData.federalState}` : "–"} />
              </dl>
              <dl>
                <DataRow label="Krankenkasse" value={e.socialInsurance?.healthInsurer?.name ?? "–"} />
                <DataRow label="BGRS / PGRS" value={e.socialInsurance ? `${e.socialInsurance.kvKey}${e.socialInsurance.rvKey}${e.socialInsurance.avKey}${e.socialInsurance.pvKey} / ${e.socialInsurance.personGroup}` : "–"} />
                <DataRow label="KV-Zusatzbeitrag" value={e.socialInsurance ? `${formatNumber(Number(e.socialInsurance.kvAdditionalRate))} %` : "–"} />
              </dl>
            </>
          ) : (
            <SnapshotSummary snapshot={p.masterDataSnapshot as Record<string, Record<string, unknown>> | null} canSalary={can(user, "employees.salary.view")} />
          )}
        </CardContent>
      </Card>

      {/* Schritte 4–6 */}
      {empData && (
        <PayslipEditor
          key={p.lockVersion}
          lockVersion={p.lockVersion}
          initialTime={time}
          initialItems={(input?.manualItems ?? []).map((m) => ({ code: m.code, name: m.name, category: m.category, unit: m.unit ?? null, quantity: m.quantity ?? null, rate: m.rate ?? null, percent: m.percent ?? null, amount: m.amount ?? null, taxTreatment: m.taxTreatment, svTreatment: m.svTreatment }))}
          wageTypes={wageOptions}
          payType={empData.payType}
          hourlyRate={can(user, "employees.salary.view") ? baseHourlyRate(empData) : null}
          disabled={!canEdit}
          calculateAction={calculateAction.bind(null, p.id)}
        />
      )}

      {/* Schritt 7: Ergebnis prüfen */}
      {result && (
        <div className="mt-8 grid gap-6">
          <h2 className="text-lg font-semibold">7. Ergebnis prüfen {p.calculatedAt && <span className="text-sm font-normal text-muted-foreground">– berechnet {formatDateTime(p.calculatedAt)}</span>}</h2>
          <IssuesList result={result} />
          <ResultView result={result} />
        </div>
      )}

      {/* Workflow */}
      <div className="mt-8 grid gap-6 lg:grid-cols-2">
        {p.status === "CALCULATED" && can(user, "payroll.check") && (
          <Card>
            <CardHeader><CardTitle>Abrechnung prüfen</CardTitle><CardDescription>Nur möglich, wenn alle erforderlichen Berechnungen erfolgreich durchgeführt wurden.</CardDescription></CardHeader>
            <CardContent>
              {blocking ? (
                <p className="text-sm text-destructive">Blockierende Hinweise vorhanden – die Abrechnung kann nicht als geprüft markiert werden.</p>
              ) : (
                <ActionForm action={checkAction.bind(null, p.id, p.lockVersion)} className="grid gap-4">
                  {hasWarnings && <CheckboxField name="acknowledge" label="Ich habe die Warnhinweise geprüft und das Ergebnis ist korrekt." />}
                  <div><SubmitButton><CheckCircle2 /> Als geprüft markieren</SubmitButton></div>
                </ActionForm>
              )}
            </CardContent>
          </Card>
        )}
        {p.status === "CHECKED" && (
          <Card>
            <CardHeader><CardTitle>8. Abschließen & PDF erzeugen</CardTitle><CardDescription>Geprüft am {formatDateTime(p.checkedAt)} von {p.checkedBy?.displayName}. Nach dem Abschluss ist die Abrechnung unveränderlich.</CardDescription></CardHeader>
            <CardContent>
              {can(user, "payroll.finalize") ? (
                <ActionButton action={finalizeAction.bind(null, p.id, p.lockVersion)} variant="default" size="default" confirmMessage="Abrechnung endgültig abschließen? Danach sind nur noch Korrekturen als neue Version möglich."><FileText /> Abschließen und PDF erzeugen</ActionButton>
              ) : (
                <p className="text-sm text-muted-foreground">Keine Berechtigung zum Abschließen.</p>
              )}
            </CardContent>
          </Card>
        )}
        {p.status === "FINALIZED" && isLatest && can(user, "payroll.correct") && (
          <Card>
            <CardHeader><CardTitle>Korrektur erstellen</CardTitle><CardDescription>Legt eine neue Version an. Die abgeschlossene Abrechnung wird nicht überschrieben.</CardDescription></CardHeader>
            <CardContent>
              <ActionForm action={correctionAction.bind(null, p.id)} redirectToPrefix="/abrechnungen/" className="grid gap-3">
                <Field name="reason" label="Korrekturgrund" required placeholder="z. B. Nachträglich gemeldete Überstunden" />
                <div><SubmitButton variant="outline"><Undo2 /> Korrekturversion anlegen</SubmitButton></div>
              </ActionForm>
            </CardContent>
          </Card>
        )}
        <Card>
          <CardHeader><CardTitle>Versionen & Verlauf</CardTitle></CardHeader>
          <Table>
            <TableHeader><TableRow><TableHead>Version</TableHead><TableHead>Status</TableHead><TableHead className="text-right">Auszahlung</TableHead><TableHead>Abgeschlossen</TableHead><TableHead /></TableRow></TableHeader>
            <TableBody>
              {versions.map((v) => (
                <TableRow key={v.id} className={v.id === p.id ? "bg-primary/5" : undefined}>
                  <TableCell>{v.version}</TableCell>
                  <TableCell><PayslipStatusBadge status={v.status} /></TableCell>
                  <TableCell className="text-right tabular">{formatEuro(v.payout)}</TableCell>
                  <TableCell>{formatDateTime(v.finalizedAt)}</TableCell>
                  <TableCell className="text-right">{v.id !== p.id && <Button variant="ghost" size="sm" asChild><Link href={`/abrechnungen/${v.id}`}>Öffnen</Link></Button>}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <CardContent className="pt-3 text-xs text-muted-foreground">
            Erstellt von {p.createdBy.displayName} am {formatDateTime(p.createdAt)}
            {p.checkedAt && <> · geprüft von {p.checkedBy?.displayName} am {formatDateTime(p.checkedAt)}</>}
          </CardContent>
        </Card>
      </div>
    </>
  );
}

function SnapshotSummary({ snapshot, canSalary }: { snapshot: Record<string, Record<string, unknown>> | null; canSalary: boolean }) {
  if (!snapshot) return <p className="text-sm text-muted-foreground">Keine Momentaufnahme vorhanden.</p>;
  const emp = snapshot.employment ?? {};
  const tax = snapshot.tax ?? {};
  const sv = snapshot.sv ?? {};
  return (
    <>
      <dl>
        <DataRow label="Beschäftigungsart" value={EMPLOYMENT_TYPES[emp.employmentType as keyof typeof EMPLOYMENT_TYPES] ?? String(emp.employmentType ?? "–")} />
        <DataRow label="Vergütung" value={!canSalary ? "nicht freigegeben" : emp.payType === "HOURLY" ? `${formatEuro(emp.hourlyWage as number)} / Std.` : `${formatEuro(emp.monthlySalary as number)} / Monat`} />
      </dl>
      <dl>
        <DataRow label="Steuerklasse" value={ROMAN[Number(tax.taxClass)] ?? "–"} />
        <DataRow label="Konfession / Land" value={`${tax.denomination === "--" ? "keine" : tax.denomination} / ${tax.federalState}`} />
      </dl>
      <dl>
        <DataRow label="Krankenkasse" value={String(sv.healthInsurerName ?? "–")} />
        <DataRow label="BGRS / PGRS" value={`${sv.kvKey}${sv.rvKey}${sv.avKey}${sv.pvKey} / ${sv.personGroup}`} />
      </dl>
    </>
  );
}
