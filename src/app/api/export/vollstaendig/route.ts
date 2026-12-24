import { clientIp } from "@/lib/auth/guard";
import { fileResponse, handleApi } from "@/server/http";
import { systemExport } from "@/server/services/export";

export const dynamic = "force-dynamic";

/** Vollständiger Systemexport als Excel-Arbeitsmappe */
export const GET = (req: Request) => handleApi(req, async (user) => fileResponse(await systemExport(user, await clientIp())));
