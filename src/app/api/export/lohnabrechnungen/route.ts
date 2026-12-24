import { clientIp } from "@/lib/auth/guard";
import { fileResponse, handleApi } from "@/server/http";
import { payslipArchive } from "@/server/services/export";

export const dynamic = "force-dynamic";

/** Abgeschlossene Lohnabrechnungen als PDF in einer ZIP-Datei, wahlweise nur ein Jahr oder ein Mitarbeiter */
export const GET = (req: Request) => handleApi(req, async (user) => {
  const q = new URL(req.url).searchParams, year = Number(q.get("jahr"));
  return fileResponse(await payslipArchive(user, { ...(Number.isInteger(year) && year > 1990 ? { year } : {}), ...(q.get("mitarbeiter") ? { employeeId: q.get("mitarbeiter")! } : {}) }, await clientIp()));
});
