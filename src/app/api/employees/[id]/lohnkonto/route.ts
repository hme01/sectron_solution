import { NextResponse } from "next/server";
import { can, clientIp, getCurrentUser } from "@/lib/auth/guard";
import { lohnkontoPdf } from "@/server/services/employee-reports";
import { UserError } from "@/server/action";

export const dynamic = "force-dynamic";

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Nicht angemeldet" }, { status: 401 });
  if (!can(user, "payroll.view", "employees.tax.view", "employees.sv.view")) return NextResponse.json({ error: "Keine Berechtigung" }, { status: 403 });
  const { id } = await ctx.params;
  const year = Number(new URL(req.url).searchParams.get("jahr"));
  if (!Number.isInteger(year) || year < 2000 || year > 2100) return NextResponse.json({ error: "Ungültiges Jahr" }, { status: 400 });
  try {
    const { pdf, filename } = await lohnkontoPdf(user, id, year, await clientIp());
    return new NextResponse(new Uint8Array(pdf), { headers: { "Content-Type": "application/pdf", "Content-Disposition": `inline; filename="${filename}"`, "Cache-Control": "private, no-store" } });
  } catch (e) {
    if (e instanceof UserError) return NextResponse.json({ error: e.message }, { status: 404 });
    throw e;
  }
}
