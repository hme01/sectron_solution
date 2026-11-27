import "server-only";
import { prisma, type Tx } from "@/lib/db";
import { logger } from "@/lib/logger";

/**
 * Audit-Protokoll für wichtige Änderungen. Sensible Werte werden maskiert,
 * damit das Protokoll selbst keine geschützten Daten enthält.
 */
const SENSITIVE_KEYS = /iban|taxid|steuerid|svnumber|sozialversicherungsnummer|password|passwort|token|hash/i;

export function maskDetails(value: unknown, depth = 0): unknown {
  if (depth > 6 || value === null || value === undefined) return value;
  if (Array.isArray(value)) return value.map((v) => maskDetails(v, depth + 1));
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = SENSITIVE_KEYS.test(k) ? (v ? "•••• (geändert)" : v) : maskDetails(v, depth + 1);
    }
    return out;
  }
  return value;
}

/** Ermittelt geänderte Felder zwischen altem und neuem Stand. */
export function diff(before: Record<string, unknown>, after: Record<string, unknown>): Record<string, { alt: unknown; neu: unknown }> {
  const out: Record<string, { alt: unknown; neu: unknown }> = {};
  for (const key of Object.keys(after)) {
    const a = before[key] instanceof Date ? (before[key] as Date).toISOString().slice(0, 10) : before[key]?.toString?.() ?? before[key];
    const b = after[key] instanceof Date ? (after[key] as Date).toISOString().slice(0, 10) : after[key]?.toString?.() ?? after[key];
    if ((a ?? null) !== (b ?? null)) out[key] = { alt: a ?? null, neu: b ?? null };
  }
  return out;
}

export interface AuditEntry {
  userId?: string | null;
  username?: string | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  summary: string;
  details?: unknown;
  ipAddress?: string | null;
}

export async function audit(entry: AuditEntry, tx?: Tx): Promise<void> {
  const db = tx ?? prisma;
  try {
    await db.auditLog.create({
      data: {
        userId: entry.userId ?? null,
        username: entry.username ?? null,
        action: entry.action,
        entityType: entry.entityType,
        entityId: entry.entityId ?? null,
        summary: entry.summary.slice(0, 500),
        details: entry.details === undefined ? undefined : (maskDetails(entry.details) as object),
        ipAddress: entry.ipAddress ?? null,
      },
    });
  } catch (e) {
    // Audit darf innerhalb einer Transaktion nicht verschluckt werden
    if (tx) throw e;
    logger.error("Audit-Eintrag fehlgeschlagen", { action: entry.action, entityType: entry.entityType, error: e });
  }
}
