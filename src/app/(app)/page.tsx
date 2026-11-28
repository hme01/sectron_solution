import Link from "next/link";
import { Archive, Building2, Calculator, Settings, UserCog, UserPlus, Users, UserCheck, UserMinus, FileCheck2, FileClock, Wallet, Banknote } from "lucide-react";
import { requirePagePermission, can } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";
import { PageHeader } from "@/components/page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { formatDateTime, formatEuro, monthLabel } from "@/lib/utils";
import { currentPayrollMonth } from "@/server/services/periods";

export const metadata = { title: "Dashboard" };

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

  const [total, active, exited, employedInMonth, payslips, activities] = await Promise.all([
    prisma.employee.count({ where: { status: { not: "ARCHIVED" } } }),
    prisma.employee.count({ where: { status: "ACTIVE", OR: [{ exitDate: null }, { exitDate: { gte: today } }] } }),
    prisma.employee.count({ where: { OR: [{ status: "EXITED" }, { exitDate: { lt: today } }] } }),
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
  ]);

  const finalized = payslips.filter((p) => p.status === "FINALIZED");
  const doneIds = new Set(finalized.map((p) => p.employeeId));
  const open = employedInMonth.filter((e) => !doneIds.has(e.id)).length;
  const gross = finalized.reduce((s, p) => s + Number(p.grossTotal ?? 0), 0);
  const payout = finalized.reduce((s, p) => s + Number(p.payout ?? 0), 0);
  const showMoney = can(user, "payroll.view");

  const quick = [
    { href: "/mitarbeiter/neu", label: "Mitarbeiter hinzufügen", icon: UserPlus, ok: can(user, "employees.create") },
    { href: "/abrechnungen/neu", label: "Neue Lohnabrechnung", icon: Calculator, ok: can(user, "payroll.create") },
    { href: "/abrechnungen", label: "Abrechnungsarchiv", icon: Archive, ok: can(user, "payroll.view") },
    { href: "/firma", label: "Firmeninformationen", icon: Building2, ok: can(user, "company.view") },
    { href: "/admin/benutzer", label: "Benutzerverwaltung", icon: UserCog, ok: can(user, "users.manage") },
    { href: "/admin/einstellungen", label: "Einstellungen", icon: Settings, ok: can(user, "settings.manage") },
  ].filter((q) => q.ok);

  return (
    <>
      <PageHeader title={`Guten Tag, ${user.displayName}`} description={`Aktueller Abrechnungsmonat: ${monthLabel(year, month)}`} />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Mitarbeiter gesamt" value={total} icon={Users} hint="ohne archivierte" />
        <Stat label="Aktive Mitarbeiter" value={active} icon={UserCheck} />
        <Stat label="Ausgeschiedene" value={exited} icon={UserMinus} />
        <Stat label="Abrechnungsmonat" value={monthLabel(year, month)} icon={Calculator} />
        {showMoney && (
          <>
            <Stat label="Abgeschlossene Abrechnungen" value={finalized.length} icon={FileCheck2} hint={monthLabel(year, month)} />
            <Stat label="Offene Abrechnungen" value={open} icon={FileClock} hint={`${employedInMonth.length} beschäftigt im Monat`} />
            <Stat label="Bruttolohnsumme" value={formatEuro(gross)} icon={Wallet} hint="abgeschlossene Abrechnungen" />
            <Stat label="Nettoauszahlungen" value={formatEuro(payout)} icon={Banknote} hint="abgeschlossene Abrechnungen" />
          </>
        )}
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-1">
          <CardHeader>
            <CardTitle>Schnellzugriff</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-2">
            {quick.map((q) => (
              <Button key={q.href} variant="outline" className="justify-start" asChild>
                <Link href={q.href}>
                  <q.icon /> {q.label}
                </Link>
              </Button>
            ))}
          </CardContent>
        </Card>
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>{can(user, "audit.view") ? "Letzte Aktivitäten" : "Meine letzten Aktivitäten"}</CardTitle>
          </CardHeader>
          <CardContent>
            {activities.length === 0 ? (
              <p className="text-sm text-muted-foreground">Noch keine Aktivitäten.</p>
            ) : (
              <ul className="divide-y">
                {activities.map((a) => (
                  <li key={a.id.toString()} className="flex items-start justify-between gap-4 py-2.5 text-sm">
                    <div>
                      <p className="font-medium">{a.summary}</p>
                      <p className="text-xs text-muted-foreground">{a.username ?? "System"} · {a.entityType}</p>
                    </div>
                    <span className="shrink-0 text-xs text-muted-foreground">{formatDateTime(a.createdAt)}</span>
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
