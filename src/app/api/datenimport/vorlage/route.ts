import { NextResponse } from "next/server";
import { can, getCurrentUser } from "@/lib/auth/guard";
import { employeeCsvTemplate } from "@/lib/import/employee-csv";
import { insurerCsvTemplate } from "@/lib/import/insurer-csv";
import { renderQuestionnaire } from "@/lib/pdf/questionnaire";
import { getCompany } from "@/server/services/company";

export const dynamic = "force-dynamic";

const file = (body: string | Buffer, type: string, name: string) =>
  new NextResponse(typeof body === "string" ? body : new Uint8Array(body), { headers: { "Content-Type": type, "Content-Disposition": `attachment; filename="${name}"`, "Cache-Control": "private, no-store" } });

/** Leere Vorlagen zum Ausfüllen (enthalten keine gespeicherten Daten). */
export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Nicht angemeldet" }, { status: 401 });
  if (!can(user, "data.import")) return NextResponse.json({ error: "Keine Berechtigung" }, { status: 403 });
  switch (new URL(req.url).searchParams.get("art")) {
    case "mitarbeiter":
      return file(employeeCsvTemplate(), "text/csv; charset=utf-8", "Vorlage_Mitarbeiter-Stammdaten.csv");
    case "krankenkassen":
      return file(insurerCsvTemplate(), "text/csv; charset=utf-8", "Vorlage_Krankenkassen.csv");
    case "fragebogen":
      return file(await renderQuestionnaire({ companyName: (await getCompany()).name }), "application/pdf", "Mitarbeiter-Stammdatenfragebogen.pdf");
    default:
      return NextResponse.json({ error: "Unbekannte Vorlage" }, { status: 404 });
  }
}
