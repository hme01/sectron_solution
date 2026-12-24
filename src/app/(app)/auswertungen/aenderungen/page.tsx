import Link from "next/link";
import { ArrowLeft, FileDown, Search } from "lucide-react";
import { requirePagePermission, can } from "@/lib/auth/guard";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { HistoryTable } from "@/components/history-table";
import { listHistory } from "@/server/services/overview";

export const metadata = { title: "Änderungsverlauf" };
const LIMIT = 300;

export default async function HistoryPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const user = await requirePagePermission("employees.view"), q = ((await searchParams).q ?? "").trim().slice(0, 100);
  const rows = await listHistory(user, {}, q), shown = rows.slice(0, LIMIT);
  return (
    <>
      <Link href="/auswertungen" className="mb-2 inline-flex min-h-10 items-center gap-1 text-sm text-muted-foreground hover:text-foreground pointer-coarse:min-h-11"><ArrowLeft className="size-4" /> Auswertungen</Link>
      <PageHeader title="Änderungsverlauf" description="Was wurde wann von wem geändert, von Hand oder durch einen Import?" actions={can(user, "data.export") && <Button variant="outline" asChild><Link href="/datenexport?daten=history"><FileDown /> Exportieren</Link></Button>} />
      <form className="mb-4 flex gap-2">
        <Input type="search" name="q" defaultValue={q} placeholder="Mitarbeiter, Angabe oder Benutzer" aria-label="Änderungen suchen" className="max-w-sm" />
        <Button type="submit" variant="secondary"><Search /> Suchen</Button>
      </form>
      <HistoryTable rows={shown} withLabel links={{ imports: can(user, "data.import"), documents: can(user, "documents.view") }} />
      {rows.length > LIMIT && <p className="mt-3 text-sm text-muted-foreground">Es werden die neuesten {LIMIT} von {rows.length} Änderungen angezeigt. Alle erhalten Sie über den Export.</p>}
    </>
  );
}
