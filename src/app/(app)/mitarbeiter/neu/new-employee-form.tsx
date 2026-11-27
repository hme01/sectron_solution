"use client";

import * as React from "react";
import { ActionForm, SubmitButton, type ClientActionResult } from "@/components/forms";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { BankFields, EmploymentFields, PersonalFields, SvFields, TaxFields } from "../employee-fields";
import type { EmploymentType } from "@/lib/payroll/sv-keys";

export function NewEmployeeForm({
  action, suggestedNumber, perms, insurers, companyState,
}: {
  action: (fd: FormData) => Promise<ClientActionResult<{ id: string }>>;
  suggestedNumber: string;
  perms: { salary: boolean; tax: boolean; sv: boolean; bank: boolean };
  insurers: { id: string; name: string; additionalRate: number }[];
  companyState: string;
}) {
  const [type, setType] = React.useState<EmploymentType>("VOLLZEIT");
  return (
    <ActionForm action={action} redirectTo={(d) => `/mitarbeiter/${d?.id}`} refresh={false} className="grid gap-6">
      <Card>
        <CardHeader><CardTitle>Persönliche Daten</CardTitle></CardHeader>
        <CardContent><PersonalFields d={{ personnelNumber: suggestedNumber }} /></CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Beschäftigung {perms.salary && "& Vergütung"}</CardTitle>
          <CardDescription>Gilt ab Eintrittsdatum. Felder werden abhängig von der Beschäftigungsart eingeblendet.</CardDescription>
        </CardHeader>
        <CardContent><EmploymentFields canSalary={perms.salary} showValidFrom={false} d={{ employmentType: type }} onTypeChange={setType} /></CardContent>
      </Card>
      {perms.tax && (
        <Card key={`tax-${type}`}>
          <CardHeader><CardTitle>Steuerdaten</CardTitle></CardHeader>
          <CardContent><TaxFields isMinijob={type === "MINIJOB"} isShortTerm={type === "KURZFRISTIG"} companyState={companyState} /></CardContent>
        </Card>
      )}
      {perms.sv && (
        <Card key={`sv-${type}`}>
          <CardHeader><CardTitle>Sozialversicherung</CardTitle></CardHeader>
          <CardContent><SvFields insurers={insurers} employmentType={type} /></CardContent>
        </Card>
      )}
      {perms.bank && (
        <Card>
          <CardHeader><CardTitle>Bankverbindung</CardTitle></CardHeader>
          <CardContent><BankFields /></CardContent>
        </Card>
      )}
      {!(perms.tax && perms.sv && perms.bank) && (
        <p className="text-sm text-muted-foreground">Steuer-, SV- und Bankdaten werden von der Lohnbuchhaltung ergänzt (für Ihre Rolle nicht freigegeben).</p>
      )}
      <div><SubmitButton>Mitarbeiter anlegen</SubmitButton></div>
    </ActionForm>
  );
}
