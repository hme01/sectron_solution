import { NextResponse } from "next/server";
import { clientIp, getCurrentUser } from "@/lib/auth/guard";
import { employeeDataExport } from "@/server/services/employee-reports";
import { UserError } from "@/server/action";

export const dynamic = "force-dynamic";

/** Datenauskunft nach Art. 15 DSGVO (JSON) – nur Administratoren. */
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Nicht angemeldet" }, { status: 401 });
  const { id } = await ctx.params;
  try {
    const { json, filename } = await employeeDataExport(user, id, await clientIp());
    return new NextResponse(json, { headers: { "Content-Type": "application/json; charset=utf-8", "Content-Disposition": `attachment; filename="${filename}"`, "Cache-Control": "private, no-store" } });
  } catch (e) {
    if (e instanceof UserError) return NextResponse.json({ error: e.message }, { status: 403 });
    if (e instanceof Error && e.name === "ForbiddenError") return NextResponse.json({ error: "Keine Berechtigung" }, { status: 403 });
    throw e;
  }
}
