import "server-only";
import { WITH_TRASH, prisma } from "@/lib/db";
import { decryptString, sha256Hex } from "@/lib/crypto";
import type { CurrentUser } from "@/lib/auth/guard";
import { audit } from "@/server/audit";
import { UserError } from "@/server/action";
import { encryptedZip, type ZipEntry } from "@/lib/archive/zip-aes";
import { toCsv } from "@/lib/import/csv";
import { buildLohnkonto, employeeRecord } from "./employee-reports";
import { getCompanyView } from "./company";
import { readDocument } from "./documents";
import { retentionInfo } from "./retention";

/** So lange gilt ein Archiv-Export als Voraussetzung für die Bereinigung. */
export const ARCHIVE_VALID_HOURS = 24;
export const ARCHIVE_PASSWORD_MIN = 12;

const safe = (s: string) => s.normalize("NFC").replace(/[^\p{L}\p{N}._-]+/gu, "_").slice(0, 60);
const json = (value: unknown) => Buffer.from(JSON.stringify(value, (k, v) => (typeof v === "bigint" ? String(v) : v), 2), "utf8");

/** Verschlüsselte Felder in Momentaufnahmen lesbar ablegen (das Archiv selbst ist verschlüsselt). */
function decryptSnapshot(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(decryptSnapshot);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([k, v]) => (k.endsWith("Enc") && typeof v === "string" ? [k.slice(0, -3), decryptString(v)] : [k, decryptSnapshot(v)])));
}

async function employeeEntries(id: string): Promise<{ entries: ZipEntry[]; payslips: number; row: (string | number)[] }> {
  const e = await prisma.employee.findUniqueOrThrow({
    where: { id, ...WITH_TRASH },
    include: { payslips: { where: { trashId: null }, orderBy: [{ year: "asc" }, { month: "asc" }, { version: "asc" }] }, documents: { select: { id: true, kind: true } } },
  });
  const dir = `Mitarbeiter/${safe(e.personnelNumber)}_${safe(e.lastName)}_${safe(e.firstName)}`;
  const entries: ZipEntry[] = [{ name: `${dir}/Personalakte.json`, data: json((await employeeRecord(id)).data) }];
  for (const p of e.payslips) {
    const base = `${dir}/Abrechnungen/${p.year}-${String(p.month).padStart(2, "0")}_v${p.version}_${p.status}`;
    entries.push({
      name: `${base}.json`,
      data: json({ jahr: p.year, monat: p.month, version: p.version, status: p.status, abgeschlossenAm: p.finalizedAt, korrekturgrund: p.correctionReason, eingaben: p.input, ergebnis: p.result, jahresparameter: p.parameterSnapshot, stammdaten: decryptSnapshot(p.masterDataSnapshot), firma: decryptSnapshot(p.companySnapshot), rechenkern: p.engineVersion, pdfPruefsumme: p.pdfSha256 }),
    });
    if (p.pdfDocumentId) {
      const pdf = await readDocument(p.pdfDocumentId);
      if (pdf) entries.push({ name: `${base}.pdf`, data: pdf.data });
    }
  }
  for (const year of [...new Set(e.payslips.filter((p) => p.status === "FINALIZED").map((p) => p.year))]) {
    entries.push({ name: `${dir}/Lohnkonto_${year}.pdf`, data: (await buildLohnkonto(id, year)).pdf });
  }
  for (const d of e.documents.filter((x) => x.kind !== "PAYSLIP_PDF")) {
    const doc = await readDocument(d.id);
    if (doc) entries.push({ name: `${dir}/Unterlagen/${safe(d.id.slice(-6))}_${safe(doc.filename)}`, data: doc.data });
  }
  const iso = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : "");
  return { entries, payslips: e.payslips.length, row: [e.personnelNumber, e.lastName, e.firstName, iso(e.birthDate), iso(e.entryDate), iso(e.exitDate), e.payslips.length] };
}

/**
 * Vollständiges, passwortgeschütztes Aufbewahrungsarchiv (ZIP, AES-256) der gewählten
 * Mitarbeiter – ohne Auswahl alle mit abgeschlossenen Abrechnungen.
 */
export async function createRetentionArchive(actor: CurrentUser, opts: { password: string; employeeIds?: string[] }, ip: string | null) {
  if (actor.roleKey !== "ADMIN") throw new UserError("Nur Administratoren dürfen das Aufbewahrungsarchiv erstellen.");
  if (opts.password.length < ARCHIVE_PASSWORD_MIN) throw new UserError(`Das Archiv-Passwort braucht mindestens ${ARCHIVE_PASSWORD_MIN} Zeichen.`);
  const ids = opts.employeeIds?.length ? opts.employeeIds : [...(await retentionInfo()).keys()];
  if (!ids.length) throw new UserError("Es gibt keine abgeschlossenen Abrechnungen zu archivieren.");
  const createdAt = new Date();
  const entries: ZipEntry[] = [];
  const index: (string | number)[][] = [["Personalnummer", "Nachname", "Vorname", "Geburtsdatum", "Eintritt", "Austritt", "Abrechnungen"]];
  let payslips = 0;
  for (const id of ids) {
    const part = await employeeEntries(id);
    entries.push(...part.entries);
    index.push(part.row);
    payslips += part.payslips;
  }
  const company = await getCompanyView();
  const { ibanEnc: _enc, ...companyData } = company;
  void _enc;
  entries.push({ name: "Firma.json", data: json(companyData) });
  entries.push({ name: "Verzeichnis.csv", data: Buffer.from(toCsv(index), "utf8") });
  entries.push({
    name: "LIESMICH.txt",
    data: Buffer.from(
      `Aufbewahrungsarchiv – ${company.name}\r\nErstellt am ${createdAt.toISOString()} von ${actor.displayName}\r\n\r\n` +
      `Inhalt je Mitarbeiter: Personalakte (JSON), alle Abrechnungen (JSON mit Rechenweg und Momentaufnahmen, PDF soweit abgeschlossen), Lohnkonten (PDF).\r\n` +
      `pruefsummen.sha256 enthält die SHA-256-Prüfsumme jeder Datei.\r\n\r\n` +
      `Aufbewahrung: Das Archiv muss bis zum Ablauf der gesetzlichen Fristen lesbar und unverändert aufbewahrt werden. Ohne das Passwort ist es nicht zu öffnen.\r\n`,
      "utf8",
    ),
  });
  entries.push({ name: "pruefsummen.sha256", data: Buffer.from(entries.map((e) => `${sha256Hex(e.data)}  ${e.name}`).join("\n") + "\n", "utf8") });
  const zip = encryptedZip(entries, opts.password, createdAt);
  const record = await prisma.archiveExport.create({ data: { createdAt, createdById: actor.id, createdByName: actor.displayName, sha256: sha256Hex(zip), sizeBytes: zip.length, employeeIds: ids, payslipCount: payslips } });
  await audit({ userId: actor.id, username: actor.username, action: "RETENTION_ARCHIVE", entityType: "ArchiveExport", entityId: record.id, summary: `Aufbewahrungsarchiv erstellt (${ids.length} Mitarbeiter, ${payslips} Abrechnungen)`, details: { sha256: record.sha256 }, ipAddress: ip });
  return { zip, filename: `Sectron-Lohn_Archiv_${createdAt.toISOString().slice(0, 10)}.zip`, employees: ids.length, payslips };
}

/**
 * Welche der Mitarbeiter sind durch einen frischen Archiv-Export abgedeckt? Abrechnungen,
 * die nach dem Export geändert wurden, heben die Abdeckung auf.
 */
export async function archivedIds(ids: string[], now = new Date()): Promise<Set<string>> {
  if (!ids.length) return new Set();
  const exports = await prisma.archiveExport.findMany({ where: { createdAt: { gte: new Date(now.getTime() - ARCHIVE_VALID_HOURS * 3600_000) }, employeeIds: { hasSome: ids } } });
  const changed = await prisma.payslip.groupBy({ by: ["employeeId"], where: { employeeId: { in: ids } }, _max: { updatedAt: true } });
  return new Set(ids.filter((id) => {
    const last = changed.find((c) => c.employeeId === id)?._max.updatedAt;
    return exports.some((x) => x.employeeIds.includes(id) && (!last || last <= x.createdAt));
  }));
}
