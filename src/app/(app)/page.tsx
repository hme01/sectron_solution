import Link from "next/link";
import { Calculator, ChevronDown, FileCheck2, FileClock, Upload, UserPlus, Users, Wallet, Banknote } from "lucide-react";
import { requirePagePermission, can } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";
import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import type { TaskKind } from "@/lib/records/overview";
import { MONTH_NAMES, formatDateTime, formatEuro, monthLabel } from "@/lib/utils";
import { COMPANY_PLACEHOLDER } from "@/server/records/mapping";
import { listTasks } from "@/server/services/overview";
import { currentPayrollMonth } from "@/server/services/periods";

export const metadata = { title: "Übersicht" };

const LEVEL = { FEHLER: ["Fehler", "destructive"], WARNUNG: ["Warnung", "warning"], HINWEIS: ["Hinweis", "secondary"] } as const;
/** Liste zu einer Aufgabenart („Alle anzeigen“) */
const TASK_LIST: Record<TaskKind, string> = {
  PROBLEM: "/mitarbeiter?angaben=luecken", PAYROLL: "/mitarbeiter?angaben=luecken", INSURER: "/mitarbeiter?angaben=luecken", BANK: "/mitarbeiter?angaben=luecken", DATA: "/mitarbeiter?angaben=luecken",
  RATES: "/krankenkassen", IMPORT_FAILED: "/datenimport", IMPORT_OPEN: "/datenimport", DOCUMENT: "/dokumente?ansicht=offen",
};
/** Jeder Eintrag führt dorthin, wo die Angabe einzutragen ist */
function taskTarget(kind: TaskKind, id: string): string {
  switch (kind) {
    case "RATES": return `/krankenkassen/${id}`;
    case "IMPORT_FAILED": case "IMPORT_OPEN": return `/datenimport/${id}`;
    case "DOCUMENT": return TASK_LIST.DOCUMENT;
    case "PROBLEM": return `/mitarbeiter/${id}`;
    default: return `/mitarbeiter/${id}?bearbeiten=fehlt`;
  }
}

function Stat({ label, value, icon: Icon, hint }: { label: string; value: React.ReactNode; icon: React.ComponentType<{ className?: string }>; hint?: string }) {
  return (
    <Card>
      <CardContent className="flex items-start justify-between gap-3 pt-5">
        <div>
          <p className="text-sm text-muted-foreground">{label}</p>
          <p className="mt-1 text-2xl font-semibold tabular">{value}</p>
          {hint && <p className="mt-1 text-xs text-muted-foreground">{hint}</p>}
        </div>
        <div className="rounded-lg bg-brand-orange/15 p-2 text-[#a96a10]">
          <Icon className="size-5" />
        </div>
      </CardContent>
    </Card>
  );
}

export default async function DashboardPage() {
  const user = await requirePagePermission("dashboard.view");
  const { year, month } = currentPayrollMonth();
  const monthStart = new Date(Date.UTC(year, month - 1, 1));
  const monthEnd = new Date(Date.UTC(year, month, 0));
  const today = new Date();

  const [active, employedInMonth, payslips, activities, tasks, company, insurers] = await Promise.all([
    prisma.employee.count({ where: { status: "ACTIVE", OR: [{ exitDate: null }, { exitDate: { gte: today } }] } }),
    prisma.employee.findMany({
      where: { status: { not: "ARCHIVED" }, entryDate: { lte: monthEnd }, OR: [{ exitDate: null }, { exitDate: { gte: monthStart } }] },
      select: { id: true },
    }),
    prisma.payslip.findMany({
      where: { year, month, status: { not: "CORRECTED" } },
      select: { employeeId: true, status: true, grossTotal: true, payout: true },
    }),
    can(user, "audit.view")
      ? prisma.auditLog.findMany({ orderBy: { createdAt: "desc" }, take: 8 })
      : prisma.auditLog.findMany({ where: { userId: user.id }, orderBy: { createdAt: "desc" }, take: 8 }),
    listTasks(user),
    prisma.company.count({ where: { name: { not: COMPANY_PLACEHOLDER } } }),
    prisma.healthInsurer.count(),
  ]);

  const finalized = payslips.filter((p) => p.status === "FINALIZED");
  const doneIds = new Set(finalized.map((p) => p.employeeId));
  const open = employedInMonth.filter((e) => !doneIds.has(e.id)).length;
  const gross = finalized.reduce((s, p) => s + Number(p.grossTotal ?? 0), 0);
  const payout = finalized.reduce((s, p) => s + Number(p.payout ?? 0), 0);
  const showMoney = can(user, "payroll.view");

  const steps = [
    { done: company > 0, label: "Firmendaten erfassen", href: "/firma", ok: can(user, "company.edit") },
    { done: insurers > 0, label: "Krankenkassen mit Zusatzbeitrag und Umlagesätzen anlegen", href: "/krankenkassen", ok: can(user, "settings.manage") },
    { done: active > 0, label: "Mitarbeiter anlegen oder aus einer Datei übernehmen", href: "/mitarbeiter", ok: can(user, "employees.create") },
  ].filter((x) => x.ok);

  return (
    <>
      <PageHeader
        title={`Guten Tag, ${user.displayName}`} description={`Abrechnungsmonat ${monthLabel(year, month)}`}
        actions={
          <>
            {can(user, "employees.create") && <Button variant="outline" asChild><Link href="/mitarbeiter/neu"><UserPlus /> Mitarbeiter anlegen</Link></Button>}
            {can(user, "data.import") && <Button variant="outline" asChild><Link href="/datenimport"><Upload /> Daten importieren</Link></Button>}
            {can(user, "payroll.create") && <Button asChild><Link href="/abrechnungen/monat"><Calculator /> {MONTH_NAMES[month - 1]} abrechnen</Link></Button>}
          </>
        }
      />

      {steps.some((x) => !x.done) && (
        <Card className="mb-6">
          <CardHeader><CardTitle>Einrichtung</CardTitle></CardHeader>
          <CardContent>
            <ul className="grid gap-2">
              {steps.map((x) => (
                <li key={x.href} className="flex flex-wrap items-center gap-3 text-sm">
                  <Badge variant={x.done ? "success" : "secondary"}>{x.done ? "erledigt" : "offen"}</Badge>
                  <span className="min-w-0 flex-1">{x.label}</span>
                  {!x.done && <Button size="sm" variant="outline" asChild><Link href={x.href}>Öffnen</Link></Button>}
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Aktive Mitarbeiter" value={active} icon={Users} />
        {showMoney && (
          <>
            <Stat label="Abgeschlossen" value={`${finalized.length} von ${finalized.length + open}`} icon={open ? FileClock : FileCheck2} hint={monthLabel(year, month)} />
            <Stat label="Bruttolohnsumme" value={formatEuro(gross)} icon={Wallet} hint="abgeschlossene Abrechnungen" />
            <Stat label="Auszahlungen" value={formatEuro(payout)} icon={Banknote} hint="abgeschlossene Abrechnungen" />
          </>
        )}
      </div>

      <div className="mt-6 grid items-start gap-6 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <CardHeader><CardTitle>Offene Daten und Aufgaben</CardTitle></CardHeader>
          <CardContent>
            {tasks.length === 0 ? <p className="text-sm text-muted-foreground">Alles erledigt. Es fehlen keine Angaben, und kein Import oder Dokument wartet auf Sie.</p> : (
              <ul className="divide-y">
                {tasks.map((t) => {
                  const shown = t.items.slice(0, 8), all = TASK_LIST[t.kind];
                  return (
                    <li key={t.kind}>
                      <details className="group">
                        <summary className="flex min-h-11 cursor-pointer list-none items-center gap-3 py-2 text-sm [&::-webkit-details-marker]:hidden">
                          <Badge variant={LEVEL[t.level][1]} className="w-20 shrink-0 justify-center">{LEVEL[t.level][0]}</Badge>
                          <span className="min-w-0 flex-1 font-medium">{t.title}</span>
                          <ChevronDown className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" />
                        </summary>
                        <ul className="mb-3 grid gap-0.5 sm:ml-23">
                          {shown.map((i) => (
                            <li key={i.id}>
                              <Link href={taskTarget(t.kind, i.id)} className="flex min-h-9 flex-wrap items-baseline gap-x-3 rounded-md px-2 py-1.5 text-sm hover:bg-muted pointer-coarse:min-h-11">
                                <span className="break-words font-medium text-primary">{i.label}</span><span className="break-words text-muted-foreground">{i.detail}</span>
                              </Link>
                            </li>
                          ))}
                          {t.items.length > shown.length && <li><Link href={all} className="inline-block px-2 py-1.5 text-sm font-medium text-primary hover:underline">Alle {t.items.length} anzeigen</Link></li>}
                        </ul>
                      </details>
                    </li>
                  );
                })}
              </ul>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle>{can(user, "audit.view") ? "Letzte Aktivitäten" : "Meine letzten Aktivitäten"}</CardTitle></CardHeader>
          <CardContent>
            {activities.length === 0 ? <p className="text-sm text-muted-foreground">Noch keine Aktivitäten.</p> : (
              <ul className="divide-y">
                {activities.map((a) => (
                  <li key={a.id.toString()} className="py-2 text-sm">
                    <p className="break-words">{a.summary}</p>
                    <p className="text-xs text-muted-foreground">{a.username ?? "System"}, {formatDateTime(a.createdAt)}</p>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>
    </>
  );
}
