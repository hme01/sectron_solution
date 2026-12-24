import "server-only";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { sha256Hex } from "@/lib/crypto";
import { logger } from "@/lib/logger";
import { ForbiddenError, assertCan, can, type CurrentUser } from "@/lib/auth/guard";
import type { Permission } from "@/lib/auth/permissions";
import { audit } from "@/server/audit";
import { UserError } from "@/server/action";
import { addDocument } from "@/lib/records/changes";
import { readDocument as readRecord } from "@/lib/records/documents";
import { applyRun, closeRun, countRun, editRun as editRecord, findDuplicates, isTabular, newRun, planRun, readTabular, revertRun, runFromReading, type ApplySummary, type RunEdit, type RunView } from "@/lib/records/imports";
import { DOCUMENT_KINDS, RUN_STATUS, newId, type DocumentEntry, type ImportRun, type RunFormat, type RunKind, type Store } from "@/lib/records/model";
import { runLabel } from "@/lib/records/overview";
import { isPackage } from "@/lib/records/package";
import { DOCUMENT_MAX_BYTES, PdfError, documentType, extractDocument } from "@/lib/pdf/extract";
import { IMPORT_PERMISSIONS } from "@/server/records/access";
import { documentPath } from "@/server/records/mapping";
import { changeRecords, readStore } from "@/server/records/store";
import { isSealedPackage } from "./package";
import { readDocument } from "./documents";
import { todayIso } from "./periods";

/**
 * Importzentrum: Dateien einlesen, prüfen, übernehmen. Die Fachlogik steht in
 * `src/lib/records/imports.ts`; Originale liegen verschlüsselt bei den Dokumenten.
 * Beim Einlesen ändert sich kein Datensatz – das geschieht erst nach der Prüfung.
 */

const KIND_PERMISSIONS: Record<RunKind, Permission[]> = { EMPLOYEES: IMPORT_PERMISSIONS, INSURERS: ["data.import", "settings.manage"] };
export const canImport = (actor: CurrentUser, kind: RunKind) => can(actor, ...KIND_PERMISSIONS[kind]);

const safeName = (name: string) => name.replace(/^.*[\\/]/, "").replace(/[\\/:*?"<>|\u0000-\u001f]+/g, "_").trim().slice(-120) || "Datei";
const TABLE_MIME: Record<string, string> = { CSV: "text/csv", XLSX: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", JSON: "application/json" };

export interface UploadResult {
  /** Vorgänge in der Importhistorie */
  runs: { id: string; failed: boolean }[];
  document: { id: string; employeeId: string | null; filed: boolean } | null;
  /** Genau diese Datei gibt es schon (nur ohne `force`) */
  duplicate?: { runId: string | null; documentId: string | null; text: string };
  /** Sicherungspaket – gehört in die Datensicherung */
  isPackage?: boolean;
  error?: string;
}

/** Datei einlesen: Tabellen werden zum Importvorgang, Dokumente zusätzlich abgelegt und zugeordnet. */
export async function importFile(actor: CurrentUser, file: { name: string; data: Buffer }, o: { employeeId?: string | null; force?: boolean }, ip: string | null): Promise<UploadResult> {
  const { data } = file, name = safeName(file.name);
  if (!can(actor, "data.import") && !can(actor, "documents.edit")) throw new ForbiddenError();
  if (!data.length) throw new UserError("Die Datei ist leer.");
  if (data.length > DOCUMENT_MAX_BYTES) throw new UserError("Die Datei ist größer als 25 MB.");
  if (isSealedPackage(data) || isPackage(data) || data.subarray(0, 400).includes("sectron-lohn-artefakt")) return { runs: [], document: null, isPackage: true };
  const sha256 = sha256Hex(data);
  if (!o.force) {
    const dup = findDuplicates(await readStore(), sha256), run = dup.runs.at(-1), doc = dup.documents[0];
    const at = (s: string) => new Date(s).toLocaleDateString("de-DE", { timeZone: "Europe/Berlin" });
    if (run || doc) return { runs: [], document: null, duplicate: { runId: run?.id ?? null, documentId: doc?.id ?? null, text: run ? `am ${at(run.at)} eingelesen (${RUN_STATUS[run.status]})` : `am ${at(doc!.uploadedAt)} als Dokument abgelegt` } };
  }
  const info = { name, size: data.length, sha256 };
  return isTabular(name, data) ? importTable(actor, info, data, ip) : importDocument(actor, info, data, o.employeeId ?? null, ip);
}

type Info = { name: string; size: number; sha256: string };
const uploaded = (actor: CurrentUser, ip: string | null, id: string, summary: string) => ({ userId: actor.id, username: actor.username, action: "IMPORT_UPLOADED", entityType: "ImportRun", entityId: id, summary, ipAddress: ip });

async function importTable(actor: CurrentUser, info: Info, data: Buffer, ip: string | null): Promise<UploadResult> {
  assertCan(actor, "data.import");
  const user = actor.displayName || actor.username, fileId = newId("datei"), file = documentPath("Importe", fileId, info.name);
  let runs: ImportRun[], error: string | undefined, format: RunFormat = /\.xls/i.test(info.name) ? "XLSX" : /\.json$/i.test(info.name) ? "JSON" : "CSV";
  try {
    const r = readTabular(info.name, data);
    format = r.format;
    for (const t of r.tables) assertCan(actor, ...KIND_PERMISSIONS[t.kind]);
    runs = r.tables.map((t) => newRun({ ...info, file }, { ...t, format: r.format, user, notes: [...r.notes, ...t.notes] }));
  } catch (e) {
    if (!(e instanceof UserError)) throw e;
    // Auch ein fehlgeschlagener Import steht in der Historie, mit verständlichem Grund
    error = e.message;
    runs = [newRun({ ...info, file }, { kind: "EMPLOYEES", format, user, status: "FEHLERHAFT", error })];
  }
  await changeRecords(actor, (store, meta) => {
    for (const run of runs) if (!error) run.counts = countRun(run, planRun(store, run, meta.today));
    store.imports.push(...runs);
  }, {
    files: new Map([[fileId, { data, name: info.name, mime: TABLE_MIME[format] ?? "application/octet-stream" }]]),
    after: (tx) => audit(uploaded(actor, ip, runs[0]!.id, `Datei „${info.name}“ eingelesen`), tx),
  });
  return { runs: runs.map((r) => ({ id: r.id, failed: !!error })), document: null, error };
}

async function importDocument(actor: CurrentUser, info: Info, data: Buffer, employeeId: string | null, ip: string | null): Promise<UploadResult> {
  assertCan(actor, "documents.edit");
  const type = documentType(data);
  if (type.kind === "UNBEKANNT") throw new UserError("Dieses Dateiformat wird nicht unterstützt. Möglich sind CSV, Excel (XLSX), PDF, Bilder (PNG, JPG, WebP), JSON und Sicherungspakete (ZIP).");
  const user = actor.displayName || actor.username, id = newId("dok");
  // Auslesen dauert (Texterkennung) und läuft deshalb vor der Transaktion
  let content: Awaited<ReturnType<typeof extractDocument>> | null = null, error: string | undefined;
  try {
    content = await extractDocument(data);
  } catch (e) {
    if (!(e instanceof PdfError)) logger.error("Dokument nicht lesbar", { error: e });
    error = e instanceof PdfError ? e.message : "Das Dokument konnte nicht ausgelesen werden. Es ist abgelegt und kann von Hand zugeordnet werden.";
  }
  return changeRecords(actor, (store, meta) => {
    if (employeeId && !store.employees.some((e) => e.id === employeeId)) throw new UserError("Die Personalakte gibt es nicht mehr.");
    const doc: DocumentEntry = { id, name: info.name, file: documentPath("Dokumente", id, info.name), mime: type.mime, size: info.size, sha256: info.sha256, kind: "SONSTIGES", employeeId, insurerId: null, importId: null, uploadedAt: new Date().toISOString(), user, suggestion: null };
    const base = { user, format: type.kind as "PDF" | "BILD", documentId: id };
    let run: ImportRun | null = null;
    if (!content) run = newRun(info, { ...base, kind: "EMPLOYEES", status: "FEHLERHAFT", error });
    else {
      const reading = readRecord(store, content, info.name);
      Object.assign(doc, { kind: reading.kind, ocr: content.ocrUsed, insurerId: reading.insurerId });
      // In der Personalakte hochgeladen: gehört dieser Person. Sonst nur bei sicherer Erkennung zuordnen.
      if (employeeId) reading.person = { employeeId, reason: "Zuordnung", sure: true, named: reading.person?.sure && reading.person.employeeId !== employeeId ? reading.person.employeeId : undefined };
      else if (reading.person?.sure) doc.employeeId = reading.person.employeeId;
      else if (reading.person) doc.suggestion = { employeeId: reading.person.employeeId, reason: reading.person.reason };
      if (canImport(actor, reading.runKind)) run = runFromReading(store, reading, info, { ...base, ocr: content.ocrUsed });
      if (run) run.counts = countRun(run, planRun(store, run, meta.today));
    }
    if (run) { doc.importId = run.id; store.imports.push(run); }
    addDocument(store, doc, meta);
    return { runs: run ? [{ id: run.id, failed: !!error }] : [], document: { id, employeeId: doc.employeeId, filed: !!(doc.employeeId || doc.insurerId) }, error };
  }, {
    files: new Map([[id, { data, name: info.name, mime: type.mime }]]),
    after: (tx, { result }) => audit({ ...uploaded(actor, ip, result.runs[0]?.id ?? id, `Dokument „${info.name}“ abgelegt${result.runs.length ? " und ausgelesen" : ""}`), entityType: result.runs.length ? "ImportRun" : "Document" }, tx),
  });
}

// ---------------------------------------------------------------------------
// Historie und Vorschau
// ---------------------------------------------------------------------------

export type RunSummary = Omit<ImportRun, "rows"> & { label: string };
export async function listRuns(actor: CurrentUser): Promise<RunSummary[]> {
  assertCan(actor, "data.import");
  return (await readStore()).imports.map(({ rows, ...r }) => { void rows; return { ...r, label: runLabel({ ...r, rows: [] }) }; }).sort((a, b) => b.at.localeCompare(a.at));
}

function find(store: Store, actor: CurrentUser, id: string): ImportRun {
  assertCan(actor, "data.import");
  const run = store.imports.find((r) => r.id === id);
  if (!run) throw new UserError("Den Importvorgang gibt es nicht mehr.");
  assertCan(actor, ...KIND_PERMISSIONS[run.kind]);
  return run;
}

/** Vorschau: Zeilen mit Abgleich gegen den aktuellen Bestand */
export async function getRun(actor: CurrentUser, id: string) {
  assertCan(actor, "data.import");
  // Öffnen heißt prüfen
  await prisma.importRun.updateMany({ where: { id, status: "EINGELESEN" }, data: { status: "IN_PRUEFUNG" } });
  const store = await readStore({ importRows: true });
  if (!store.imports.some((r) => r.id === id)) return null;
  const run = find(store, actor, id);
  const { data, ...view }: RunView = run.status === "FEHLERHAFT" ? { rows: [], counts: {} as RunView["counts"], newInsurers: [], data: new Map() } : planRun(store, run, todayIso());
  void data;
  const doc = store.documents.find((d) => d.id === run.documentId) ?? null;
  return {
    run, view, label: runLabel(run), document: doc && { id: doc.id, name: doc.name, kind: DOCUMENT_KINDS[doc.kind], employeeId: doc.employeeId }, hasFile: !!(run.file || doc),
    people: store.employees.map((e) => ({ id: e.id, name: `${e.lastName}, ${e.firstName}`, personnelNumber: e.personnelNumber })).sort((a, b) => a.name.localeCompare(b.name, "de")),
    insurers: store.insurers.map((i) => ({ id: i.id, name: i.name })),
  };
}
export type RunPage = NonNullable<Awaited<ReturnType<typeof getRun>>>;

const line = z.number().int(), short = z.string().max(100);
const editSchema: z.ZodType<RunEdit> = z.discriminatedUnion("type", [
  z.object({ type: z.literal("include"), line, on: z.boolean() }), z.object({ type: z.literal("includeAll"), on: z.boolean() }), z.object({ type: z.literal("validFrom"), value: z.string().max(10) }),
  z.object({ type: z.literal("target"), line, value: short }), z.object({ type: z.literal("cell"), line, field: short, value: z.string().max(1000) }), z.object({ type: z.literal("take"), line, field: short, on: z.boolean() }),
]);
export async function editRun(actor: CurrentUser, id: string, raw: unknown): Promise<void> {
  const edit = editSchema.parse(raw);
  await changeRecords(actor, (store, meta) => editRecord(store, find(store, actor, id), edit, meta.today), { importRows: true });
}

const auditRun = (actor: CurrentUser, ip: string | null, action: string, id: string, summary: string, details?: unknown) => ({ userId: actor.id, username: actor.username, action, entityType: "ImportRun", entityId: id, summary, details, ipAddress: ip });

/** Geprüfte Zeilen übernehmen (alles oder nichts); `lines` = nur diese Zeilen. */
export async function applyImport(actor: CurrentUser, id: string, lines: number[] | undefined, ip: string | null): Promise<ApplySummary & { only: string | null; kind: RunKind }> {
  return changeRecords(actor, (store, meta) => {
    const run = find(store, actor, id);
    if (["UEBERNOMMEN", "VERWORFEN", "FEHLERHAFT"].includes(run.status)) throw new UserError("Dieser Import ist bereits abgeschlossen.");
    const sum = applyRun(store, run, meta, lines);
    return { ...sum, kind: run.kind, only: run.rows.length === 1 ? run.rows[0]!.result?.entityId ?? null : null };
  }, {
    importRows: true, source: "IMPORT",
    after: async (tx, { after, result }) => {
      const run = after.imports.find((r) => r.id === id)!;
      await audit(auditRun(actor, ip, "IMPORT_APPLIED", id, `Import „${runLabel(run)}“ übernommen: ${result.created} neu, ${result.updated} aktualisiert, ${result.skipped} unverändert`), tx);
      for (const r of run.rows) if (r.result && r.result.at === run.appliedAt && r.result.action !== "unverändert") {
        await audit({ ...auditRun(actor, ip, "", r.result.entityId, `${run.kind === "EMPLOYEES" ? "Personalakte" : "Krankenkasse"} durch Import ${r.result.action === "neu" ? "angelegt" : "geändert"}`, { import: id, felder: r.result.fields }), action: `${run.kind === "EMPLOYEES" ? "EMPLOYEE" : "INSURER"}_${r.result.action === "neu" ? "CREATED" : "UPDATED"}`, entityType: run.kind === "EMPLOYEES" ? "Employee" : "HealthInsurer" }, tx);
      }
    },
  });
}

/** Offene Zeilen verwerfen; der Vorgang bleibt in der Historie. */
export async function closeImport(actor: CurrentUser, id: string, ip: string | null): Promise<void> {
  await changeRecords(actor, (store, meta) => closeRun(store, find(store, actor, id), meta), { importRows: true, after: (tx) => audit(auditRun(actor, ip, "IMPORT_DISCARDED", id, "Import verworfen"), tx) });
}
export async function reopenImport(actor: CurrentUser, id: string): Promise<void> {
  await changeRecords(actor, (store) => {
    const run = find(store, actor, id);
    if (run.status !== "VERWORFEN") throw new UserError("Nur verworfene Importe lassen sich wieder öffnen.");
    run.status = "IN_PRUEFUNG";
  });
}
export async function revertImport(actor: CurrentUser, id: string, ip: string | null): Promise<{ reverted: number; kept: string[] }> {
  assertCan(actor, "records.delete");
  return changeRecords(actor, (store, meta) => revertRun(store, find(store, actor, id), meta), { importRows: true, after: (tx, { result }) => audit(auditRun(actor, ip, "IMPORT_REVERTED", id, `Import zurückgenommen: ${result.reverted} Datensätze`), tx) });
}

/** Originaldatei eines Vorgangs */
export async function importedFile(actor: CurrentUser, id: string) {
  assertCan(actor, "data.import");
  const run = await prisma.importRun.findUnique({ where: { id }, select: { documentId: true, kind: true } });
  if (!run?.documentId) return null;
  assertCan(actor, ...KIND_PERMISSIONS[run.kind === "INSURERS" ? "INSURERS" : "EMPLOYEES"]);
  return readDocument(run.documentId);
}
