import { handleApi, fileResponse, jsonError } from "@/server/http";
import { importedFile } from "@/server/services/imports";

export const dynamic = "force-dynamic";

/** Originaldatei eines Importvorgangs (nur mit den Rechten für diese Datenart) */
export const GET = (req: Request, ctx: { params: Promise<{ id: string }> }) => handleApi(req, async (user) => {
  const f = await importedFile(user, (await ctx.params).id);
  return f ? fileResponse({ data: f.data, filename: f.filename, mime: f.mimeType }, { inline: true }) : jsonError("Die Originaldatei ist nicht mehr vorhanden.", 404);
});
