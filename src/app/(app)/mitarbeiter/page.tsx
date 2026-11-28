import Link from "next/link";
import { Plus, Search } from "lucide-react";
import { requirePagePermission, can } from "@/lib/auth/guard";
import { PageHeader, EmptyState } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { EmployeeStatusBadge } from "@/components/status-badges";
import { listEmployees } from "@/server/services/employees";
import { EMPLOYMENT_TYPES } from "@/lib/payroll/sv-keys";
import { formatDate } from "@/lib/utils";

export const metadata = { title: "Mitarbeiter" };

export default async function EmployeesPage({ searchParams }: { searchParams: Promise<{ q?: string; status?: string }> }) {
  const user = await requirePagePermission("employees.view");
  const sp = await searchParams;
  const rows = await listEmployees(user, { q: sp.q, status: sp.status });
  return (
    <>
      <PageHeader
        title="Mitarbeiter"
        description="Digitale Personalakten"
        actions={can(user, "employees.create") && (
          <Button asChild><Link href="/mitarbeiter/neu"><Plus /> Mitarbeiter hinzufügen</Link></Button>
        )}
      />
      <form className="mb-4 flex flex-col gap-2 sm:flex-row sm:flex-wrap">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input name="q" defaultValue={sp.q ?? ""} placeholder="Suche nach Name, Personalnummer, Abteilung …" className="pl-9" />
        </div>
        <div className="sm:w-56">
          <NativeSelect name="status" defaultValue={sp.status ?? ""}>
            <option value="">Aktive & Ausgeschiedene</option>
            <option value="ACTIVE">Nur aktive</option>
            <option value="EXITED">Nur ausgeschiedene</option>
            <option value="ARCHIVED">Archiv</option>
          </NativeSelect>
        </div>
        <Button type="submit" variant="secondary">Filtern</Button>
      </form>
      {rows.length === 0 ? (
        <EmptyState title="Keine Mitarbeiter gefunden" description="Passen Sie die Suche an oder legen Sie einen neuen Mitarbeiter an." />
      ) : (
        <>
        <div className="grid gap-2 md:hidden">
          {rows.map((r) => (
            <Link key={r.id} href={`/mitarbeiter/${r.id}`} className="flex min-h-16 items-center justify-between gap-3 rounded-xl border bg-card px-4 py-3 shadow-xs active:bg-accent">
              <div className="min-w-0">
                <div className="truncate font-medium">{r.lastName}, {r.firstName}</div>
                <div className="truncate text-xs text-muted-foreground">
                  {r.personnelNumber}{r.department ? ` · ${r.department}` : ""}{r.employmentType ? ` · ${EMPLOYMENT_TYPES[r.employmentType as keyof typeof EMPLOYMENT_TYPES] ?? r.employmentType}` : ""}
                </div>
              </div>
              <EmployeeStatusBadge status={r.status} />
            </Link>
          ))}
        </div>
        <Card className="hidden md:block">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Pers.-Nr.</TableHead>
                <TableHead>Name</TableHead>
                <TableHead>Abteilung</TableHead>
                <TableHead>Tätigkeit</TableHead>
                <TableHead>Beschäftigungsart</TableHead>
                <TableHead>Eintritt</TableHead>
                <TableHead>Austritt</TableHead>
                <TableHead>Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((r) => (
                <TableRow key={r.id}>
                  <TableCell className="tabular">{r.personnelNumber}</TableCell>
                  <TableCell>
                    <Link href={`/mitarbeiter/${r.id}`} className="font-medium text-primary hover:underline">{r.lastName}, {r.firstName}</Link>
                  </TableCell>
                  <TableCell>{r.department ?? "–"}</TableCell>
                  <TableCell>{r.jobTitle ?? "–"}</TableCell>
                  <TableCell>{r.employmentType ? EMPLOYMENT_TYPES[r.employmentType as keyof typeof EMPLOYMENT_TYPES] ?? r.employmentType : "–"}</TableCell>
                  <TableCell>{formatDate(r.entryDate)}</TableCell>
                  <TableCell>{formatDate(r.exitDate)}</TableCell>
                  <TableCell><EmployeeStatusBadge status={r.status} /></TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
        </>
      )}
      <p className="mt-3 text-xs text-muted-foreground">{rows.length} Einträge</p>
    </>
  );
}
