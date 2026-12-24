import { clientIp } from "@/lib/auth/guard";
import { fileResponse, handleApi } from "@/server/http";
import { runExport } from "@/server/services/export";

export const dynamic = "force-dynamic";

/** Datenexport nach Auswahl (Daten, Mitarbeiter, Zeitraum, Spalten, Format) */
export const POST = (req: Request) => handleApi(req, async (user) => fileResponse(await runExport(user, await req.json().catch(() => null), await clientIp())));
