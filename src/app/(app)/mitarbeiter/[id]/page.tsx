import Link from "next/link";
import { notFound } from "next/navigation";
import { Archive, ArchiveRestore, ArrowLeft, Calculator, CalendarDays, Trash2, Lock, FileText, FileJson } from "lucide-react";
import { requirePagePermission, can } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";
import { PageHeader, DataRow } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ActionButton, ActionForm, SubmitButton } from "@/components/forms";
import { EmployeeStatusBadge, PayslipStatusBadge } from "@/components/status-badges";
import { getEmployeeView } from "@/server/services/employees";
import { getCompany } from "@/server/services/company";
import { AV_KEYS, DENOMINATIONS, EMPLOYMENT_TYPES, KV_KEYS, PAY_TYPES, PERSON_GROUPS, PV_KEYS, RV_KEYS, contributionGroupKey } from "@/lib/payroll/sv-keys";
import { FEDERAL_STATES } from "@/lib/payroll/params/types";
import { formatDate, formatEuro, formatNumber, monthLabel } from "@/lib/utils";
import { formatIban } from "@/lib/validation/identifiers";
import { BankFields, EmploymentFields, PersonalFields, SvFields, TaxFields } from "../employee-fields";
import { archiveEmployeeAction, deleteEmployeeAction, deleteEmploymentAction, updateEmployeeSectionAction } from "../actions";

export const metadata = { title: "Personalakte" };

const ROMAN = ["", "I", "II", "III", "IV", "V", "VI"];

function Restricted({ what }: { what: string }) {
  return (
    <div className="flex items-center gap-2 rounded-lg border border-dashed p-6 text-sm text-muted-foreground">
      <Lock className="size-4" /> {what} sind für Ihre Rolle nicht freigegeben.
    </div>
  );
}

export default async function EmployeeDetailPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ tab?: string }> }) {
  const user = await requirePagePermission("employees.view");
  const { id } = await params;
  const sp = await searchParams;
  const e = await getEmployeeView(user, id);
  if (!e) notFound();
  const [insurers, company, payslips] = await Promise.all([
    prisma.healthInsurer.findMany({ where: { active: true }, orderBy: { name: "asc" } }),
    getCompany(),
    can(user, "payroll.view")
      ? prisma.payslip.findMany({ where: { employeeId: id }, orderBy: [{ year: "desc" }, { month: "desc" }, { version: "desc" }], take: 36 })
      : Promise.resolve([]),
  ]);
  const p = e.personal;
  const type = e.employment?.employmentType ?? "VOLLZEIT";
  const isMinijob = type === "MINIJOB";
  const insurerOpts = insurers.map((i) => ({ id: i.id, name: i.name, additionalRate: Number(i.additionalRate) }));
  const act = (section: "personal" | "tax" | "sv" | "bank" | "employment") => updateEmployeeSectionAction.bind(null, id, section);

  return (
    <>
      <Link href="/mitarbeiter" className="mb-2 inline-flex min-h-10 items-center gap-1 text-sm text-muted-foreground hover:text-foreground pointer-coarse:min-h-11"><ArrowLeft className="size-4" /> Mitarbeiter</Link>
      <PageHeader
        title={`${p.firstName} ${p.lastName}`}
        description={
          <span className="flex flex-wrap items-center gap-2">
            Pers.-Nr. {p.personnelNumber} · {EMPLOYMENT_TYPES[type as keyof typeof EMPLOYMENT_TYPES] ?? type} · Eintritt {formatDate(p.entryDate)}
            {p.exitDate && <> · Austritt {formatDate(p.exitDate)}</>} <EmployeeStatusBadge status={e.status} />
          </span>
        }
        actions={
          <>
            {can(user, "payroll.create") && e.status !== "ARCHIVED" && (
              <Button asChild><Link href={`/abrechnungen/neu?mitarbeiter=${id}`}><Calculator /> Abrechnung</Link></Button>
            )}
            {can(user, "vacation.view") && (
              <Button variant="outline" asChild><Link href={`/urlaub/${id}`}><CalendarDays /> Urlaub</Link></Button>
            )}
            {can(user, "payroll.view", "employees.tax.view", "employees.sv.view") && (
              <Button variant="outline" asChild><a href={`/api/employees/${id}/lohnkonto?jahr=${new Date().getFullYear()}`} target="_blank" rel="noopener"><FileText /> Lohnkonto {new Date().getFullYear()}</a></Button>
            )}
            {user.roleKey === "ADMIN" && can(user, "data.export") && (
              <Button variant="ghost" asChild title="Datenauskunft nach Art. 15 DSGVO"><a href={`/api/employees/${id}/export`}><FileJson /> Datenauskunft</a></Button>
            )}
            {can(user, "employees.archive") &&
              (e.status === "ARCHIVED" ? (
                <ActionButton action={archiveEmployeeAction.bind(null, id, false)}><ArchiveRestore /> Reaktivieren</ActionButton>
              ) : (
                <ActionButton action={archiveEmployeeAction.bind(null, id, true)} confirmMessage="Mitarbeiter archivieren? Die Daten bleiben vollständig erhalten."><Archive /> Archivieren</ActionButton>
              ))}
            {user.roleKey === "ADMIN" && payslips.length === 0 && (
              <ActionButton action={deleteEmployeeAction.bind(null, id)} variant="ghost" redirectTo="/mitarbeiter" confirmMessage="Mitarbeiter endgültig löschen? Nur möglich, solange keine Abrechnungen existieren."><Trash2 /></ActionButton>
            )}
          </>
        }
      />

      <Tabs defaultValue={sp.tab ?? "personal"}>
        <TabsList>
          <TabsTrigger value="personal">Persönliche Daten</TabsTrigger>
          <TabsTrigger value="employment">Beschäftigung</TabsTrigger>
          <TabsTrigger value="tax">Steuer</TabsTrigger>
          <TabsTrigger value="sv">Sozialversicherung</TabsTrigger>
          <TabsTrigger value="bank">Bank</TabsTrigger>
          {can(user, "payroll.view") && <TabsTrigger value="payslips">Abrechnungen</TabsTrigger>}
        </TabsList>

        <TabsContent value="personal">
          <Card>
            <CardContent className="pt-6">
              {can(user, "employees.edit") ? (
                <ActionForm action={act("personal")} className="grid gap-6">
                  <input type="hidden" name="version" value={e.version} />
                  <PersonalFields d={p} />
                  <div><SubmitButton>Speichern</SubmitButton></div>
                </ActionForm>
              ) : (
                <dl>
                  <DataRow label="Geburtsdatum" value={formatDate(p.birthDate)} />
                  <DataRow label="Anschrift" value={[p.street, [p.zip, p.city].filter(Boolean).join(" ")].filter(Boolean).join(", ") || "–"} />
                  <DataRow label="Abteilung" value={p.department} />
                  <DataRow label="Kostenstelle" value={p.costCenter} />
                  <DataRow label="Tätigkeit" value={p.jobTitle} />
                  <DataRow label="Eintritt" value={formatDate(p.entryDate)} />
                  <DataRow label="Austritt" value={formatDate(p.exitDate)} />
                </dl>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="employment" className="grid gap-6">
          <Card>
            <CardHeader>
              <CardTitle>Aktueller Stand</CardTitle>
              <CardDescription>Ein neues „Gültig ab“-Datum legt einen neuen Stand an (z. B. Lohnerhöhung zum Monatsersten); das gleiche Datum korrigiert den Stand.</CardDescription>
            </CardHeader>
            <CardContent>
              {can(user, "employees.edit") || can(user, "employees.salary.edit") ? (
                <ActionForm action={act("employment")} className="grid gap-6">
                  <input type="hidden" name="version" value={e.version} />
                  <EmploymentFields d={e.employment ?? {}} canSalary={can(user, "employees.salary.edit")} />
                  <div><SubmitButton>Stand speichern</SubmitButton></div>
                </ActionForm>
              ) : e.employment ? (
                <dl>
                  <DataRow label="Beschäftigungsart" value={EMPLOYMENT_TYPES[type as keyof typeof EMPLOYMENT_TYPES]} />
                  <DataRow label="Wochenstunden" value={formatNumber(e.employment.weeklyHours)} />
                  <DataRow label="Urlaubstage" value={formatNumber(e.employment.vacationDaysPerYear, 1)} />
                  {e.canSalary && <DataRow label="Vergütung" value={e.employment.payType === "HOURLY" ? `${formatEuro(e.employment.hourlyWage)} / Std.` : `${formatEuro(e.employment.monthlySalary)} / Monat`} />}
                </dl>
              ) : null}
            </CardContent>
          </Card>
          <Card>
            <CardHeader><CardTitle>Historie</CardTitle></CardHeader>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Gültig ab</TableHead><TableHead>Art</TableHead><TableHead>Wochenstd.</TableHead><TableHead>Urlaub</TableHead>
                  {e.canSalary && <><TableHead>Vergütung</TableHead><TableHead className="text-right">Betrag</TableHead></>}
                  <TableHead />
                </TableRow>
              </TableHeader>
              <TableBody>
                {e.employmentHistory.map((h) => (
                  <TableRow key={h.id}>
                    <TableCell>{formatDate(h.validFrom)}</TableCell>
                    <TableCell>{EMPLOYMENT_TYPES[h.employmentType as keyof typeof EMPLOYMENT_TYPES] ?? h.employmentType}</TableCell>
                    <TableCell>{formatNumber(h.weeklyHours)}</TableCell>
                    <TableCell>{formatNumber(h.vacationDaysPerYear, 1)}</TableCell>
                    {e.canSalary && (
                      <>
                        <TableCell>{h.payType ? PAY_TYPES[h.payType as keyof typeof PAY_TYPES] : "–"}</TableCell>
                        <TableCell className="text-right tabular">{h.payType === "HOURLY" ? `${formatEuro(h.hourlyWage)}/Std.` : formatEuro(h.monthlySalary)}</TableCell>
                      </>
                    )}
                    <TableCell className="text-right">
                      {can(user, "employees.salary.edit") && e.employmentHistory.length > 1 && (
                        <ActionButton action={deleteEmploymentAction.bind(null, id, h.id)} variant="ghost" confirmMessage="Diesen Stand löschen?"><Trash2 /></ActionButton>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            <CardContent />
          </Card>
        </TabsContent>

        <TabsContent value="tax">
          <Card>
            <CardContent className="pt-6">
              {!e.tax && !can(user, "employees.tax.edit") ? (
                <Restricted what="Steuerdaten" />
              ) : can(user, "employees.tax.edit") ? (
                <ActionForm action={act("tax")} className="grid gap-6">
                  <input type="hidden" name="version" value={e.version} />
                  <TaxFields d={e.tax ?? {}} isMinijob={isMinijob} isShortTerm={type === "KURZFRISTIG"} companyState={company.federalState} />
                  <div><SubmitButton>Speichern</SubmitButton></div>
                </ActionForm>
              ) : (
                <dl>
                  <DataRow label="Steuer-ID" value={e.tax!.taxId} />
                  <DataRow label="Steuerklasse" value={ROMAN[e.tax!.taxClass]} />
                  <DataRow label="Kinderfreibeträge" value={formatNumber(e.tax!.childAllowances, 1)} />
                  <DataRow label="Konfession" value={DENOMINATIONS[e.tax!.denomination as keyof typeof DENOMINATIONS]} />
                  <DataRow label="Bundesland" value={FEDERAL_STATES[e.tax!.federalState as keyof typeof FEDERAL_STATES]} />
                  <DataRow label="Freibetrag mtl." value={formatEuro(e.tax!.monthlyAllowance)} />
                  {isMinijob && <DataRow label="Pauschsteuer 2 %" value={e.tax!.minijobFlatTax ? "ja" : "nein"} />}
                </dl>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="sv">
          <Card>
            <CardContent className="pt-6">
              {!e.sv && !can(user, "employees.sv.edit") ? (
                <Restricted what="Sozialversicherungsdaten" />
              ) : can(user, "employees.sv.edit") ? (
                <ActionForm action={act("sv")} className="grid gap-6">
                  <input type="hidden" name="version" value={e.version} />
                  <SvFields d={e.sv ?? {}} insurers={insurerOpts} employmentType={type} />
                  {e.sv && <p className="text-sm text-muted-foreground">Beitragsgruppenschlüssel: <span className="font-mono font-medium text-foreground">{contributionGroupKey(e.sv)}</span></p>}
                  <div><SubmitButton>Speichern</SubmitButton></div>
                </ActionForm>
              ) : (
                <dl>
                  <DataRow label="SV-Nummer" value={e.sv!.svNumber} />
                  <DataRow label="Krankenkasse" value={e.sv!.healthInsurerName} />
                  <DataRow label="KV-Zusatzbeitrag" value={`${formatNumber(e.sv!.kvAdditionalRate)} %`} />
                  <DataRow label="Personengruppe" value={PERSON_GROUPS[e.sv!.personGroup as keyof typeof PERSON_GROUPS]} />
                  <DataRow label="Beitragsgruppe" value={`${contributionGroupKey(e.sv!)} (KV ${KV_KEYS[e.sv!.kvKey as keyof typeof KV_KEYS]}, RV ${RV_KEYS[e.sv!.rvKey as keyof typeof RV_KEYS]}, AV ${AV_KEYS[e.sv!.avKey as keyof typeof AV_KEYS]}, PV ${PV_KEYS[e.sv!.pvKey as keyof typeof PV_KEYS]})`} />
                  <DataRow label="Kinder (PV)" value={`${e.sv!.numberOfChildren} (davon unter 25: ${e.sv!.childrenUnder25})`} />
                  <DataRow label="Midijob" value={e.sv!.midijob ? "ja" : "nein"} />
                  <DataRow label="Mehrfachbeschäftigung" value={e.sv!.multipleEmployment ? "ja" : "nein"} />
                </dl>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="bank">
          <Card>
            <CardContent className="pt-6">
              {!e.bank && !can(user, "employees.bank.edit") ? (
                <Restricted what="Bankdaten" />
              ) : can(user, "employees.bank.edit") ? (
                <ActionForm action={act("bank")} className="grid gap-6">
                  <input type="hidden" name="version" value={e.version} />
                  <BankFields d={e.bank ?? {}} />
                  <div><SubmitButton>Speichern</SubmitButton></div>
                </ActionForm>
              ) : (
                <dl>
                  <DataRow label="Kontoinhaber" value={e.bank!.accountHolder} />
                  <DataRow label="IBAN" value={e.bank!.iban ? formatIban(e.bank!.iban) : "–"} />
                  <DataRow label="BIC" value={e.bank!.bic} />
                  <DataRow label="Bank" value={e.bank!.bankName} />
                </dl>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {can(user, "payroll.view") && (
          <TabsContent value="payslips">
            <Card>
              <Table>
                <TableHeader>
                  <TableRow><TableHead>Monat</TableHead><TableHead>Version</TableHead><TableHead>Status</TableHead><TableHead className="text-right">Brutto</TableHead><TableHead className="text-right">Auszahlung</TableHead><TableHead /></TableRow>
                </TableHeader>
                <TableBody>
                  {payslips.length === 0 && <TableRow><TableCell colSpan={6} className="text-muted-foreground">Noch keine Abrechnungen.</TableCell></TableRow>}
                  {payslips.map((ps) => (
                    <TableRow key={ps.id}>
                      <TableCell>{monthLabel(ps.year, ps.month)}</TableCell>
                      <TableCell>{ps.version}</TableCell>
                      <TableCell><PayslipStatusBadge status={ps.status} /></TableCell>
                      <TableCell className="text-right tabular">{formatEuro(ps.grossTotal)}</TableCell>
                      <TableCell className="text-right tabular">{formatEuro(ps.payout)}</TableCell>
                      <TableCell className="text-right"><Button variant="ghost" size="sm" asChild><Link href={`/abrechnungen/${ps.id}`}>Öffnen</Link></Button></TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              <CardContent />
            </Card>
          </TabsContent>
        )}
      </Tabs>
    </>
  );
}
