import { requirePagePermission, can } from "@/lib/auth/guard";
import { PageHeader } from "@/components/page-header";
import { listDocuments } from "@/server/services/documents";
import { UploadArea } from "../datenimport/upload-area";
import { DocumentBrowser } from "./document-browser";

export const metadata = { title: "Dokumente" };

export default async function DocumentsPage({ searchParams }: { searchParams: Promise<{ q?: string; ansicht?: string }> }) {
  const user = await requirePagePermission("documents.view");
  const sp = await searchParams, editable = can(user, "documents.edit");
  const { documents, people, insurers } = await listDocuments(user);
  return (
    <>
      <PageHeader title="Dokumente" description="Originale bleiben erhalten, bis Sie sie löschen." />
      {editable && <div className="mb-6"><UploadArea text="Dokumente werden erkannt und dem passenden Mitarbeiter oder der Krankenkasse zugeordnet. Unklare Fälle stehen unter „Noch nicht zugeordnet“." /></div>}
      <DocumentBrowser key={`${sp.q ?? ""}|${sp.ansicht ?? ""}`} documents={documents} people={people} insurers={insurers} editable={editable} imports={can(user, "data.import")} initial={{ q: sp.q ?? "", all: sp.ansicht === "alle" || !!sp.q }} />
    </>
  );
}
