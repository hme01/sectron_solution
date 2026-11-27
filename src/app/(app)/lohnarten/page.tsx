import { requirePagePermission } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";
import { PageHeader } from "@/components/page-header";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { SV_TREATMENTS, TAX_TREATMENTS, WAGE_CATEGORIES } from "@/lib/payroll/wage-types";
import { WageTypeForm } from "./wage-type-form";
import { saveWageTypeAction } from "./actions";

export const metadata = { title: "Lohnarten" };

export default async function WageTypesPage() {
  await requirePagePermission("wagetypes.manage");
  const rows = await prisma.wageType.findMany({ orderBy: [{ sortOrder: "asc" }, { code: "asc" }] });
  return (
    <>
      <PageHeader title="Lohnarten" description="Katalog der Bezüge und Abzüge mit steuer- und sozialversicherungsrechtlicher Behandlung. Eigene Lohnarten können beliebig ergänzt werden." />
      <Card className="mb-6">
        <CardHeader><CardTitle>Neue Lohnart</CardTitle><CardDescription>Die Behandlung bestimmt die Berechnung – bitte sorgfältig wählen.</CardDescription></CardHeader>
        <CardContent><WageTypeForm action={saveWageTypeAction.bind(null, null)} /></CardContent>
      </Card>
      <div className="grid gap-3">
        {rows.map((w) => (
          <details key={w.id} className="rounded-xl border bg-card">
            <summary className="flex cursor-pointer flex-wrap items-center gap-3 px-5 py-3 text-sm">
              <span className="w-12 font-mono font-semibold">{w.code}</span>
              <span className="flex-1 font-medium">{w.name}</span>
              <Badge variant="secondary">{WAGE_CATEGORIES[w.category as keyof typeof WAGE_CATEGORIES] ?? w.category}</Badge>
              <span className="hidden text-xs text-muted-foreground md:inline">St: {TAX_TREATMENTS[w.taxTreatment as keyof typeof TAX_TREATMENTS]?.split(" – ")[0]} · SV: {SV_TREATMENTS[w.svTreatment as keyof typeof SV_TREATMENTS]?.split(" – ")[0]}</span>
              {w.isSystem && <Badge variant="outline">System</Badge>}
              {!w.active && <Badge variant="destructive">inaktiv</Badge>}
            </summary>
            <div className="border-t px-5 py-4">
              <WageTypeForm
                action={saveWageTypeAction.bind(null, w.id)}
                d={{ ...w, flatTaxRate: w.flatTaxRate ? Number(w.flatTaxRate) : null, defaultPercent: w.defaultPercent ? Number(w.defaultPercent) : null }}
              />
            </div>
          </details>
        ))}
      </div>
    </>
  );
}
