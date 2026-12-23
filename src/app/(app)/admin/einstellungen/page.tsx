import { requirePagePermission } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";
import { PageHeader } from "@/components/page-header";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { ActionForm, Field, SubmitButton, TextareaField } from "@/components/forms";
import { getSecuritySettings } from "@/server/settings";
import { supportedTaxYears, papMeta } from "@/lib/payroll/pap";
import { formatDate } from "@/lib/utils";
import { AlertTriangle } from "lucide-react";
import { createParameterVersionAction, saveSecurityAction } from "./actions";
import { InsurersCard } from "./insurers";
import { RetentionCard } from "./retention";

export const metadata = { title: "Einstellungen" };

export default async function SettingsPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const user = await requirePagePermission("settings.manage");
  const sp = await searchParams;
  const [security, paramSets, roles] = await Promise.all([
    getSecuritySettings(),
    prisma.legalParameterSet.findMany({ orderBy: [{ year: "desc" }, { version: "desc" }] }),
    prisma.role.findMany({ orderBy: { createdAt: "asc" } }),
  ]);
  const activeByYear = new Map<number, (typeof paramSets)[number]>();
  for (const p of paramSets) if (p.status === "ACTIVE" && !activeByYear.has(p.year)) activeByYear.set(p.year, p);

  return (
    <>
      <PageHeader title="Einstellungen" description="Krankenkassen, gesetzliche Jahresparameter, Sicherheit und Aufbewahrung." />
      <Tabs defaultValue={sp.tab ?? "insurers"}>
        <TabsList>
          <TabsTrigger value="insurers">Krankenkassen</TabsTrigger>
          <TabsTrigger value="params">Jahresparameter</TabsTrigger>
          <TabsTrigger value="security">Sicherheit</TabsTrigger>
          <TabsTrigger value="retention">Datenlöschung & Aufbewahrung</TabsTrigger>
        </TabsList>

        <TabsContent value="insurers" className="grid gap-6">
          <InsurersCard user={user} />
        </TabsContent>

        <TabsContent value="params" className="grid gap-6">
          <Alert variant="warning">
            <AlertTriangle />
            <div>
              <AlertTitle>Versionierte Jahresparameter</AlertTitle>
              <AlertDescription>
                Jede Abrechnung speichert den verwendeten Parametersatz. Änderungen erzeugen eine neue Version; bestehende Abrechnungen bleiben unverändert.
                Die Lohnsteuer selbst wird nach dem amtlichen Programmablaufplan des BMF berechnet (hinterlegte Jahre: {supportedTaxYears().join(", ")}).
              </AlertDescription>
            </div>
          </Alert>
          {[...activeByYear.values()].map((p) => {
            const meta = papMeta(p.year);
            const data = p.data as { reviewNotes?: string[] };
            return (
              <Card key={p.id}>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2">{p.name} <Badge>Version {p.version}</Badge></CardTitle>
                  <CardDescription>
                    Gültig ab {formatDate(p.validFrom)} · Lohnsteuer: {meta ? `${meta.name} (Stand ${meta.stand})` : "kein PAP hinterlegt – Lohnsteuerberechnung nicht möglich"}
                  </CardDescription>
                </CardHeader>
                <CardContent className="grid gap-4">
                  {data.reviewNotes && data.reviewNotes.length > 0 && (
                    <ul className="list-disc pl-5 text-sm text-muted-foreground">
                      {data.reviewNotes.map((n) => <li key={n}>{n}</li>)}
                    </ul>
                  )}
                  <details>
                    <summary className="cursor-pointer text-sm font-medium text-primary">Parameter anzeigen / neue Version anlegen</summary>
                    <ActionForm action={createParameterVersionAction.bind(null, p.year)} className="mt-3 grid gap-3">
                      <TextareaField name="json" defaultValue={JSON.stringify(p.data, null, 2)} className="font-mono" rows={24} />
                      <Field name="note" label="Änderungsgrund / Quelle" required />
                      <div><SubmitButton>Als neue Version speichern</SubmitButton></div>
                    </ActionForm>
                  </details>
                  <p className="whitespace-pre-line text-xs text-muted-foreground">{p.source}</p>
                </CardContent>
              </Card>
            );
          })}
          <Card>
            <CardHeader><CardTitle>Versionshistorie</CardTitle></CardHeader>
            <Table>
              <TableHeader><TableRow><TableHead>Jahr</TableHead><TableHead>Version</TableHead><TableHead>Status</TableHead><TableHead>Angelegt</TableHead></TableRow></TableHeader>
              <TableBody>
                {paramSets.map((p) => (
                  <TableRow key={p.id}><TableCell>{p.year}</TableCell><TableCell>{p.version}</TableCell><TableCell>{p.status}</TableCell><TableCell>{formatDate(p.createdAt)}</TableCell></TableRow>
                ))}
              </TableBody>
            </Table>
            <CardContent />
          </Card>
        </TabsContent>

        <TabsContent value="security">
          <Card className="max-w-2xl">
            <CardHeader><CardTitle>Sitzungen & Anmeldung</CardTitle></CardHeader>
            <CardContent>
              <ActionForm action={saveSecurityAction} className="grid gap-4 sm:grid-cols-2">
                <Field name="sessionTimeoutMinutes" label="Abmeldung nach Inaktivität (Minuten)" type="number" defaultValue={security.sessionTimeoutMinutes} min={5} max={480} />
                <Field name="sessionMaxHours" label="Maximale Sitzungsdauer (Stunden)" type="number" defaultValue={security.sessionMaxHours} min={1} max={24} />
                <Field name="maxFailedLogins" label="Fehlversuche bis zur Sperre" type="number" defaultValue={security.maxFailedLogins} min={3} max={20} />
                <Field name="lockoutMinutes" label="Sperrdauer (Minuten)" type="number" defaultValue={security.lockoutMinutes} min={1} max={1440} />
                <fieldset className="grid gap-2 sm:col-span-2">
                  <legend className="mb-1 text-sm font-medium">Zwei-Faktor-Anmeldung verpflichtend für</legend>
                  {roles.map((r) => (
                    <label key={r.id} className="flex items-center gap-2 text-sm">
                      <input type="checkbox" name="mfaRole" value={r.key} defaultChecked={security.mfaRequiredRoles.includes(r.key)} className="size-4" /> {r.name}
                    </label>
                  ))}
                  <p className="text-xs text-muted-foreground">Betroffene Benutzer müssen die Einrichtung bei der nächsten Anmeldung abschließen. Empfohlen für Administrator und Lohnbuchhaltung.</p>
                </fieldset>
                <div className="sm:col-span-2"><SubmitButton>Speichern</SubmitButton></div>
              </ActionForm>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="retention">
          <RetentionCard user={user} />
        </TabsContent>
      </Tabs>
    </>
  );
}

