import "server-only";
import { promises as fs } from "node:fs";
import { join } from "node:path";
import { prisma } from "@/lib/db";
import { env } from "@/lib/env";
import { verifyPassword } from "@/lib/auth/password";
import type { CurrentUser } from "@/lib/auth/guard";
import { audit } from "@/server/audit";
import { UserError } from "@/server/action";
import { createBackup, listBackups } from "@/server/backup/backup";
import { BUILTIN_PARAMETERS } from "@/lib/payroll/params";
import { eraseEmployees } from "./erase";
import { retentionInfo } from "./retention";
import { archivedIds } from "./archive";

export const RESET_PHRASE = "ALLE DATEN LÖSCHEN";
export const PURGE_PHRASE = "AUFBEWAHRUNGSDATEN LÖSCHEN";
const COMPANY_PLACEHOLDER = "Meine Firma (bitte Firmendaten erfassen)";

function assertAdmin(actor: CurrentUser) {
  if (actor.roleKey !== "ADMIN") throw new UserError("Nur Administratoren dürfen Daten endgültig löschen.");
}

/** Kritische Aktionen verlangen zusätzlich das eigene Passwort. */
export async function confirmPassword(actor: CurrentUser, password: string, ip: string | null) {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: actor.id }, select: { passwordHash: true } });
  if (!password || !user.passwordHash || !(await verifyPassword(user.passwordHash, password))) {
    await audit({ userId: actor.id, username: actor.username, action: "DELETE_CONFIRM_FAILED", entityType: "User", entityId: actor.id, summary: "Passwortbestätigung für eine Löschung fehlgeschlagen", ipAddress: ip });
    throw new UserError("Das Passwort ist falsch.", { password: "Falsches Passwort." });
  }
}

// ---------------------------------------------------------------------------
// Einzelner Mitarbeiter
// ---------------------------------------------------------------------------

export async function employeeDeletionPreview(actor: CurrentUser, id: string) {
  assertAdmin(actor);
  const e = await prisma.employee.findUnique({
    where: { id },
    select: {
      personnelNumber: true, firstName: true, lastName: true,
      payslips: { select: { status: true } },
      _count: { select: { documents: true, vacationEntries: true, employments: true } },
    },
  });
  if (!e) throw new UserError("Mitarbeiter nicht gefunden.");
  const retention = (await retentionInfo([id])).get(id);
  const importFiles = await prisma.importRun.count({ where: { employeeIds: { has: id }, documentId: { not: null } } });
  return {
    label: `${e.firstName} ${e.lastName} (${e.personnelNumber})`,
    drafts: e.payslips.filter((p) => p.status !== "FINALIZED" && p.status !== "CORRECTED").length,
    finalized: e.payslips.filter((p) => p.status === "FINALIZED" || p.status === "CORRECTED").length,
    documents: e._count.documents, vacationEntries: e._count.vacationEntries, employments: e._count.employments, importFiles,
    bound: !!retention?.bound, deletableFrom: retention?.bound ? retention.deletableFrom : null,
  };
}
export type EmployeeDeletionPreview = Awaited<ReturnType<typeof employeeDeletionPreview>>;

/** Vollständiges Löschen eines Mitarbeiters – nicht für aufbewahrungspflichtige Unterlagen. */
export async function deleteEmployeeCompletely(actor: CurrentUser, id: string, ip: string | null) {
  assertAdmin(actor);
  if (!(await prisma.employee.findUnique({ where: { id }, select: { id: true } }))) throw new UserError("Mitarbeiter nicht gefunden.");
  const retention = (await retentionInfo([id])).get(id);
  if (retention?.bound) {
    throw new UserError(`Es gibt ${retention.payslips} abgeschlossene Abrechnung(en) mit Aufbewahrungspflicht (normal löschbar ab ${retention.deletableFrom}). Bitte archivieren – oder unter Einstellungen → Datenlöschung & Aufbewahrung zuerst das Aufbewahrungsarchiv exportieren und dann bereinigen.`);
  }
  await prisma.$transaction(async (tx) => {
    const erased = await eraseEmployees(tx, [id]);
    await audit({ userId: actor.id, username: actor.username, action: "EMPLOYEE_DELETED", entityType: "Employee", entityId: id, summary: `Ein Mitarbeiter wurde vollständig gelöscht (${erased.payslips} Abrechnungen, ${erased.documents} Dokumente)`, ipAddress: ip }, tx);
  }, { timeout: 60_000 });
}

/** Gesonderte Bereinigung aufbewahrungspflichtiger Unterlagen nach Archiv-Export. */
export async function purgeArchivedEmployees(actor: CurrentUser, opts: { employeeIds: string[]; password: string; phrase: string; declaration: boolean }, ip: string | null) {
  assertAdmin(actor);
  const ids = [...new Set(opts.employeeIds)];
  if (!ids.length) throw new UserError("Bitte mindestens einen Mitarbeiter wählen.");
  if (opts.phrase !== PURGE_PHRASE) throw new UserError(`Bitte zur Bestätigung genau „${PURGE_PHRASE}“ eingeben.`);
  if (!opts.declaration) throw new UserError("Bitte bestätigen, dass das Archiv gespeichert ist und die Aufbewahrungspflicht darüber erfüllt wird.");
  await confirmPassword(actor, opts.password, ip);
  const covered = await archivedIds(ids);
  if (covered.size !== ids.length) throw new UserError("Für die Auswahl fehlt ein aktueller Archiv-Export (höchstens 24 Stunden alt und nach der letzten Änderung erstellt). Bitte zuerst das Aufbewahrungsarchiv herunterladen.");
  await prisma.$transaction(async (tx) => {
    const erased = await eraseEmployees(tx, ids);
    await audit({ userId: actor.id, username: actor.username, action: "RETENTION_PURGE", entityType: "ArchiveExport", summary: `Bereinigung nach Archivierung: ${ids.length} Mitarbeiter, ${erased.payslips} Abrechnungen gelöscht. Erklärung zur Aufbewahrung bestätigt.`, ipAddress: ip }, tx);
  }, { timeout: 60_000 });
}

// ---------------------------------------------------------------------------
// Krankenkasse
// ---------------------------------------------------------------------------

export async function insurerDeletionPreview(actor: CurrentUser, id: string) {
  assertAdmin(actor);
  const insurer = await prisma.healthInsurer.findUnique({
    where: { id },
    include: { rates: { select: { id: true } }, insured: { select: { employee: { select: { firstName: true, lastName: true, personnelNumber: true } } } } },
  });
  if (!insurer) throw new UserError("Krankenkasse nicht gefunden.");
  return {
    name: insurer.name,
    ratePeriods: insurer.rates.length,
    insured: insurer.insured.map((i) => `${i.employee.lastName}, ${i.employee.firstName} (${i.employee.personnelNumber})`),
  };
}

/**
 * Löscht eine Kasse samt Beitragssatz-Zeiträumen. Versicherte werden auf eine andere
 * Kasse umgestellt oder ohne Kasse weitergeführt. Abgeschlossene Abrechnungen behalten
 * ihre Momentaufnahme (Aufbewahrungspflicht).
 */
export async function deleteInsurer(actor: CurrentUser, id: string, opts: { reassignToId: string | null }, ip: string | null) {
  assertAdmin(actor);
  const insurer = await prisma.healthInsurer.findUnique({ where: { id } });
  if (!insurer) throw new UserError("Krankenkasse nicht gefunden.");
  const target = opts.reassignToId ? await prisma.healthInsurer.findUnique({ where: { id: opts.reassignToId } }) : null;
  if (opts.reassignToId && (!target || target.id === id)) throw new UserError("Bitte eine andere Krankenkasse wählen.");
  await prisma.$transaction(async (tx) => {
    const insured = await tx.employeeSocialInsurance.findMany({ where: { healthInsurerId: id }, select: { employeeId: true } });
    if (insured.length) {
      await tx.employeeSocialInsurance.updateMany({ where: { healthInsurerId: id }, data: target ? { healthInsurerId: target.id, kvAdditionalRate: target.additionalRate } : { healthInsurerId: null } });
      await tx.employee.updateMany({ where: { id: { in: insured.map((i) => i.employeeId) } }, data: { version: { increment: 1 } } });
    }
    // Importdateien, die ausschließlich diese Kasse betreffen
    const items = await tx.importRunItem.findMany({ where: { entityType: "HealthInsurer", entityId: id }, select: { importRunId: true } });
    for (const runId of new Set(items.map((i) => i.importRunId))) {
      const others = await tx.importRunItem.count({ where: { importRunId: runId, OR: [{ entityId: null }, { entityId: { not: id } }] } });
      const run = await tx.importRun.findUniqueOrThrow({ where: { id: runId } });
      if (!others && run.kind === "INSURERS") {
        await tx.importRun.update({ where: { id: runId }, data: { filename: "(gelöscht)" } });
        if (run.documentId) await tx.document.delete({ where: { id: run.documentId } });
      }
    }
    await tx.importRunItem.updateMany({ where: { entityType: "HealthInsurer", entityId: id }, data: { entityId: null, label: "Gelöschte Krankenkasse" } });
    await tx.auditLog.updateMany({ where: { entityType: "HealthInsurer", entityId: id }, data: { summary: "Eintrag zu gelöschter Krankenkasse (Inhalt entfernt)", details: {} } });
    await tx.healthInsurer.delete({ where: { id } });
    await audit({ userId: actor.id, username: actor.username, action: "INSURER_DELETED", entityType: "HealthInsurer", entityId: id, summary: `Eine Krankenkasse gelöscht (${insured.length} Versicherte ${target ? `auf ${target.name} umgestellt` : "ohne Kasse"})`, ipAddress: ip }, tx);
  });
}

// ---------------------------------------------------------------------------
// Komplettes Zurücksetzen
// ---------------------------------------------------------------------------

export async function resetPreview(actor: CurrentUser) {
  assertAdmin(actor);
  const retention = await retentionInfo();
  const bound = [...retention].filter(([, r]) => r.bound).map(([id]) => id);
  const [employees, payslips, insurers, documents, importRuns, vacationEntries, wageTypes, auditEntries, users, backups] = await Promise.all([
    prisma.employee.count(), prisma.payslip.count(), prisma.healthInsurer.count(), prisma.document.count(), prisma.importRun.count(),
    prisma.vacationEntry.count(), prisma.wageType.count({ where: { isSystem: false } }), prisma.auditLog.count(), prisma.user.count({ where: { id: { not: actor.id } } }),
    listBackups(env().BACKUP_DIR).then((l) => l.length),
  ]);
  const boundPayslips = bound.reduce((s, id) => s + retention.get(id)!.payslips, 0);
  const archived = await archivedIds(bound);
  return { employees, payslips, insurers, documents, importRuns, vacationEntries, wageTypes, auditEntries, otherUsers: users, backups, boundEmployees: bound.length, boundPayslips, boundArchived: archived.size === bound.length };
}
export type ResetPreview = Awaited<ReturnType<typeof resetPreview>>;

export interface ResetOptions {
  phrase: string;
  password: string;
  /** Auch aufbewahrungspflichtige Unterlagen (nur mit aktuellem Archiv und Erklärung) */
  includeRetentionBound: boolean;
  declaration: boolean;
  deleteUsers: boolean;
  deleteBackups: boolean;
  /** Vor dem Zurücksetzen ein verschlüsseltes Backup erstellen */
  createBackup: boolean;
}

async function removeBackupFiles(): Promise<number> {
  let removed = 0;
  for (const dir of [env().BACKUP_DIR, process.env.BACKUP_COPY_DIR]) {
    if (!dir) continue;
    const files = await fs.readdir(dir).catch(() => [] as string[]);
    for (const f of files.filter((x) => /^lohn_[\w-]+\.(dump\.enc|json)$/.test(x))) {
      await fs.rm(join(dir, f), { force: true });
      if (f.endsWith(".enc")) removed++;
    }
  }
  return removed;
}

export async function fullReset(actor: CurrentUser, opts: ResetOptions, ip: string | null) {
  assertAdmin(actor);
  if (opts.phrase !== RESET_PHRASE) throw new UserError(`Bitte zur Bestätigung genau „${RESET_PHRASE}“ eingeben.`, { phrase: "Text stimmt nicht überein." });
  await confirmPassword(actor, opts.password, ip);
  const all = (await prisma.employee.findMany({ select: { id: true } })).map((e) => e.id);
  const retention = await retentionInfo(all);
  const bound = all.filter((id) => retention.get(id)?.bound);
  if (opts.includeRetentionBound && bound.length) {
    if (!opts.declaration) throw new UserError("Bitte bestätigen, dass das Archiv gespeichert ist und die Aufbewahrungspflicht darüber erfüllt wird.");
    if ((await archivedIds(bound)).size !== bound.length) throw new UserError("Vor dem Löschen aufbewahrungspflichtiger Unterlagen muss ein aktueller Archiv-Export heruntergeladen werden (höchstens 24 Stunden alt).");
  }
  if (opts.createBackup && !opts.deleteBackups) {
    try {
      await createBackup({ databaseUrl: env().DATABASE_URL, backupDir: env().BACKUP_DIR, kind: "manual" });
    } catch {
      throw new UserError("Das Sicherungs-Backup konnte nicht erstellt werden – es wurde nichts gelöscht.");
    }
  }
  const keep = opts.includeRetentionBound ? [] : bound;
  const keepSet = new Set(keep);
  const counts = await prisma.$transaction(async (tx) => {
    const erased = await eraseEmployees(tx, all.filter((id) => !keepSet.has(id)));
    if (keep.length) {
      // Entwürfe sind nicht aufbewahrungspflichtig
      await tx.payslip.deleteMany({ where: { employeeId: { in: keep }, status: { in: ["DRAFT", "CALCULATED", "CHECKED"] } } });
      await tx.employee.updateMany({ where: { id: { in: keep } }, data: { status: "ARCHIVED", archivedAt: new Date(), email: null, phone: null, notes: null, version: { increment: 1 } } });
    }
    await tx.importRunItem.deleteMany({});
    await tx.importRun.deleteMany({});

    // Firma auf den Auslieferungszustand
    const companies = await tx.company.findMany({ orderBy: { createdAt: "asc" }, select: { id: true } });
    await tx.company.deleteMany({ where: { id: { in: companies.slice(1).map((c) => c.id) } } });
    const blank = { name: COMPANY_PLACEHOLDER, legalForm: null, managingDirector: null, street: null, zip: null, city: null, federalState: "HE", taxNumber: null, betriebsnummer: null, taxOffice: null, phone: null, email: null, logoDocumentId: null, ibanEnc: null, bic: null, bankName: null, u1Participation: true };
    if (companies[0]) await tx.company.update({ where: { id: companies[0].id }, data: blank });
    else await tx.company.create({ data: { name: COMPANY_PLACEHOLDER } });
    // Alle Dokumente, die nicht zu aufbewahrten Unterlagen gehören (auch Logos)
    const documents = await tx.document.deleteMany({ where: { payslip: null, OR: [{ employeeId: null }, { employeeId: { notIn: keep } }] } });

    const insurers = await tx.healthInsurer.deleteMany({ where: { insured: { none: {} } } });
    await tx.wageType.deleteMany({ where: { isSystem: false } });
    // Jahresparameter: eigene Versionen entfernen, ausgelieferte wieder aktivieren
    const builtinYears = Object.keys(BUILTIN_PARAMETERS).map(Number);
    await tx.legalParameterSet.deleteMany({ where: { payslips: { none: {} }, OR: [{ version: { gt: 1 } }, { year: { notIn: builtinYears } }] } });
    await tx.legalParameterSet.updateMany({ where: { year: { in: builtinYears }, version: { gt: 1 } }, data: { status: "SUPERSEDED" } });
    await tx.legalParameterSet.updateMany({ where: { year: { in: builtinYears }, version: 1 }, data: { status: "ACTIVE" } });

    await tx.auditLog.deleteMany({});
    await tx.loginAttempt.deleteMany({});
    await tx.userToken.deleteMany({});
    if (!opts.includeRetentionBound || !bound.length) await tx.archiveExport.deleteMany({});
    let users = 0;
    if (opts.deleteUsers) {
      // Benutzer, die in aufbewahrten Abrechnungen genannt sind, werden gesperrt statt gelöscht
      const referenced = { OR: [{ payslipsCreated: { some: {} } }, { payslipsChecked: { some: {} } }, { payslipsFinalized: { some: {} } }] };
      users = (await tx.user.deleteMany({ where: { id: { not: actor.id }, NOT: referenced } })).count;
      const blocked = await tx.user.findMany({ where: { id: { not: actor.id } }, select: { id: true } });
      await tx.user.updateMany({ where: { id: { in: blocked.map((u) => u.id) } }, data: { status: "DISABLED" } });
      await tx.session.deleteMany({ where: { userId: { in: blocked.map((u) => u.id) } } });
    }
    const summary = { mitarbeiter: all.length - keep.length, abrechnungen: erased.payslips, dokumente: erased.documents + documents.count, krankenkassen: insurers.count, benutzer: users, aufbewahrt: keep.length };
    await audit({ userId: actor.id, username: actor.username, action: "SYSTEM_RESET", entityType: "System", summary: `System zurückgesetzt: ${summary.mitarbeiter} Mitarbeiter, ${summary.abrechnungen} Abrechnungen, ${summary.dokumente} Dokumente gelöscht; ${summary.aufbewahrt} Mitarbeiter wegen Aufbewahrungspflicht behalten`, details: summary, ipAddress: ip }, tx);
    return summary;
  }, { timeout: 120_000, maxWait: 10_000 });
  const backupsRemoved = opts.deleteBackups ? await removeBackupFiles() : 0;
  return { ...counts, backups: backupsRemoved };
}
