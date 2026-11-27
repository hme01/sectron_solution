import { NextResponse } from "next/server";
import { can, clientIp, getCurrentUser } from "@/lib/auth/guard";
import { sepaFile } from "@/server/services/sepa";
import { UserError } from "@/server/action";

export const dynamic = "force-dynamic";

/** SEPA-Überweisungsdatei (pain.001.001.09) für die Auszahlungen eines Monats. */
export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Nicht angemeldet" }, { status: 401 });
  if (!can(user, "payroll.view", "employees.bank.view")) return NextResponse.json({ error: "Keine Berechtigung" }, { status: 403 });
  const sp = new URL(req.url).searchParams;
  const year = Number(sp.get("jahr"));
  const month = Number(sp.get("monat"));
  const date = sp.get("datum") ?? "";
  if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) return NextResponse.json({ error: "Ungültiger Monat" }, { status: 400 });
  try {
    const { xml } = await sepaFile(user, year, month, date, await clientIp());
    return new NextResponse(xml, {
      headers: {
        "Content-Type": "application/xml; charset=utf-8",
        "Content-Disposition": `attachment; filename="SEPA_Lohn_${year}-${String(month).padStart(2, "0")}.xml"`,
        "Cache-Control": "private, no-store",
      },
    });
  } catch (e) {
    if (e instanceof UserError) return NextResponse.json({ error: e.message }, { status: 422 });
    throw e;
  }
}
