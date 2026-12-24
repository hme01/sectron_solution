import { NextResponse } from "next/server";
import { clientIp } from "@/lib/auth/guard";
import { handleApi, readUpload } from "@/server/http";
import { PACKAGE_MAX_BYTES, restorePackage } from "@/server/services/package";

export const dynamic = "force-dynamic";

/** Fehlendes aus einem Sicherungspaket ergänzen; Vorhandenes wird nie überschrieben. */
export const POST = (req: Request) => handleApi(req, async (user) => {
  const { form, file } = await readUpload(req, PACKAGE_MAX_BYTES);
  return NextResponse.json(await restorePackage(user, file.data, String(form.get("password") ?? ""), await clientIp()));
});
