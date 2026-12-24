import Link from "next/link";
import { FileDown, Upload, UserPlus } from "lucide-react";
import { requirePagePermission, can } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";
import { PageHeader, EmptyState } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { EMPLOYEE_SECTIONS } from "@/lib/records/fields";
import { hasValidity } from "@/lib/records/changes";
import { canEditArea, type Area } from "@/server/records/access";
import { listDocuments } from "@/server/services/documents";
import { listEmployees } from "@/server/services/overview";
import { canDelete } from "@/server/services/trash";
import { EmployeeList } from "./employee-list";

export const metadata = { title: "Mitarbeiter" };

export default async function EmployeesPage({ searchParams }: { searchParams: Promise<{ q?: string; status?: string; angaben?: string }> }) {
  const user = await requirePagePermission("employees.view");
  const sp = await searchParams, filing = can(user, "documents.view", "documents.edit");
  const [rows, docs, insurers] = await Promise.all([
    listEmployees(user),
    filing ? listDocuments(user) : null,
    prisma.healthInsurer.findMany({ where: { active: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
  ]);
  const active = rows.filter((r) => r.state === "aktiv").length;
  const create = can(user, "employees.create"), upload = can(user, "data.import");
  return (
    <>
      <PageHeader
        title="Mitarbeiter"
        description={`${active} ${active === 1 ? "aktiver Mitarbeiter" : "aktive Mitarbeiter"}`}
        actions={
          <>
            {upload && <Button variant="outline" asChild><Link href="/datenimport"><Upload /> Importieren</Link></Button>}
            {can(user, "data.export") && <Button variant="outline" asChild><Link href="/datenexport?daten=employees"><FileDown /> Exportieren</Link></Button>}
            {create && <Button asChild><Link href="/mitarbeiter/neu"><UserPlus /> Neuer Mitarbeiter</Link></Button>}
          </>
        }
      />
      {rows.length === 0 ? (
        <EmptyState
          title="Noch keine Mitarbeiter"
          description={upload ? "Legen Sie Mitarbeiter einzeln an oder übernehmen Sie sie aus einer CSV-, Excel- oder PDF-Datei." : "Legen Sie den ersten Mitarbeiter an. Nur der Name ist nötig."}
          action={<div className="flex flex-wrap justify-center gap-2">{create && <Button asChild><Link href="/mitarbeiter/neu">Neuer Mitarbeiter</Link></Button>}{upload && <Button variant="outline" asChild><Link href="/datenimport">Importieren</Link></Button>}</div>}
        />
      ) : (
        <EmployeeList
          rows={rows}
          initial={{ q: sp.q ?? "", state: sp.status ?? "aktiv", check: sp.angaben ?? "" }}
          perms={{ remove: canDelete(user, "employee"), archive: can(user, "employees.archive"), export: can(user, "data.export"), pay: can(user, "employees.salary.view"), sv: can(user, "employees.sv.view") }}
          fields={EMPLOYEE_SECTIONS.flatMap((s) => (canEditArea(user, s.key as Area) ? s.fields.filter((f) => f.bulk).map((f) => ({ path: f.path, validity: s.validity && hasValidity(f.column) })) : []))}
          insurers={insurers}
          documents={docs ? docs.documents.filter((d) => !d.employeeId && !d.insurerId).map((d) => ({ id: d.id, name: d.name, kind: d.kind, suggestion: d.suggestion?.employeeId ?? null })) : null}
        />
      )}
    </>
  );
}
