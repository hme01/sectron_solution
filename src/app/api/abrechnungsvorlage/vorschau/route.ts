import { fileResponse, handleApi } from "@/server/http";
import { previewPayslipTemplate } from "@/server/services/payslip-template";

export const dynamic = "force-dynamic";

/** Vorschau der PDF-Abrechnung mit einer noch nicht gespeicherten Vorlage (Bild oder PDF) */
export const POST = (req: Request) => handleApi(req, async (user) => fileResponse(await previewPayslipTemplate(user, await req.json().catch(() => null)), { inline: true }));
