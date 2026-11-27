import "server-only";
import { z } from "zod";
import { ForbiddenError, UnauthenticatedError } from "@/lib/auth/guard";
import { logger } from "@/lib/logger";

/** Einheitliches Ergebnis aller Server Actions. */
export type ActionResult<T = undefined> =
  | { ok: true; message?: string; data?: T }
  | { ok: false; error: string; fieldErrors?: Record<string, string> };

/** Fachlicher Fehler mit für Benutzer verständlicher Meldung. */
export class UserError extends Error {
  constructor(message: string, readonly fieldErrors?: Record<string, string>) {
    super(message);
    this.name = "UserError";
  }
}

/** Optimistische Sperre verletzt – Datensatz wurde zwischenzeitlich geändert. */
export class ConflictError extends UserError {
  constructor(message = "Der Datensatz wurde zwischenzeitlich von einem anderen Benutzer geändert. Bitte die Seite neu laden und die Änderung erneut vornehmen.") {
    super(message);
    this.name = "ConflictError";
  }
}

export function zodFieldErrors(error: z.ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path.join(".");
    if (!out[key]) out[key] = issue.message;
  }
  return out;
}

/**
 * Führt eine Server Action aus und übersetzt Fehler in ActionResult.
 * Unerwartete Fehler werden protokolliert, aber ohne Details an den Client gegeben.
 */
export async function runAction<T>(fn: () => Promise<ActionResult<T> | void>): Promise<ActionResult<T>> {
  try {
    const res = await fn();
    return res ?? { ok: true };
  } catch (e) {
    if (e instanceof UserError) return { ok: false, error: e.message, fieldErrors: e.fieldErrors };
    if (e instanceof z.ZodError) return { ok: false, error: "Bitte die markierten Eingaben prüfen.", fieldErrors: zodFieldErrors(e) };
    if (e instanceof ForbiddenError) return { ok: false, error: e.message };
    if (e instanceof UnauthenticatedError) return { ok: false, error: e.message };
    // Next.js-Redirects/NotFound durchreichen
    if (e && typeof e === "object" && "digest" in e && typeof (e as { digest: unknown }).digest === "string" && (e as { digest: string }).digest.startsWith("NEXT_")) throw e;
    logger.error("Unerwarteter Fehler in Server Action", { error: e });
    return { ok: false, error: "Ein unerwarteter Fehler ist aufgetreten. Bitte erneut versuchen oder den Administrator informieren." };
  }
}

/** Hilfsfunktion: FormData → Objekt (leere Strings → undefined). */
export function formToObject(fd: FormData): Record<string, string | undefined> {
  const out: Record<string, string | undefined> = {};
  for (const [k, v] of fd.entries()) {
    if (typeof v !== "string") continue;
    if (k.startsWith("$ACTION")) continue;
    out[k] = v.trim() === "" ? undefined : v.trim();
  }
  return out;
}
