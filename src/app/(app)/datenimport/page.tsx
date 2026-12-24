import { FileDown } from "lucide-react";
import { requirePagePermission, can } from "@/lib/auth/guard";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { canImport, listRuns } from "@/server/services/imports";
import { RunHistory } from "./run-history";
import { UploadArea } from "./upload-area";

export const metadata = { title: "Datenimport" };

export default async function ImportPage() {
  const user = await requirePagePermission("data.import");
  const runs = await listRuns(user), template = (query: string, label: string) => <Button size="sm" variant="outline" asChild><a href={`/api/datenimport/vorlage?${query}`}><FileDown /> {label}</a></Button>;
  return (
    <>
      <PageHeader title="Datenimport" description="Stammdaten und Dokumente einlesen. Gespeichert wird erst nach Ihrer Prüfung." />
      <UploadArea text={`CSV- und Excel-Listen, ausgefüllte Stammdatenfragebögen${can(user, "documents.edit") ? ", Arbeitsverträge, Bescheinigungen und Krankenkassenschreiben" : ""} – als Datei, Scan oder Foto. Alles wird auf diesem Server ausgelesen, nichts wird weitergegeben.`} />
      <div className="mb-8 mt-3 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
        Leere Vorlagen:
        {canImport(user, "EMPLOYEES") && <>{template("art=mitarbeiter&format=xlsx", "Mitarbeiter (Excel)")}{template("art=mitarbeiter&format=csv", "Mitarbeiter (CSV)")}</>}
        {canImport(user, "INSURERS") && <>{template("art=krankenkassen&format=xlsx", "Krankenkassen (Excel)")}{template("art=krankenkassen&format=csv", "Krankenkassen (CSV)")}</>}
        {template("art=fragebogen", "Fragebogen (PDF)")}
      </div>
      <RunHistory runs={runs.map(({ sha256, notes, ignoredColumns, file, ...r }) => { void sha256; void notes; void ignoredColumns; void file; return r; })} />
    </>
  );
}
