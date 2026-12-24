import { handleApi, fileResponse, jsonError } from "@/server/http";
import { openDocument } from "@/server/services/documents";

export const dynamic = "force-dynamic";

/** Abgelegtes Dokument öffnen (PDF und Bilder im Browser, alles andere als Download) */
export const GET = (req: Request, ctx: { params: Promise<{ id: string }> }) => handleApi(req, async (user) => {
  const f = await openDocument(user, (await ctx.params).id);
  return f ? fileResponse({ data: f.data, filename: f.filename, mime: f.mimeType }, { inline: true }) : jsonError("Das Dokument gibt es nicht mehr.", 404);
});
