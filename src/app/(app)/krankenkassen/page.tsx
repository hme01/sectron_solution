import Link from "next/link";
import { FileDown, Plus, Upload } from "lucide-react";
import { requirePagePermission, can } from "@/lib/auth/guard";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { canImport } from "@/server/services/imports";
import { listInsurers } from "@/server/services/insurers";
import { InsurerList } from "./insurer-list";

export const metadata = { title: "Krankenkassen" };

export default async function InsurersPage() {
  const user = await requirePagePermission("settings.manage"), rows = await listInsurers(user);
  return (
    <>
      <PageHeader
        title="Krankenkassen" description="Zusatzbeitrag und Umlagesätze laut Satzung der Kasse, wie sie heute gelten."
        actions={
          <>
            {canImport(user, "INSURERS") && <Button variant="outline" asChild><Link href="/datenimport"><Upload /> Importieren</Link></Button>}
            {can(user, "data.export") && rows.length > 0 && <Button variant="outline" asChild><Link href="/datenexport?daten=insurers"><FileDown /> Exportieren</Link></Button>}
            <Button asChild><Link href="/krankenkassen/neu"><Plus /> Neue Krankenkasse</Link></Button>
          </>
        }
      />
      <InsurerList rows={rows} />
    </>
  );
}
