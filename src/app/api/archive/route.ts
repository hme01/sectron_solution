import { NextResponse } from "next/server";
import { z } from "zod";
import { can, clientIp, getCurrentUser } from "@/lib/auth/guard";
import { createRetentionArchive } from "@/server/services/archive";
import { UserError } from "@/server/action";
import { logger } from "@/lib/logger";

export const dynamic = "force-dynamic";

const schema = z.object({ password: z.string().max(500), employeeIds: z.array(z.string().max(100)).max(5000).optional() });

/** Verschlüsseltes Aufbewahrungsarchiv erzeugen und herunterladen. */
export async function POST(req: Request) {
  // Nur Anfragen der eigenen Oberfläche (zusätzlich zum SameSite-Cookie)
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  const origin = req.headers.get("origin");
  if (!origin || !URL.canParse(origin) || new URL(origin).host !== host) return NextResponse.json({ error: "Ungültige Herkunft der Anfrage." }, { status: 403 });
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Nicht angemeldet" }, { status: 401 });
  if (!can(user, "settings.manage", "data.export")) return NextResponse.json({ error: "Keine Berechtigung" }, { status: 403 });
  const body = schema.safeParse(await req.json().catch(() => null));
  if (!body.success) return NextResponse.json({ error: "Ungültige Anfrage." }, { status: 400 });
  try {
    const { zip, filename } = await createRetentionArchive(user, body.data, await clientIp());
    return new NextResponse(new Uint8Array(zip), { headers: { "Content-Type": "application/zip", "Content-Disposition": `attachment; filename="${filename}"`, "Cache-Control": "private, no-store" } });
  } catch (e) {
    if (e instanceof UserError) return NextResponse.json({ error: e.message }, { status: 400 });
    logger.error("Aufbewahrungsarchiv fehlgeschlagen", { error: e });
    return NextResponse.json({ error: "Das Archiv konnte nicht erstellt werden." }, { status: 500 });
  }
}
