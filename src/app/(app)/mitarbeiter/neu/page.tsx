import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { requirePagePermission } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";
import { PageHeader } from "@/components/page-header";
import { nextPersonnelNumber } from "@/lib/records/changes";
import { EMPLOYEE_SECTIONS } from "@/lib/records/fields";
import { canEditArea, type Area } from "@/server/records/access";
import { readStore } from "@/server/records/store";
import { getCompany } from "@/server/services/company";
import { NewEmployeeForm } from "./new-employee-form";

export const metadata = { title: "Neuer Mitarbeiter" };

export default async function NewEmployeePage() {
  const user = await requirePagePermission("employees.create");
  const [store, insurers, company] = await Promise.all([
    readStore(),
    prisma.healthInsurer.findMany({ where: { active: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    getCompany(),
  ]);
  return (
    <>
      <Link href="/mitarbeiter" className="mb-2 inline-flex min-h-10 items-center gap-1 text-sm text-muted-foreground hover:text-foreground pointer-coarse:min-h-11"><ArrowLeft className="size-4" /> Alle Mitarbeiter</Link>
      <PageHeader title="Neuer Mitarbeiter" description="Nur der Name ist nötig. Alles Weitere lässt sich jetzt oder später ergänzen." />
      <NewEmployeeForm personnelNumber={nextPersonnelNumber(store)} federalState={company.federalState} insurers={insurers} areas={EMPLOYEE_SECTIONS.map((s) => s.key).filter((k) => canEditArea(user, k as Area) || k === "person" || k === "beschaeftigung")} />
    </>
  );
}
