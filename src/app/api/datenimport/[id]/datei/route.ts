import { NextResponse } from "next/server";
import { can, clientIp, ForbiddenError, getCurrentUser } from "@/lib/auth/guard";
import { readImportFile } from "@/server/services/imports";
import { UserError } from "@/server/action";

export const dynamic = "force-dynamic";

/** Gespeicherte Originaldatei eines Imports (nur mit den Rechten für diese Datenart). */
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Nicht angemeldet" }, { status: 401 });
  if (!can(user, "data.import")) return NextResponse.json({ error: "Keine Berechtigung" }, { status: 403 });
  const { id } = await ctx.params;
  try {
    const f = await readImportFile(user, id, await clientIp());
    return new NextResponse(new Uint8Array(f.data), {
      headers: { "Content-Type": "application/octet-stream", "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(f.filename)}`, "Cache-Control": "private, no-store" },
    });
  } catch (e) {
    if (e instanceof ForbiddenError) return NextResponse.json({ error: e.message }, { status: 403 });
    if (e instanceof UserError) return NextResponse.json({ error: e.message }, { status: 404 });
    throw e;
  }
}
