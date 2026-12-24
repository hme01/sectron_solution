import { requirePagePermission } from "@/lib/auth/guard";
import { PageHeader } from "@/components/page-header";
import { formatDateTime } from "@/lib/utils";
import { templateEditorData } from "@/server/services/payslip-template";
import { TemplateEditor } from "./editor";

export const metadata = { title: "PDF-Vorlage" };

export default async function TemplatePage() {
  const user = await requirePagePermission("settings.manage"), { template, hasLogo, slips } = await templateEditorData(user), at = template?.updatedAt ?? null;
  return (
    <>
      <PageHeader title="PDF-Vorlage" description={`Texte und Gestaltung der Lohnabrechnung. ${at ? `Zuletzt übernommen am ${formatDateTime(new Date(at))}.` : "Aktuell gilt die Standardvorlage."}`} />
      <TemplateEditor key={at ?? "standard"} saved={{ texts: template?.texts ?? {}, message: template?.message ?? "", design: template?.design ?? {} }} savedAt={at} hasLogo={hasLogo} slips={slips} />
    </>
  );
}
