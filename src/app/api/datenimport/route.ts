import { NextResponse } from "next/server";
import { clientIp } from "@/lib/auth/guard";
import { DOCUMENT_MAX_BYTES } from "@/lib/pdf/extract";
import { handleApi, readUpload } from "@/server/http";
import { importFile } from "@/server/services/imports";

export const dynamic = "force-dynamic";

/** Eine Datei einlesen. Rechte und Inhalt prüft `importFile`; gespeichert wird nur der Importvorgang bzw. das Dokument. */
export const POST = (req: Request) => handleApi(req, async (user) => {
  const { form, file } = await readUpload(req, DOCUMENT_MAX_BYTES), employeeId = form.get("employeeId");
  return NextResponse.json(await importFile(user, file, { employeeId: typeof employeeId === "string" && employeeId ? employeeId.slice(0, 100) : null, force: form.get("force") === "1" }, await clientIp()));
});
