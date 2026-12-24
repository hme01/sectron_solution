import { z } from "zod";
import { clientIp } from "@/lib/auth/guard";
import { fileResponse, handleApi } from "@/server/http";
import { createSystemPackage } from "@/server/services/package";

export const dynamic = "force-dynamic";

/** Sicherungspaket erstellen und herunterladen; mit Passwort verschlüsselt */
export const POST = (req: Request) => handleApi(req, async (user) => {
  const { password } = z.object({ password: z.string().max(500).default("") }).parse(await req.json().catch(() => null));
  const { data, filename } = await createSystemPackage(user, password, await clientIp());
  return fileResponse({ data, filename, mime: filename.endsWith(".zip") ? "application/zip" : "application/octet-stream" });
});
