import "server-only";
import { NextResponse } from "next/server";
import { z } from "zod";
import { ForbiddenError, getCurrentUser, type CurrentUser } from "@/lib/auth/guard";
import { logger } from "@/lib/logger";
import { UserError } from "@/lib/errors";

/** Gemeinsames Gerüst der API-Routen: Anmeldung, Herkunftsprüfung, verständliche Fehler, Dateiantworten. */

export const jsonError = (error: string, status: number) => NextResponse.json({ error }, { status });

/** Nur Anfragen der eigenen Oberfläche (zusätzlich zum SameSite-Cookie) */
export function sameOrigin(req: Request): boolean {
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host"), origin = req.headers.get("origin");
  return !!origin && URL.canParse(origin) && new URL(origin).host === host;
}

export async function handleApi(req: Request, fn: (user: CurrentUser) => Promise<Response>): Promise<Response> {
  try {
    if (req.method !== "GET" && !sameOrigin(req)) return jsonError("Ungültige Herkunft der Anfrage.", 403);
    const user = await getCurrentUser();
    if (!user) return jsonError("Nicht angemeldet. Bitte die Seite neu laden.", 401);
    return await fn(user);
  } catch (e) {
    if (e instanceof ForbiddenError) return jsonError(e.message, 403);
    if (e instanceof UserError) return jsonError(e.message, 400);
    if (e instanceof z.ZodError) return jsonError(e.issues[0]?.message ?? "Ungültige Anfrage.", 400);
    logger.error("Unerwarteter Fehler in API-Route", { error: e });
    return jsonError("Ein unerwarteter Fehler ist aufgetreten. Bitte erneut versuchen.", 500);
  }
}

/** Dateien, die der Browser gefahrlos selbst anzeigen darf; alles andere wird heruntergeladen */
const INLINE = new Set(["application/pdf", "image/png", "image/jpeg", "image/webp"]);
export function fileResponse(f: { data: Uint8Array; filename: string; mime: string }, o: { inline?: boolean } = {}): Response {
  const inline = !!o.inline && INLINE.has(f.mime);
  return new NextResponse(new Uint8Array(f.data), {
    headers: {
      "Content-Type": f.mime, "X-Content-Type-Options": "nosniff", "Cache-Control": "private, no-store",
      "Content-Disposition": `${inline ? "inline" : "attachment"}; filename="${f.filename.replace(/[^\x20-\x7e]|["\\]/g, "_")}"; filename*=UTF-8''${encodeURIComponent(f.filename)}`,
    },
  });
}

/** Hochgeladene Datei aus einem Formular; die Größe wird vor dem Einlesen geprüft */
export async function readUpload(req: Request, maxBytes: number): Promise<{ form: FormData; file: { name: string; data: Buffer } }> {
  const tooBig = `Die Datei ist größer als ${Math.round(maxBytes / 1024 / 1024)} MB.`;
  if (Number(req.headers.get("content-length") ?? 0) > maxBytes + 64 * 1024) throw new UserError(tooBig);
  const form = await req.formData().catch(() => null), file = form?.get("file");
  if (!form || !(file instanceof File)) throw new UserError("Bitte eine Datei auswählen.");
  if (file.size > maxBytes) throw new UserError(tooBig);
  return { form, file: { name: file.name, data: Buffer.from(await file.arrayBuffer()) } };
}
