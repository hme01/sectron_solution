import { ForbiddenError, can } from "@/lib/auth/guard";
import { renderQuestionnaire } from "@/lib/pdf/questionnaire";
import { fileResponse, handleApi, jsonError } from "@/server/http";
import { getCompany } from "@/server/services/company";
import { templateFile } from "@/server/services/export";

export const dynamic = "force-dynamic";

/** Leere Vorlagen zum Ausfüllen (enthalten keine gespeicherten Daten). */
export const GET = (req: Request) => handleApi(req, async (user) => {
  if (!can(user, "data.import")) throw new ForbiddenError();
  const q = new URL(req.url).searchParams, format = q.get("format") === "xlsx" ? "XLSX" : "CSV";
  switch (q.get("art")) {
    case "mitarbeiter": return fileResponse(templateFile("EMPLOYEES", format));
    case "krankenkassen": return fileResponse(templateFile("INSURERS", format));
    case "fragebogen": return fileResponse({ data: await renderQuestionnaire({ companyName: (await getCompany()).name }), filename: "Stammdatenfragebogen.pdf", mime: "application/pdf" });
    default: return jsonError("Unbekannte Vorlage", 404);
  }
});
