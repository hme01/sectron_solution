import "server-only";
import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from "node:crypto";
import { Prisma } from "@/generated/prisma/client";
import { WITH_TRASH, prisma, type Tx } from "@/lib/db";
import { decryptBuffer, sha256Hex } from "@/lib/crypto";
import { assertCan, type CurrentUser } from "@/lib/auth/guard";
import type { PayrollResult } from "@/lib/payroll/engine/types";
import { createPackage, mergeBackup, previewRestore, readPackage, referencedFiles, type BackupPackage } from "@/lib/records/package";
import type { Payslip } from "@/lib/records/model";
import { validatePayslipTemplate } from "@/lib/pdf/payslip-template";
import { audit } from "@/server/audit";
import { getPayslipTemplate, writePayslipTemplate } from "@/server/settings";
import { UserError } from "@/server/action";
import { documentIdOf, documentPath, released, sealCompany, sealMaster } from "@/server/records/mapping";
import { changeRecords, readStore } from "@/server/records/store";
import { storeDocument } from "./documents";
import { payslipAmounts, recomputeYearTotals } from "./payroll";
import { todayIso } from "./periods";

/**
 * Sicherungspaket: alle Mitarbeiter, Abrechnungen, Dokumente und Importe in einer Datei – zum
 * Aufbewahren, für den Umzug und zum Ergänzen verlorener Datensätze. Beim Einlesen wird nur
 * ergänzt, was fehlt; Vorhandenes und abgeschlossene Abrechnungen bleiben unverändert.
 * (Der vollständige Datenbankstand liegt zusätzlich in den Backups.)
 */

// ---------------------------------------------------------------------------
// Verschlüsselung mit Passwort: LOHNPAKET1 | Salz (16) | IV (12) | Tag (16) | Chiffrat
// ---------------------------------------------------------------------------

const MAGIC = Buffer.from("LOHNPAKET1", "latin1");
export const PACKAGE_PASSWORD_MIN = 8;
export const PACKAGE_MAX_BYTES = 250 * 1024 * 1024;
const deriveKey = (password: string, salt: Buffer) => scryptSync(password.normalize("NFKC"), salt, 32, { N: 2 ** 15, r: 8, p: 1, maxmem: 128 * 1024 * 1024 });
export const isSealedPackage = (data: Buffer) => data.subarray(0, MAGIC.length).equals(MAGIC);
function seal(data: Uint8Array, password: string): Buffer {
  const salt = randomBytes(16), iv = randomBytes(12), cipher = createCipheriv("aes-256-gcm", deriveKey(password, salt), iv);
  const body = Buffer.concat([cipher.update(data), cipher.final()]);
  return Buffer.concat([MAGIC, salt, iv, cipher.getAuthTag(), body]);
}
function unseal(data: Buffer, password: string): Buffer {
  const at = MAGIC.length, salt = data.subarray(at, at + 16), iv = data.subarray(at + 16, at + 28), tag = data.subarray(at + 28, at + 44);
  try {
    const decipher = createDecipheriv("aes-256-gcm", deriveKey(password, salt), iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(data.subarray(at + 44)), decipher.final()]);
  } catch {
    throw new UserError("Das Passwort ist falsch oder die Datei ist beschädigt.", { password: "Bitte prüfen." });
  }
}

// ---------------------------------------------------------------------------
// Erstellen
// ---------------------------------------------------------------------------

export async function createSystemPackage(actor: CurrentUser, password: string, ip: string | null): Promise<{ data: Buffer; filename: string }> {
  assertCan(actor, "backups.manage", "data.export");
  if (password && password.length < PACKAGE_PASSWORD_MIN) throw new UserError(`Das Passwort braucht mindestens ${PACKAGE_PASSWORD_MIN} Zeichen.`, { password: "Zu kurz." });
  const store = await readStore({ payslips: "full", importRows: true, history: {} });
  const files: Record<string, Uint8Array> = {};
  const content = async (id: string) => {
    const d = await prisma.document.findUnique({ where: { id, ...WITH_TRASH }, select: { data: true, encrypted: true, filename: true, mimeType: true } });
    return d && { ...d, data: d.encrypted ? decryptBuffer(Buffer.from(d.data)) : Buffer.from(d.data) };
  };
  for (const path of referencedFiles(store)) {
    const id = documentIdOf(path), file = id ? await content(id) : null;
    if (file) files[path] = file.data;
  }
  // Abrechnungen: archivierte PDFs mit lesbarem Namen
  for (const p of store.payslips) {
    const file = p.pdfFile ? await content(p.pdfFile) : null;
    const path = file && `Abrechnungen/${p.year}/${documentPath("Dokumente", p.id, file.filename).slice("Dokumente/".length)}`;
    p.pdfFile = path;
    if (file && path) files[path] = file.data;
  }
  for (const d of await prisma.document.findMany({ where: { kind: "COMPANY_LOGO" }, select: { id: true, mimeType: true } })) {
    const file = await content(d.id);
    if (file) store.logos[d.id] = `data:${d.mimeType};base64,${file.data.toString("base64")}`;
  }
  store.template = await getPayslipTemplate();
  store.savedAt = new Date().toISOString();
  const zip = createPackage(store, files), data = password ? seal(zip, password) : Buffer.from(zip);
  await audit({ userId: actor.id, username: actor.username, action: "PACKAGE_CREATED", entityType: "Backup", summary: `Sicherungspaket erstellt (${store.employees.length} Mitarbeiter, ${store.payslips.length} Abrechnungen${password ? ", mit Passwort" : ""})`, details: { sha256: sha256Hex(data) }, ipAddress: ip });
  return { data, filename: `Sectron-Lohn Sicherungspaket ${todayIso()}.${password ? "lohnpaket" : "zip"}` };
}

// ---------------------------------------------------------------------------
// Vorschau und Übernahme
// ---------------------------------------------------------------------------

function open(data: Buffer, password: string): BackupPackage {
  if (!isSealedPackage(data)) return readPackage(data);
  if (!password) throw new UserError("Dieses Sicherungspaket ist mit einem Passwort geschützt.", { password: "Bitte das Passwort eingeben." });
  return readPackage(unseal(data, password));
}

export async function previewPackage(actor: CurrentUser, data: Buffer, password: string) {
  assertCan(actor, "backups.manage");
  const pkg = open(data, password), current = await readStore();
  // Probelauf ohne Speichern: Was würde ergänzt?
  const { added, notes } = mergeBackup(structuredClone(current), structuredClone(pkg.store), { user: actor.displayName, source: "SYSTEM" });
  return { ...previewRestore(current, pkg.store), files: Object.keys(pkg.files).length, onlyData: !pkg.manifest, added, notes };
}
export type PackagePreview = Awaited<ReturnType<typeof previewPackage>>;

export async function restorePackage(actor: CurrentUser, data: Buffer, password: string, ip: string | null): Promise<{ added: Record<string, number>; notes: string[] }> {
  assertCan(actor, "backups.manage");
  const pkg = open(data, password);
  const files = new Map<string, { data: Buffer; name: string; mime: string }>();
  return changeRecords(actor, (store, meta) => {
    const had = new Set([...store.documents, ...store.imports].map((x) => x.id));
    const r = mergeBackup(store, pkg.store, { ...meta, source: "SYSTEM" });
    let missing = 0;
    store.documents = store.documents.filter((d) => {
      if (had.has(d.id)) return true;
      const file = pkg.files[d.file];
      if (!file) { missing++; r.added.Dokumente!--; return false; }
      files.set(d.id, { data: Buffer.from(file), name: d.name, mime: d.mime });
      return true;
    });
    if (missing) r.notes.push(`${missing} Dokument${missing === 1 ? "" : "e"} ohne Datei im Paket ausgelassen.`);
    const documents = new Set(store.documents.map((d) => d.id));
    for (const run of store.imports) {
      if (had.has(run.id)) continue;
      if (run.documentId && !documents.has(run.documentId)) run.documentId = null;
      const id = documentIdOf(run.file), file = run.file ? pkg.files[run.file] : undefined;
      if (id && file) files.set(id, { data: Buffer.from(file), name: run.fileName, mime: "application/octet-stream" });
      else run.file = null;
    }
    return r;
  }, {
    trusted: true, importRows: true, files,
    after: async (tx, { before, after, result }) => {
      const known = new Set(before.payslips.map((p) => p.id)), list = after.payslips.filter((p) => !known.has(p.id));
      await restorePayslips(tx, actor, pkg, list);
      const logo = !before.company && pkg.store.company?.logoId;
      if (logo && await restoreLogo(tx, pkg, logo)) await tx.company.updateMany({ data: { logoDocumentId: logo } });
      if (!before.company && pkg.store.template && !await getPayslipTemplate(tx)) await writePayslipTemplate(tx, validatePayslipTemplate(pkg.store.template).template, actor.id);
      await audit({ userId: actor.id, username: actor.username, action: "PACKAGE_RESTORED", entityType: "Backup", summary: `Sicherungspaket eingelesen: ${Object.entries(result.added).filter(([, n]) => n).map(([k, n]) => `${n} ${k}`).join(", ") || "nichts zu ergänzen"}`, ipAddress: ip }, tx);
    },
  });
}

async function restoreLogo(tx: Tx, pkg: BackupPackage, id: string): Promise<boolean> {
  if (await tx.document.findUnique({ where: { id, ...WITH_TRASH }, select: { id: true } })) return true;
  const m = /^data:(image\/(?:png|jpeg|svg\+xml|webp));base64,([A-Za-z0-9+/=]+)$/.exec(pkg.store.logos[id] ?? "");
  if (!m) return false;
  await storeDocument({ id, kind: "COMPANY_LOGO", filename: `logo.${m[1] === "image/png" ? "png" : m[1] === "image/jpeg" ? "jpg" : m[1] === "image/webp" ? "webp" : "svg"}`, mimeType: m[1]!, data: Buffer.from(m[2]!, "base64") }, tx);
  return true;
}

const STATUS = { ABGESCHLOSSEN: "FINALIZED", KORRIGIERT: "CORRECTED" } as const;
/** Abrechnungen mit Rechenweg, Momentaufnahmen und PDF unverändert zurückholen */
async function restorePayslips(tx: Tx, actor: CurrentUser, pkg: BackupPackage, list: Payslip[]): Promise<void> {
  const json = (v: unknown) => (v ? (v as Prisma.InputJsonValue) : Prisma.DbNull);
  const totals = new Set<string>(), done = new Set<string>();
  for (const p of [...list].sort((a, b) => a.version - b.version)) {
    const employeeId = p.employeeId;
    if (!(await tx.employee.findUnique({ where: { id: employeeId, ...WITH_TRASH }, select: { id: true } }))) {
      // Personalakte war schon in der Sicherung gelöscht: Platzhalter, die Angaben stehen in der Abrechnung
      const who = p.master?.employee;
      await tx.employee.create({ data: { id: employeeId, personnelNumber: released(who?.personnelNumber ?? "0", employeeId), firstName: who?.firstName ?? "", lastName: who?.lastName ?? "", status: "ARCHIVED", erasedAt: new Date(), createdById: actor.id } });
    }
    const result = p.result as PayrollResult | null | undefined, pdf = p.pdfFile ? pkg.files[p.pdfFile] : undefined, final = p.status !== "ENTWURF";
    const intact = pdf && (!p.pdfSha256 || sha256Hex(Buffer.from(pdf)) === p.pdfSha256);
    if (p.company?.logoDocumentId) await restoreLogo(tx, pkg, p.company.logoDocumentId);
    const doc = final && intact ? await storeDocument({ kind: "PAYSLIP_PDF", filename: `Lohnabrechnung_${p.year}-${String(p.month).padStart(2, "0")}_${p.master?.employee.personnelNumber ?? ""}_v${p.version}.pdf`, mimeType: "application/pdf", data: Buffer.from(pdf), employeeId, createdById: actor.id }, tx) : null;
    await tx.payslip.create({
      data: {
        id: p.id, employeeId, year: p.year, month: p.month, version: p.version, status: final ? STATUS[p.status as keyof typeof STATUS] : result ? "CALCULATED" : "DRAFT",
        supersedesId: p.supersedesId && done.has(p.supersedesId) ? p.supersedesId : null, correctionReason: p.correctionReason ?? null, input: p.input as unknown as Prisma.InputJsonValue, result: json(result),
        masterDataSnapshot: json(p.master && sealMaster(p.master)), companySnapshot: json(p.company && sealCompany(p.company)), engineVersion: p.engineVersion ?? null, parameterSnapshot: json(p.parameters), ...(result ? payslipAmounts(result) : {}), createdById: actor.id,
        calculatedAt: p.calculatedAt ? new Date(p.calculatedAt) : null, finalizedAt: p.finalizedAt ? new Date(p.finalizedAt) : null, finalizedById: final ? actor.id : null, pdfDocumentId: doc?.id ?? null, pdfSha256: doc?.sha256 ?? null,
      },
    });
    if (result) await tx.payslipItem.createMany({ data: result.lines.map((l, i) => ({ payslipId: p.id, code: l.code, name: l.name, unit: l.unit, quantity: l.quantity, rate: l.rate, percent: l.percent, amount: l.amount, taxTreatment: l.taxTreatment ?? "LAUFEND", svTreatment: l.svTreatment ?? "LAUFEND", isAutomatic: l.isAutomatic, sortOrder: i })) });
    done.add(p.id);
    if (p.status === "ABGESCHLOSSEN") totals.add(`${employeeId}|${p.year}`);
  }
  for (const key of totals) {
    const [id, year] = key.split("|");
    await recomputeYearTotals(tx, id!, Number(year));
  }
}
