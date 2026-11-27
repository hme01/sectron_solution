import "server-only";
import { prisma, type Tx } from "@/lib/db";
import { decryptBuffer, encryptBuffer, sha256Hex } from "@/lib/crypto";

/** Dokumente werden verschlüsselt in der Datenbank abgelegt (inkl. SHA-256 des Klartexts). */
export async function storeDocument(
  args: { kind: string; filename: string; mimeType: string; data: Buffer; employeeId?: string | null; createdById?: string | null },
  tx?: Tx,
) {
  const db = tx ?? prisma;
  return db.document.create({
    data: {
      kind: args.kind,
      filename: args.filename,
      mimeType: args.mimeType,
      sizeBytes: args.data.length,
      sha256: sha256Hex(args.data),
      encrypted: true,
      data: new Uint8Array(encryptBuffer(args.data)),
      employeeId: args.employeeId ?? null,
      createdById: args.createdById ?? null,
    },
  });
}

export async function readDocument(id: string): Promise<{ filename: string; mimeType: string; data: Buffer; sha256: string; employeeId: string | null; kind: string } | null> {
  const doc = await prisma.document.findUnique({ where: { id } });
  if (!doc) return null;
  const raw = Buffer.from(doc.data);
  const data = doc.encrypted ? decryptBuffer(raw) : raw;
  if (sha256Hex(data) !== doc.sha256) throw new Error("Dokument-Integritätsprüfung fehlgeschlagen");
  return { filename: doc.filename, mimeType: doc.mimeType, data, sha256: doc.sha256, employeeId: doc.employeeId, kind: doc.kind };
}
