import { NextResponse } from "next/server";
import { handleApi, readUpload } from "@/server/http";
import { PACKAGE_MAX_BYTES, previewPackage } from "@/server/services/package";

export const dynamic = "force-dynamic";

/** Sicherungspaket ansehen: Was enthält es, was würde ergänzt? Es wird nichts gespeichert. */
export const POST = (req: Request) => handleApi(req, async (user) => {
  const { form, file } = await readUpload(req, PACKAGE_MAX_BYTES);
  return NextResponse.json(await previewPackage(user, file.data, String(form.get("password") ?? "")));
});
