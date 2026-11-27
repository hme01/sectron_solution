import { requirePagePermission, can } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";
import { PageHeader } from "@/components/page-header";
import { suggestPersonnelNumber } from "@/server/services/employees";
import { getCompany } from "@/server/services/company";
import { NewEmployeeForm } from "./new-employee-form";
import { createEmployeeAction } from "../actions";

export const metadata = { title: "Mitarbeiter hinzufügen" };

export default async function NewEmployeePage() {
  const user = await requirePagePermission("employees.create");
  const [nr, insurers, company] = await Promise.all([
    suggestPersonnelNumber(),
    prisma.healthInsurer.findMany({ where: { active: true }, orderBy: { name: "asc" } }),
    getCompany(),
  ]);
  return (
    <>
      <PageHeader title="Mitarbeiter hinzufügen" description="Stammdaten werden einmalig erfasst und in jeder Abrechnung automatisch verwendet." />
      <NewEmployeeForm
        action={createEmployeeAction}
        suggestedNumber={nr}
        companyState={company.federalState}
        insurers={insurers.map((i) => ({ id: i.id, name: i.name, additionalRate: Number(i.additionalRate) }))}
        perms={{ salary: can(user, "employees.salary.edit"), tax: can(user, "employees.tax.edit"), sv: can(user, "employees.sv.edit"), bank: can(user, "employees.bank.edit") }}
      />
    </>
  );
}
