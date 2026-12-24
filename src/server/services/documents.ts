import "server-only";
import { z } from "zod";
import { prisma, type Tx } from "@/lib/db";
import { assertCan, type CurrentUser } from "@/lib/auth/guard";
import { assignDocument } from "@/lib/records/changes";
import { countRun, planRun } from "@/lib/records/imports";
import { DOCUMENT_KINDS, employeeName, type DocumentKind } from "@/lib/records/model";
import { audit } from "@/server/audit";
import { UserError } from "@/server/action";
import { changeRecords, readStore } from "@/server/records/store";
import { decryptBuffer, encryptBuffer, sha256Hex } from "@/lib/crypto";

/** Dokumente werden verschlüsselt in der Datenbank abgelegt (inkl. SHA-256 des Klartexts). */
export async function storeDocument(
  args: { id?: string; kind: string; filename: string; mimeType: string; data: Buffer; employeeId?: string | null; createdById?: string | null },
  tx?: Tx,
) {
  const db = tx ?? prisma;
  return db.document.create({
    data: {
      ...(args.id ? { id: args.id } : {}),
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

// ---------------------------------------------------------------------------
// Dokumentenablage (Fragebögen, Verträge, Bescheinigungen …)
// ---------------------------------------------------------------------------

export async function listDocuments(actor: CurrentUser) {
  assertCan(actor, "documents.view");
  const store = await readStore();
  const names = new Map([...store.employees.map((e) => [e.id, employeeName(e)] as const), ...store.insurers.map((i) => [i.id, i.name] as const)]), runs = new Set(store.imports.map((r) => r.id));
  return {
    documents: store.documents.map(({ file, sha256, ...d }) => {
      void file; void sha256;
      return { ...d, importId: d.importId && runs.has(d.importId) ? d.importId : null, owner: names.get(d.employeeId ?? d.insurerId ?? "") ?? "", suggestion: !d.employeeId && !d.insurerId && d.suggestion && names.has(d.suggestion.employeeId) ? { ...d.suggestion, name: names.get(d.suggestion.employeeId)! } : null };
    }),
    people: store.employees.filter((e) => !e.archived).map((e) => ({ id: e.id, name: employeeName(e) })),
    insurers: store.insurers.map((i) => ({ id: i.id, name: i.name })),
  };
}
export type DocumentItem = Awaited<ReturnType<typeof listDocuments>>["documents"][number];

const assignSchema = z.object({ employeeId: z.string().max(100).nullable().optional(), insurerId: z.string().max(100).nullable().optional(), kind: z.enum(Object.keys(DOCUMENT_KINDS) as [DocumentKind, ...DocumentKind[]]).optional() });
/** Dokumente zuordnen oder ihre Art ändern; ein offener Importvorschlag folgt der neuen Zuordnung. */
export async function assignDocuments(actor: CurrentUser, ids: string[], raw: unknown, ip: string | null): Promise<void> {
  assertCan(actor, "documents.edit");
  const to = assignSchema.parse(raw);
  await changeRecords(actor, (store, meta) => {
    if (to.employeeId && !store.employees.some((e) => e.id === to.employeeId)) throw new UserError("Die Personalakte gibt es nicht mehr.");
    if (to.insurerId && !store.insurers.some((i) => i.id === to.insurerId)) throw new UserError("Die Krankenkasse gibt es nicht mehr.");
    for (const id of ids) {
      assignDocument(store, id, to, meta);
      const run = store.imports.find((r) => r.documentId === id && ["EINGELESEN", "IN_PRUEFUNG"].includes(r.status));
      if (run?.kind !== "EMPLOYEES" || to.employeeId === undefined) continue;
      for (const r of run.rows) {
        delete r.named;
        if (to.employeeId) Object.assign(r, { target: to.employeeId, assumed: true });
        else if (r.assumed) { delete r.target; delete r.assumed; }
      }
      run.counts = countRun(run, planRun(store, run, meta.today));
    }
  }, { importRows: true, after: (tx) => audit({ userId: actor.id, username: actor.username, action: "DOCUMENT_ASSIGNED", entityType: "Document", entityId: ids.length === 1 ? ids[0] : null, summary: ids.length === 1 ? "Dokument zugeordnet" : `${ids.length} Dokumente zugeordnet`, details: { ...to, dokumente: ids }, ipAddress: ip }, tx) });
}

/** Inhalt eines abgelegten Dokuments (nicht: Lohnabrechnungen, Logos, Importtabellen) */
export async function openDocument(actor: CurrentUser, id: string) {
  assertCan(actor, "documents.view");
  const doc = await readDocument(id);
  return doc && doc.kind in DOCUMENT_KINDS ? doc : null;
}
