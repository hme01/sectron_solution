import "server-only";
import { prisma, type Tx } from "@/lib/db";
import { decryptString, encryptString, sha256Hex } from "@/lib/crypto";
import { assertCan, can, type CurrentUser } from "@/lib/auth/guard";
import { audit } from "@/server/audit";
import { ConflictError, UserError } from "@/server/action";
import { CSV_MAX_BYTES, CsvError, parseCsv } from "@/lib/import/csv";
import { EMPLOYEE_CSV_COLUMNS, matchColumn, planEmployeeImport } from "@/lib/import/employee-csv";
import { INSURER_CSV_COLUMNS, matchInsurerColumn, planInsurerImport } from "@/lib/import/insurer-csv";
import { rowsFromCsv, rowsFromRecognition, type DraftRow, type ImportDraft, type ImportKind } from "@/lib/import/draft";
import { detectKind, recognizeEmployee, recognizeInsurers } from "@/lib/import/recognize";
import { extractPdf, PDF_MAX_BYTES, PdfError } from "@/lib/pdf/extract";
import { todayIso } from "./periods";
import { readDocument, storeDocument } from "./documents";
import { retentionBoundIds } from "./retention";
import { applyEmployeeDraft, EMPLOYEE_IMPORT_PERMISSIONS, previewEmployeeImport, type AppliedItem } from "./import-employees";
import { applyInsurerDraft, INSURER_IMPORT_PERMISSIONS, previewInsurerImport } from "./import-insurers";

export const MAX_IMPORT_ROWS = 500;
export const KIND_LABELS: Record<ImportKind, string> = { EMPLOYEES: "Mitarbeiter-Stammdaten", INSURERS: "Krankenkassendaten" };

export const importPermissions = (kind: ImportKind) => (kind === "EMPLOYEES" ? EMPLOYEE_IMPORT_PERMISSIONS : INSURER_IMPORT_PERMISSIONS);
export const canImport = (actor: CurrentUser, kind: ImportKind) => can(actor, ...importPermissions(kind));

const safeName = (name: string) => (name.replace(/^.*[\\/]/, "").replace(/[^\p{L}\p{N} ._()-]/gu, "_").trim().slice(-120) || "datei");

/** Art einer CSV-Datei anhand der Spaltenüberschriften. */
function csvKind(header: string[]): ImportKind | null {
  const employee = new Set(header.map((h) => matchColumn(h)?.id));
  if (["firstName", "birthDate", "taxId", "taxClass", "svNumber", "entryDate", "iban", "monthlySalary", "hourlyWage", "employmentType", "personnelNumber"].some((id) => employee.has(id))) return "EMPLOYEES";
  const insurer = header.map((h) => matchInsurerColumn(h)?.id).filter((id) => id && id !== "note");
  if (insurer.length >= 2) return "INSURERS";
  return employee.has("lastName") ? "EMPLOYEES" : null;
}

interface Analysis { kind: ImportKind; rows: DraftRow[]; notes: string[]; ignoredColumns: string[]; ocrUsed: boolean }

function mismatch(wanted: ImportKind | null, detected: ImportKind | null): void {
  if (wanted && detected && wanted !== detected) throw new UserError(`Diese Datei enthält offenbar ${KIND_LABELS[detected]}, gewählt wurde ${KIND_LABELS[wanted]}. Bitte die passende Import-Karte verwenden.`);
}

function analyzeCsv(data: Buffer, wanted: ImportKind | null): Analysis {
  if (data.length > CSV_MAX_BYTES) throw new UserError("Die Datei ist größer als 5 MB.");
  const csv = parseCsv(data);
  const detected = csvKind(csv.header);
  mismatch(wanted, detected);
  const kind = wanted ?? detected;
  if (!kind) throw new UserError("Die Art der Daten ist nicht erkennbar. Die erste Zeile muss Spaltenüberschriften enthalten – am besten eine Vorlage verwenden.");
  // Fehler, die die ganze Datei betreffen (doppelte Spalten, keine Zuordnung möglich …)
  const fileErrors = kind === "EMPLOYEES"
    ? planEmployeeImport(csv, { employees: [], insurers: [], defaultFederalState: "HE", carryOverYear: 2000 }).fileErrors
    : planInsurerImport(csv, { insurers: [], today: todayIso() }).fileErrors;
  if (fileErrors.length) throw new UserError(fileErrors.join(" "));
  const match = kind === "EMPLOYEES" ? matchColumn : matchInsurerColumn;
  return { kind, ...rowsFromCsv(csv, match), notes: csv.encoding === "windows-1252" ? ["Datei als Windows-1252 („ANSI“) gelesen – bitte Umlaute kontrollieren."] : [], ocrUsed: false };
}

async function analyzePdf(data: Buffer, wanted: ImportKind | null): Promise<Analysis> {
  const doc = await extractPdf(data);
  const detected = detectKind(doc);
  const kind = wanted ?? detected;
  if (!kind) throw new UserError("In der Datei wurden keine Stammdaten oder Krankenkassendaten erkannt.");
  const result = kind === "EMPLOYEES" ? recognizeEmployee(doc) : recognizeInsurers(doc);
  if (!result.records.length) {
    throw new UserError(doc.ocrUsed
      ? "In dem Scan wurden keine Angaben erkannt. Bitte gerade und mit mindestens 300 dpi scannen – oder die Vorlage am Bildschirm ausfüllen."
      : "In der Datei wurden keine Angaben erkannt.");
  }
  const notes = [...result.notes];
  if (wanted && detected && wanted !== detected) notes.unshift(`Die Datei sieht eher nach ${KIND_LABELS[detected]} aus – bitte prüfen, ob die richtige Datei gewählt wurde.`);
  if (doc.ocrUsed) notes.push("Eingescanntes Dokument: Texterkennung (OCR) verwendet. Bitte alle Werte mit dem Original vergleichen.");
  return { kind, rows: rowsFromRecognition(result.records), notes, ignoredColumns: [], ocrUsed: doc.ocrUsed };
}

/** Datei einlesen und als Vorschau speichern. Ändert keine Stamm- oder Kassendaten. */
export async function createImportRun(actor: CurrentUser, file: { name: string; data: Buffer }, wanted: ImportKind | null, ip: string | null): Promise<string> {
  assertCan(actor, "data.import");
  if (wanted) assertCan(actor, ...importPermissions(wanted));
  const { data } = file;
  if (!data.length) throw new UserError("Die Datei ist leer.");
  if (data.length > PDF_MAX_BYTES) throw new UserError("Die Datei ist größer als 10 MB.");
  const isPdf = data.subarray(0, 1024).includes("%PDF-");
  if (!isPdf && data.subarray(0, 2).toString("latin1") === "PK") throw new UserError("Excel- oder Word-Dateien werden nicht gelesen. Bitte als CSV (Trennzeichen-getrennt) oder PDF speichern.");
  if (!isPdf && data.subarray(0, 4096).includes(0) && !(data[0] === 0xff || data[0] === 0xfe)) throw new UserError("Nur CSV- und PDF-Dateien können importiert werden.");
  let analysis: Analysis;
  try {
    analysis = isPdf ? await analyzePdf(data, wanted) : analyzeCsv(data, wanted);
  } catch (e) {
    if (e instanceof PdfError || e instanceof CsvError) throw new UserError(e.message);
    throw e;
  }
  assertCan(actor, ...importPermissions(analysis.kind));
  if (analysis.rows.length > MAX_IMPORT_ROWS) throw new UserError(`Höchstens ${MAX_IMPORT_ROWS} Zeilen je Import – bitte die Datei aufteilen.`);

  const filename = safeName(file.name);
  const sha256 = sha256Hex(data);
  const earlier = await prisma.importRun.findFirst({ where: { sha256, status: "APPLIED" }, orderBy: { approvedAt: "desc" } });
  if (earlier) analysis.notes.unshift(`Genau diese Datei wurde bereits am ${earlier.approvedAt!.toLocaleDateString("de-DE", { timeZone: "Europe/Berlin" })} von ${earlier.approvedByName} importiert.`);
  const draft: ImportDraft = {
    rows: analysis.rows, notes: analysis.notes, ignoredColumns: analysis.ignoredColumns,
    validFrom: `${todayIso().slice(0, 8)}01`, updateInsuredRates: false,
  };
  return prisma.$transaction(async (tx) => {
    const document = await storeDocument({ kind: "IMPORT_FILE", filename, mimeType: isPdf ? "application/pdf" : "text/csv", data, createdById: actor.id }, tx);
    const run = await tx.importRun.create({
      data: {
        kind: analysis.kind, format: isPdf ? "PDF" : "CSV", filename, sizeBytes: data.length, sha256, ocrUsed: analysis.ocrUsed,
        documentId: document.id, draftEnc: encryptString(JSON.stringify(draft)), createdById: actor.id, createdByName: actor.displayName,
      },
    });
    await audit({ userId: actor.id, username: actor.username, action: "IMPORT_UPLOADED", entityType: "ImportRun", entityId: run.id, summary: `${KIND_LABELS[analysis.kind]}: Datei „${filename}“ zum Import hochgeladen (${analysis.rows.length} Zeile(n))`, ipAddress: ip }, tx);
    return run.id;
  });
}

async function loadRun(actor: CurrentUser, id: string) {
  assertCan(actor, "data.import");
  const run = await prisma.importRun.findUnique({ where: { id }, include: { items: { orderBy: [{ line: "asc" }, { id: "asc" }] } } });
  if (!run) throw new UserError("Import nicht gefunden.");
  const kind = run.kind as ImportKind;
  assertCan(actor, ...importPermissions(kind));
  return { ...run, kind };
}

function openDraft(run: { status: string; draftEnc: string | null }): ImportDraft {
  if (run.status !== "PREVIEW" || !run.draftEnc) throw new UserError("Dieser Import ist bereits abgeschlossen.");
  return JSON.parse(decryptString(run.draftEnc)!) as ImportDraft;
}

export async function getImportView(actor: CurrentUser, id: string) {
  const run = await loadRun(actor, id);
  const { draftEnc: _draft, items, ...meta } = run;
  void _draft;
  if (run.status !== "PREVIEW") return { run: meta, items, preview: null };
  const draft = openDraft(run);
  const preview = run.kind === "EMPLOYEES"
    ? { kind: "EMPLOYEES" as const, draft, ...(await previewEmployeeImport(actor, draft)) }
    : { kind: "INSURERS" as const, draft, ...(await previewInsurerImport(actor, draft)) };
  return { run: meta, items, preview };
}
export type ImportView = Awaited<ReturnType<typeof getImportView>>;

export interface DraftChanges {
  rows: { line: number; values: Record<string, string>; include: boolean; confirmed: boolean }[];
  validFrom?: string;
  updateInsuredRates?: boolean;
}

/** Bearbeitete Werte und Auswahl der Vorschau speichern. */
export async function updateImportDraft(actor: CurrentUser, id: string, changes: DraftChanges) {
  const run = await loadRun(actor, id);
  const draft = openDraft(run);
  const allowed = new Set<string>((run.kind === "EMPLOYEES" ? EMPLOYEE_CSV_COLUMNS : INSURER_CSV_COLUMNS).map((c) => c.id));
  for (const change of changes.rows) {
    const row = draft.rows.find((r) => r.line === change.line);
    if (!row) continue;
    for (const [key, value] of Object.entries(change.values)) {
      if (!allowed.has(key)) continue;
      const v = String(value).trim().slice(0, 500);
      if (v) row.values[key] = v;
      else delete row.values[key];
    }
    row.include = !!change.include;
    row.confirmed = !!change.confirmed;
  }
  if (changes.validFrom !== undefined) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(changes.validFrom)) throw new UserError("„Gültig ab“: ungültiges Datum.");
    draft.validFrom = changes.validFrom;
  }
  if (changes.updateInsuredRates !== undefined) draft.updateInsuredRates = changes.updateInsuredRates;
  const res = await prisma.importRun.updateMany({ where: { id, status: "PREVIEW" }, data: { draftEnc: encryptString(JSON.stringify(draft)) } });
  if (res.count !== 1) throw new ConflictError();
}

export async function applyImport(actor: CurrentUser, id: string, fingerprint: string, ip: string | null) {
  const run = await loadRun(actor, id);
  const draft = openDraft(run);
  const finish = async (tx: Tx, items: AppliedItem[]) => {
    const count = (action: AppliedItem["action"]) => items.filter((i) => i.action === action).length;
    const employeeIds = [...new Set(items.filter((i) => i.entityType === "Employee" && i.entityId && (i.action === "CREATED" || i.action === "UPDATED")).map((i) => i.entityId!))];
    // verhindert doppelte Übernahme durch zweimaliges Absenden
    const res = await tx.importRun.updateMany({
      where: { id, status: "PREVIEW" },
      data: {
        status: "APPLIED", approvedById: actor.id, approvedByName: actor.displayName, approvedAt: new Date(), draftEnc: null, employeeIds,
        createdCount: count("CREATED"), updatedCount: count("UPDATED"), skippedCount: count("SKIPPED"), errorCount: count("ERROR"), notes: draft.notes,
      },
    });
    if (res.count !== 1) throw new ConflictError("Dieser Import wurde bereits übernommen.");
    await tx.importRunItem.createMany({ data: items.map((i) => ({ importRunId: id, entityType: i.entityType, entityId: i.entityId, line: i.line, label: i.label, action: i.action, changes: i.changes, messages: i.messages })) });
    // Fragebogen eines einzelnen Mitarbeiters gehört zu dessen Unterlagen
    if (run.kind === "EMPLOYEES" && run.documentId && employeeIds.length === 1) await tx.document.update({ where: { id: run.documentId }, data: { employeeId: employeeIds[0] } });
    await audit({ userId: actor.id, username: actor.username, action: "IMPORT_APPLIED", entityType: "ImportRun", entityId: id, summary: `Import „${run.filename}“ freigegeben: ${count("CREATED")} angelegt, ${count("UPDATED")} geändert, ${count("SKIPPED")} übersprungen, ${count("ERROR")} mit Fehlern`, ipAddress: ip }, tx);
  };
  if (run.kind === "EMPLOYEES") await applyEmployeeDraft(actor, draft, fingerprint, ip, finish);
  else await applyInsurerDraft(actor, draft, fingerprint, ip, finish);
}

export async function discardImport(actor: CurrentUser, id: string, ip: string | null) {
  const run = await loadRun(actor, id);
  openDraft(run);
  await prisma.$transaction(async (tx) => {
    const res = await tx.importRun.updateMany({ where: { id, status: "PREVIEW" }, data: { status: "DISCARDED", draftEnc: null } });
    if (res.count !== 1) throw new ConflictError();
    if (run.documentId) await tx.document.delete({ where: { id: run.documentId } });
    await audit({ userId: actor.id, username: actor.username, action: "IMPORT_DISCARDED", entityType: "ImportRun", entityId: id, summary: `Import „${run.filename}“ verworfen`, ipAddress: ip }, tx);
  });
}

export async function readImportFile(actor: CurrentUser, id: string, ip: string | null) {
  const run = await loadRun(actor, id);
  const file = run.documentId ? await readDocument(run.documentId) : null;
  if (!file) throw new UserError("Die Datei ist nicht mehr gespeichert.");
  await audit({ userId: actor.id, username: actor.username, action: "IMPORT_FILE_DOWNLOADED", entityType: "ImportRun", entityId: id, summary: `Importdatei „${run.filename}“ heruntergeladen`, ipAddress: ip });
  return file;
}

/** Gespeicherte Importdatei löschen (der Eintrag in der Historie bleibt). */
export async function deleteImportFile(actor: CurrentUser, id: string, ip: string | null) {
  const run = await loadRun(actor, id);
  if (actor.roleKey !== "ADMIN") throw new UserError("Nur Administratoren dürfen Importdateien löschen.");
  if (run.status === "PREVIEW") throw new UserError("Bitte den Import zuerst freigeben oder verwerfen.");
  if (!run.documentId) return;
  if ((await retentionBoundIds(run.employeeIds)).size) throw new UserError("Die Datei gehört zu Mitarbeitern mit aufbewahrungspflichtigen Abrechnungen und wird mit diesen aufbewahrt.");
  await prisma.$transaction(async (tx) => {
    await tx.document.delete({ where: { id: run.documentId! } });
    await audit({ userId: actor.id, username: actor.username, action: "IMPORT_FILE_DELETED", entityType: "ImportRun", entityId: id, summary: `Importdatei „${run.filename}“ gelöscht`, ipAddress: ip }, tx);
  });
}

export async function listImports(actor: CurrentUser) {
  assertCan(actor, "data.import");
  return prisma.importRun.findMany({
    orderBy: { createdAt: "desc" },
    take: 200,
    select: { id: true, kind: true, format: true, filename: true, status: true, createdAt: true, createdByName: true, approvedAt: true, approvedByName: true, createdCount: true, updatedCount: true, skippedCount: true, errorCount: true, ocrUsed: true },
  });
}
