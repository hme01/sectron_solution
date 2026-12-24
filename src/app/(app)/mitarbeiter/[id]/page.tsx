import Link from "next/link";
import { notFound } from "next/navigation";
import { AlertCircle, AlertTriangle, Archive, ArchiveRestore, ArrowLeft, Calculator, FileDown, FileJson, FileText } from "lucide-react";
import { requirePagePermission, can, type CurrentUser } from "@/lib/auth/guard";
import { PageHeader } from "@/components/page-header";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ActionButton } from "@/components/forms";
import { ConfirmButton } from "@/components/delete-dialog";
import { HistoryTable } from "@/components/history-table";
import { QuerySelect } from "@/components/query-select";
import { PayslipStatusBadge, StateBadge } from "@/components/status-badges";
import { fieldSource } from "@/lib/records/changes";
import { originName } from "@/lib/records/datasets";
import { BLOCK_OF_SECTION, EMPLOYEE_SECTIONS, fieldsForGaps, periodText, shownFields, valueText, type SectionDef } from "@/lib/records/fields";
import { DOCUMENT_KINDS, employeeName, employeeState, formatDate } from "@/lib/records/model";
import { blockPeriods, canonical } from "@/lib/records/periods";
import { MONTH_NAMES, cn, formatDateTime, formatEuro, formatNumber, monthLabel } from "@/lib/utils";
import { canEditArea, canViewArea, type Area } from "@/server/records/access";
import { listDocuments } from "@/server/services/documents";
import { getProfile, type EmployeeProfile } from "@/server/services/employees";
import { canDelete } from "@/server/services/trash";
import { employeeVacation } from "@/server/services/vacation";
import { UploadArea } from "../../datenimport/upload-area";
import { DocumentTable } from "../../dokumente/document-table";
import { deleteRecordsAction, employeeDeletionText } from "../../record-actions";
import { AbsenceButton, AbsenceTable, VacationYearButton } from "../../urlaub/absences";
import { archiveAction } from "../actions";
import { ProfileSections, type SectionView } from "./profile-sections";

export const metadata = { title: "Personalakte" };

const days = (n: number) => formatNumber(n, Number.isInteger(n) ? 0 : 1);
/** Alte Adressen (?tab=payslips) bleiben gültig */
const TAB_ALIAS: Record<string, string> = { payslips: "abrechnungen", personal: "akte", tax: "akte", sv: "akte", bank: "akte", employment: "akte" };

/** Ein Bereich der Akte, fertig zur Anzeige */
function sectionView(user: CurrentUser, p: EmployeeProfile, s: SectionDef, missing: Set<string>): SectionView {
  const area = s.key as Area, { store, employee: e, today } = p;
  if (!canViewArea(user, area)) return { key: s.key, title: s.title, validity: s.validity, editable: canEditArea(user, area), restricted: true, rows: [], periods: [] };
  const rows = shownFields(e, s, missing).map((f) => {
    const h = fieldSource(store, e.id, f.column), file = h ? originName(store, h) : "";
    return {
      label: f.label, text: valueText(store, e, f), missing: missing.has(f.path), wide: !!f.wide,
      source: h ? `${h.source === "IMPORT" ? `Import${file ? ` „${file}“` : ""}` : "manuell"}, ${formatDateTime(h.at)}${h.validFrom ? `, gültig ab ${formatDate(h.validFrom)}` : ""}` : "",
    };
  });
  if (s.key === "sv") rows.push({ label: "Beitragsgruppe (KV RV AV PV)", text: e.sv.kvKey + e.sv.rvKey + e.sv.avKey + e.sv.pvKey, missing: false, wide: false, source: "" });
  const block = BLOCK_OF_SECTION[s.key], all = block ? blockPeriods(e, block) : [];
  // Stände, die sich nur in einem anderen Bereich unterscheiden, zusammenfassen
  const list = all.filter((x, i) => i === 0 || periodText(store, s.key, x.value) !== periodText(store, s.key, all[i - 1]!.value));
  const current = [...list].reverse().find((x) => x.validFrom <= today) ?? list[0];
  return {
    key: s.key, title: s.title, validity: s.validity, editable: canEditArea(user, area), restricted: false, rows,
    periods: [...list].reverse().map((x) => ({
      validFrom: x.validFrom, text: periodText(store, s.key, x.value), state: x === current ? "heute" : x.validFrom > today ? "künftig" : "", removable: canEditArea(user, area) && !!x.validFrom && canonical(x) !== canonical(all[0]),
    })),
  };
}

export default async function EmployeeDetailPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ tab?: string; bearbeiten?: string; jahr?: string }> }) {
  const user = await requirePagePermission("employees.view");
  const { id } = await params, sp = await searchParams;
  const p = await getProfile(user, id);
  if (!p) notFound();
  const { store, employee: e, gaps, problems } = p, state = employeeState(e, p.today), docs = store.documents.filter((d) => d.employeeId === id);
  const tabs = [
    ["akte", "Personalakte", true], ["urlaub", "Urlaub und Fehlzeiten", can(user, "vacation.view")], ["abrechnungen", "Lohnabrechnungen", can(user, "payroll.view")],
    ["dokumente", `Dokumente${docs.length ? ` (${docs.length})` : ""}`, can(user, "documents.view")], ["verlauf", "Änderungen", true],
  ] as const;
  const asked = TAB_ALIAS[sp.tab ?? ""] ?? sp.tab ?? "akte", tab = tabs.find(([k, , ok]) => ok && k === asked)?.[0] ?? "akte";
  const missing = new Set(gaps.map((g) => g.field)), rates = gaps.find((g) => g.field === "insurer.rates");

  return (
    <>
      <Link href="/mitarbeiter" className="mb-2 inline-flex min-h-10 items-center gap-1 text-sm text-muted-foreground hover:text-foreground pointer-coarse:min-h-11"><ArrowLeft className="size-4" /> Alle Mitarbeiter</Link>
      <PageHeader
        title={employeeName(e)}
        description={<span className="flex flex-wrap items-center gap-2">Personalnummer {e.personnelNumber} <StateBadge state={state} /></span>}
        actions={
          <>
            {can(user, "payroll.create") && !e.archived && <Button asChild><Link href={`/abrechnungen/neu?mitarbeiter=${id}`}><Calculator /> Abrechnen</Link></Button>}
            {can(user, "data.export") && <Button variant="outline" asChild><Link href={`/datenexport?daten=employees,payHistory,payslips,vacation&mitarbeiter=${id}`}><FileDown /> Exportieren</Link></Button>}
            {can(user, "employees.archive") && <ActionButton size="default" action={archiveAction.bind(null, [id], !e.archived)}>{e.archived ? <><ArchiveRestore /> Reaktivieren</> : <><Archive /> Archivieren</>}</ActionButton>}
            {canDelete(user, "employee") && <ConfirmButton label="Mitarbeiter löschen" title={`${employeeName(e)} löschen?`} text="Einen Moment …" loadText={employeeDeletionText.bind(null, [id])} action={deleteRecordsAction.bind(null, "employee", [id])} redirectTo="/mitarbeiter" />}
          </>
        }
      />
      {problems.length > 0 && <Alert variant="destructive" className="mb-4"><AlertCircle /><AlertDescription className="text-foreground">{problems.map((x) => <p key={x.field + x.message}>{x.message}</p>)}</AlertDescription></Alert>}
      {gaps.length > 0 && (
        <Alert variant={gaps.some((g) => g.level === "ABRECHNUNG") ? "warning" : "default"} className="mb-4">
          <AlertTriangle />
          <AlertDescription className="text-foreground">
            Es fehlt noch: {gaps.map((g) => g.label).join(", ")}.
            {rates && can(user, "settings.manage") && <> <Link href={`/krankenkassen/${e.sv.insurerId}`} className="font-medium underline underline-offset-4">Beitragssätze ergänzen</Link></>}
          </AlertDescription>
        </Alert>
      )}

      <nav aria-label="Bereiche der Personalakte" className="mb-4 flex w-full max-w-full gap-0.5 overflow-x-auto rounded-lg bg-muted p-1 sm:w-fit">
        {tabs.filter(([, , ok]) => ok).map(([k, text]) => (
          <Link key={k} href={`/mitarbeiter/${id}${k === "akte" ? "" : `?tab=${k}`}`} scroll={false} aria-current={k === tab ? "page" : undefined}
            className={cn("inline-flex h-8 shrink-0 items-center rounded-md px-3 text-sm font-medium whitespace-nowrap pointer-coarse:h-10", k === tab ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground")}>{text}</Link>
        ))}
      </nav>

      {tab === "akte" && (
        <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_20rem]">
          <ProfileSections
            key={id} sections={EMPLOYEE_SECTIONS.map((s) => sectionView(user, p, s, missing))} missing={fieldsForGaps(gaps).map((f) => f.path)} problems={Object.fromEntries(problems.map((x) => [x.field, x.message]))}
            employee={e} version={p.version} insurers={store.insurers.filter((i) => !i.inactive || i.id === e.sv.insurerId).map((i) => ({ id: i.id, name: i.name })).sort((a, b) => a.name.localeCompare(b.name, "de"))}
            today={p.today} defaultValidFrom={p.defaultValidFrom} note={e.note ?? ""} noteEditable={can(user, "employees.edit")} initialEdit={sp.bearbeiten ?? ""}
          />
          <SideInfo user={user} p={p} />
        </div>
      )}
      {tab === "urlaub" && <VacationTab user={user} p={p} year={Number(sp.jahr)} />}
      {tab === "abrechnungen" && <PayslipTab user={user} p={p} />}
      {tab === "dokumente" && <DocumentTab user={user} id={id} />}
      {tab === "verlauf" && <HistoryTable rows={[...store.history].reverse().map((h) => ({ ...h, origin: originName(store, h) }))} links={{ imports: can(user, "data.import"), documents: can(user, "documents.view") }} />}
    </>
  );
}

/** Das Wichtigste auf einen Blick: Urlaub, letzte Abrechnung, Dokumente, letzte Änderungen */
function SideInfo({ user, p }: { user: CurrentUser; p: EmployeeProfile }) {
  const { store, employee: e } = p, id = e.id, year = Number(p.today.slice(0, 4));
  const last = p.payslips.find((x) => x.status === "FINALIZED"), docs = store.documents.filter((d) => d.employeeId === id).sort((a, b) => b.uploadedAt.localeCompare(a.uploadedAt));
  const vacation = can(user, "vacation.view") ? employeeVacation(store, e, year) : null, history = [...store.history].reverse().slice(0, 5);
  return (
    <aside className="grid gap-4 md:grid-cols-2 xl:grid-cols-1">
      {vacation && (
        <Card>
          <CardHeader><CardTitle>Urlaub {year}</CardTitle></CardHeader>
          <CardContent className="text-sm">
            {vacation.unknown ? <p className="text-muted-foreground">Die Urlaubstage pro Jahr fehlen noch.</p> : (
              <>
                <p className="text-2xl font-semibold tabular">{days(vacation.account.remaining)} <span className="text-sm font-normal text-muted-foreground">von {days(vacation.account.entitlement + vacation.account.carryOver)} Tagen übrig</span></p>
                <p className="mt-1 text-muted-foreground">{days(vacation.account.taken - vacation.account.planned)} genommen, {days(vacation.account.planned)} geplant</p>
              </>
            )}
            <Link href={`/mitarbeiter/${id}?tab=urlaub`} className="mt-2 inline-block text-primary underline underline-offset-4 pointer-coarse:py-3">Urlaubskonto</Link>
          </CardContent>
        </Card>
      )}
      {can(user, "payroll.view") && (
        <Card>
          <CardHeader><CardTitle>Letzte Abrechnung</CardTitle></CardHeader>
          <CardContent className="text-sm">
            {last ? <><Link href={`/abrechnungen/${last.id}`} className="font-medium text-primary hover:underline">{monthLabel(last.year, last.month)}</Link><p className="mt-1 text-muted-foreground">Brutto {formatEuro(last.grossTotal)} · Auszahlung {formatEuro(last.payout)}</p></> : <p className="text-muted-foreground">Noch keine abgeschlossene Abrechnung.</p>}
          </CardContent>
        </Card>
      )}
      {can(user, "documents.view") && (
        <Card>
          <CardHeader><CardTitle>Dokumente</CardTitle></CardHeader>
          <CardContent className="text-sm">
            {docs.length ? <ul className="grid gap-1.5">{docs.slice(0, 5).map((d) => <li key={d.id} className="min-w-0"><a href={`/api/dokumente/${d.id}`} target="_blank" rel="noopener" className="break-words text-primary hover:underline">{d.name}</a><span className="block text-xs text-muted-foreground">{DOCUMENT_KINDS[d.kind]}</span></li>)}</ul> : <p className="text-muted-foreground">Noch keine Dokumente.</p>}
            <Link href={`/mitarbeiter/${id}?tab=dokumente`} className="mt-2 inline-block text-primary underline underline-offset-4 pointer-coarse:py-3">{docs.length > 5 ? `Alle ${docs.length} Dokumente` : "Dokument hinzufügen"}</Link>
          </CardContent>
        </Card>
      )}
      <Card>
        <CardHeader><CardTitle>Letzte Änderungen</CardTitle></CardHeader>
        <CardContent className="text-sm">
          {history.length ? <ul className="grid gap-1.5">{history.map((h) => <li key={h.id} className="min-w-0 break-words">{h.header}{h.field !== "*" && h.to ? <>: <span className="font-medium">{h.to}</span></> : null}<span className="block text-xs text-muted-foreground">{formatDateTime(h.at)}, {h.source === "IMPORT" ? "Import" : h.user}</span></li>)}</ul> : <p className="text-muted-foreground">Noch keine Änderungen.</p>}
          {history.length > 0 && <Link href={`/mitarbeiter/${id}?tab=verlauf`} className="mt-2 inline-block text-primary underline underline-offset-4 pointer-coarse:py-3">Alle Änderungen</Link>}
        </CardContent>
      </Card>
    </aside>
  );
}

function VacationTab({ user, p, year: asked }: { user: CurrentUser; p: EmployeeProfile; year: number }) {
  const now = Number(p.today.slice(0, 4)), year = asked >= 1990 && asked <= 2100 ? asked : now, { account: v, unknown, absences, entitlementOverride } = employeeVacation(p.store, p.employee, year);
  const id = p.employee.id, people = [{ id, name: employeeName(p.employee) }], editable = can(user, "vacation.edit");
  const years = [...new Set([year, now - 1, now, now + 1])].sort((a, b) => b - a);
  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <QuerySelect name="jahr" label="Jahr" value={String(year)} options={years.map((y) => [String(y), String(y)])} className="w-32" />
        {editable && <div className="flex flex-wrap gap-2 sm:ml-auto"><VacationYearButton key={year} employeeId={id} year={year} entitlement={entitlementOverride} carryOver={v.carryOver} /><AbsenceButton people={people} employeeId={id} /></div>}
      </div>
      {unknown && <Alert variant="warning"><AlertTriangle /><AlertDescription className="text-foreground">Die Urlaubstage pro Jahr fehlen noch (Personalakte, Beschäftigung und Vertrag). Bis dahin ist der Resturlaub nicht aussagekräftig.</AlertDescription></Alert>}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        {([["Anspruch", v.entitlement], [`Übertrag aus ${year - 1}`, v.carryOver], ["Genommen", v.taken - v.planned], ["Geplant", v.planned], ["Rest", v.remaining]] as const).map(([label, n]) => (
          <Card key={label} className="px-4 py-3"><p className="text-xs text-muted-foreground">{label}</p><p className={cn("text-xl font-semibold tabular", label === "Rest" && n < 0 && "text-destructive")}>{label === "Rest" && unknown ? "–" : days(n)}</p></Card>
        ))}
      </div>
      <Card>
        <Table>
          <TableHeader><TableRow>{v.months.map((m) => <TableHead key={m.month} className="text-right">{MONTH_NAMES[m.month - 1]!.slice(0, 3)}</TableHead>)}</TableRow></TableHeader>
          <TableBody><TableRow>{v.months.map((m) => <TableCell key={m.month} className={cn("text-right tabular", !m.settled && "text-muted-foreground")}>{m.days ? days(m.days) : "–"}</TableCell>)}</TableRow></TableBody>
        </Table>
        <p className="px-4 py-2 text-xs text-muted-foreground">Urlaubstage je Monat: Abgerechnete Monate zählen nach der Abrechnung, die übrigen nach den Einträgen.</p>
      </Card>
      <AbsenceTable absences={absences} people={people} editable={editable} showName={false} />
    </div>
  );
}

function PayslipTab({ user, p }: { user: CurrentUser; p: EmployeeProfile }) {
  const id = p.employee.id, years = [...new Set(p.payslips.filter((x) => x.status === "FINALIZED").map((x) => x.year))], pdf = can(user, "payroll.pdf");
  const account = can(user, "employees.tax.view", "employees.sv.view");
  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap gap-2">
        {can(user, "payroll.create") && !p.employee.archived && <Button asChild><Link href={`/abrechnungen/neu?mitarbeiter=${id}`}><Calculator /> Abrechnen</Link></Button>}
        {account && years.map((y) => <Button key={y} variant="outline" asChild><a href={`/api/employees/${id}/lohnkonto?jahr=${y}`} target="_blank" rel="noopener"><FileText /> Lohnkonto {y}</a></Button>)}
        {years.length > 0 && can(user, "data.export", "payroll.pdf") && <Button variant="outline" asChild><a href={`/api/export/lohnabrechnungen?mitarbeiter=${id}`}><FileDown /> Alle als PDF</a></Button>}
        {user.roleKey === "ADMIN" && can(user, "data.export") && <Button variant="ghost" asChild title="Datenauskunft nach Art. 15 DSGVO"><a href={`/api/employees/${id}/export`}><FileJson /> Datenauskunft</a></Button>}
      </div>
      <Card className="overflow-hidden">
        <Table className="stack-table">
          <TableHeader><TableRow><TableHead>Monat</TableHead><TableHead>Status</TableHead><TableHead className="text-right">Brutto</TableHead><TableHead className="text-right">Auszahlung</TableHead><TableHead><span className="sr-only">PDF</span></TableHead></TableRow></TableHeader>
          <TableBody>
            {p.payslips.length === 0 && <TableRow><TableCell colSpan={5} className="text-muted-foreground">Noch keine Abrechnungen.</TableCell></TableRow>}
            {p.payslips.map((x) => (
              <TableRow key={x.id}>
                <TableCell className="stack-main"><Link href={`/abrechnungen/${x.id}`} className="font-medium text-primary hover:underline">{monthLabel(x.year, x.month)}</Link>{x.version > 1 && <Badge variant="outline" className="ml-2">Version {x.version}</Badge>}</TableCell>
                <TableCell><PayslipStatusBadge status={x.status} /></TableCell>
                <TableCell data-label="Brutto" className="text-right tabular">{formatEuro(x.grossTotal)}</TableCell>
                <TableCell data-label="Auszahlung" className="text-right tabular">{formatEuro(x.payout)}</TableCell>
                <TableCell className="text-right">{pdf && x.pdfDocumentId && <Button variant="ghost" size="sm" asChild><a href={`/api/payslips/${x.id}/pdf`}><FileText /> PDF</a></Button>}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Card>
    </div>
  );
}

async function DocumentTab({ user, id }: { user: CurrentUser; id: string }) {
  const { documents, people, insurers } = await listDocuments(user), editable = can(user, "documents.edit");
  const mine = documents.filter((d) => d.employeeId === id).sort((a, b) => b.uploadedAt.localeCompare(a.uploadedAt));
  return (
    <div className="grid gap-4">
      {editable && <UploadArea employeeId={id} compact title="Dokument hinzufügen" text="Fragebogen, Vertrag, Bescheinigung – als PDF, Scan oder Foto. Erkannte Angaben prüfen Sie vor dem Übernehmen." />}
      {mine.length ? <DocumentTable documents={mine} people={people} insurers={insurers} person={false} editable={editable} imports={can(user, "data.import")} /> : <Card className="p-6 text-sm text-muted-foreground">Noch keine Dokumente.</Card>}
    </div>
  );
}
