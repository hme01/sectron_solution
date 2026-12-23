/**
 * Löschen einzelner Mitarbeiter und Krankenkassen, Aufbewahrungsarchiv, Bereinigung und
 * vollständiges Zurücksetzen – einschließlich Datenbankintegrität danach.
 */
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { UserError } from "@/server/action";
import { calculatePayslip, checkPayslip, createDraft, finalizePayslip } from "@/server/services/payroll";
import { applyImport, createImportRun, discardImport, getImportView } from "@/server/services/imports";
import { createRetentionArchive } from "@/server/services/archive";
import {
  deleteEmployeeCompletely, deleteInsurer, employeeDeletionPreview, fullReset, insurerDeletionPreview, purgeArchivedEmployees, resetPreview, type ResetOptions,
} from "@/server/services/deletion";
import { createMinijobEmployee, createTestUser, TEST_PASSWORD } from "../helpers/fixtures";

// Backup-Dateien nie im Projektverzeichnis anfassen
const backupDir = mkdtempSync(join(tmpdir(), "lohn-backups-"));
process.env.BACKUP_DIR = backupDir;
afterAll(() => rmSync(backupDir, { recursive: true, force: true }));

const ARCHIVE_PASSWORD = "Archiv-Passwort-2026!";
const lock = async (id: string) => (await prisma.payslip.findUniqueOrThrow({ where: { id } })).lockVersion;

async function finalized(admin: Awaited<ReturnType<typeof createTestUser>>, employeeId: string, month = 3) {
  const id = await createDraft(admin.user, employeeId, 2026, month, null);
  await calculatePayslip(admin.user, id, await lock(id), { time: { regularHours: 36 }, manualItems: [] }, null);
  await checkPayslip(admin.user, id, await lock(id), true, null);
  await finalizePayslip(admin.user, id, await lock(id), null);
  return id;
}

/** Alle Tabellen als Text durchsuchen – findet auch Reste in JSON-Spalten. */
async function tablesContaining(needle: string): Promise<string[]> {
  const tables = await prisma.$queryRaw<{ tablename: string }[]>`SELECT tablename FROM pg_tables WHERE schemaname = 'public'`;
  const hits: string[] = [];
  for (const { tablename } of tables) {
    const rows = await prisma.$queryRawUnsafe<{ n: bigint }[]>(`SELECT count(*) AS n FROM "${tablename}" t WHERE t::text ILIKE $1`, `%${needle}%`);
    if (Number(rows[0]!.n)) hits.push(tablename);
  }
  return hits;
}

describe("Einzelnen Mitarbeiter löschen", () => {
  it("entfernt Stammdaten, Entwürfe, Urlaub, Importdatei und jeden Namensrest – ohne Datenbankfehler", async () => {
    const admin = await createTestUser("ADMIN");
    const id = await createMinijobEmployee(admin.user, { firstName: "Zacharias", lastName: "Loeschmichbitte" });
    const e = await prisma.employee.findUniqueOrThrow({ where: { id } });
    await createDraft(admin.user, id, 2026, 3, null);
    await prisma.vacationEntry.create({ data: { employeeId: id, type: "URLAUB", year: 2026, startDate: new Date("2026-04-07"), endDate: new Date("2026-04-08"), days: 2, createdById: admin.user.id } });
    // Import, der nur diese Person ändert
    const run = await createImportRun(admin.user, { name: "Aenderung_Loeschmichbitte.csv", data: Buffer.from(`Personalnummer;Nachname;Straße\n${e.personnelNumber};Loeschmichbitte;Neue Gasse 5\n`) }, "EMPLOYEES", null);
    const view = await getImportView(admin.user, run);
    await applyImport(admin.user, run, view.preview!.fingerprint, null);
    // offene Vorschau, die die Person nennt
    const open = await createImportRun(admin.user, { name: "offen.csv", data: Buffer.from(`Personalnummer;Nachname;Ort\n${e.personnelNumber};Loeschmichbitte;Kassel\n`) }, "EMPLOYEES", null);
    const documentId = (await prisma.importRun.findUniqueOrThrow({ where: { id: run } })).documentId!;
    // früher verworfener Import, dessen Dateiname die Person nennt
    const discarded = await createImportRun(admin.user, { name: "Fragebogen_Loeschmichbitte.csv", data: Buffer.from("Vorname;Nachname\nAndere;Person\n") }, "EMPLOYEES", null);
    await discardImport(admin.user, discarded, null);

    const hr = await createTestUser("HR");
    await expect(deleteEmployeeCompletely(hr.user, id, null)).rejects.toThrow(/Administratoren/);
    const preview = await employeeDeletionPreview(admin.user, id);
    expect(preview).toMatchObject({ drafts: 1, finalized: 0, vacationEntries: 1, importFiles: 1, bound: false });

    await deleteEmployeeCompletely(admin.user, id, null);

    expect(await prisma.employee.findUnique({ where: { id } })).toBeNull();
    for (const count of [
      prisma.payslip.count({ where: { employeeId: id } }), prisma.employeeTaxData.count({ where: { employeeId: id } }),
      prisma.employeeSocialInsurance.count({ where: { employeeId: id } }), prisma.employeeBankAccount.count({ where: { employeeId: id } }),
      prisma.employment.count({ where: { employeeId: id } }), prisma.vacationEntry.count({ where: { employeeId: id } }),
      prisma.document.count({ where: { OR: [{ employeeId: id }, { id: documentId }] } }),
    ]) expect(await count).toBe(0);
    expect((await prisma.importRun.findUniqueOrThrow({ where: { id: run } })).filename).toBe("(gelöscht)");
    expect((await prisma.importRun.findUniqueOrThrow({ where: { id: open } })).status).toBe("DISCARDED");
    expect(await tablesContaining("Loeschmichbitte")).toEqual([]);
    expect(await tablesContaining("Zacharias")).toEqual([]);
    expect(await tablesContaining(e.personnelNumber)).toEqual([]);
    expect(await prisma.auditLog.count({ where: { action: "EMPLOYEE_DELETED", entityId: id } })).toBe(1);
  });

  it("abgeschlossene Abrechnungen können nicht mit der normalen Löschfunktion vernichtet werden", async () => {
    const admin = await createTestUser("ADMIN");
    const id = await createMinijobEmployee(admin.user);
    const payslip = await finalized(admin, id);
    const preview = await employeeDeletionPreview(admin.user, id);
    expect(preview).toMatchObject({ bound: true, finalized: 1, deletableFrom: 2037 });
    await expect(deleteEmployeeCompletely(admin.user, id, null)).rejects.toThrow(/Aufbewahrungspflicht/);
    expect(await prisma.payslip.findUnique({ where: { id: payslip } })).not.toBeNull();
  });
});

describe("Aufbewahrungsarchiv und Bereinigung", () => {
  const sevenZip = spawnSync("7z", ["i"]).status === 0;

  it("Bereinigung nur mit Archiv, Erklärung, Bestätigungstext und Passwort", async () => {
    const admin = await createTestUser("ADMIN");
    const id = await createMinijobEmployee(admin.user, { lastName: "Archivfall" });
    await finalized(admin, id);
    const opts = { employeeIds: [id], password: TEST_PASSWORD, phrase: "AUFBEWAHRUNGSDATEN LÖSCHEN", declaration: true };

    await expect(purgeArchivedEmployees(admin.user, opts, null)).rejects.toThrow(/Archiv/);
    await expect(createRetentionArchive(admin.user, { password: "kurz" }, null)).rejects.toThrow(/mindestens/);
    const archive = await createRetentionArchive(admin.user, { password: ARCHIVE_PASSWORD, employeeIds: [id] }, null);
    expect(archive).toMatchObject({ employees: 1, payslips: 1 });
    expect(archive.zip.subarray(0, 2).toString()).toBe("PK");
    // Inhalt ist verschlüsselt
    expect(archive.zip.includes("Archivfall")).toBe(true); // Dateinamen sind sichtbar
    expect(archive.zip.includes("DE02120300000000202051")).toBe(false);

    if (sevenZip) {
      const dir = mkdtempSync(join(tmpdir(), "lohn-archiv-"));
      try {
        writeFileSync(join(dir, "a.zip"), archive.zip);
        expect(spawnSync("7z", ["t", "-pfalsches-Passwort", join(dir, "a.zip")]).status).not.toBe(0);
        execFileSync("7z", ["x", `-p${ARCHIVE_PASSWORD}`, `-o${join(dir, "out")}`, join(dir, "a.zip")]);
        const employeeDir = join(dir, "out", "Mitarbeiter", readdirSync(join(dir, "out", "Mitarbeiter"))[0]!);
        expect(readdirSync(join(employeeDir, "Abrechnungen")).map((f) => f.split(".").pop()).sort()).toEqual(["json", "pdf"]);
        expect(readFileSync(join(employeeDir, "Personalakte.json"), "utf8")).toContain("DE02120300000000202051");
        expect(readdirSync(join(dir, "out"))).toEqual(expect.arrayContaining(["LIESMICH.txt", "pruefsummen.sha256", "Firma.json", "Verzeichnis.csv"]));
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    }

    await expect(purgeArchivedEmployees(admin.user, { ...opts, phrase: "löschen" }, null)).rejects.toThrow(/AUFBEWAHRUNGSDATEN/);
    await expect(purgeArchivedEmployees(admin.user, { ...opts, declaration: false }, null)).rejects.toThrow(/bestätigen/);
    await expect(purgeArchivedEmployees(admin.user, { ...opts, password: "falsch" }, null)).rejects.toThrow(/Passwort/);
    expect(await prisma.employee.findUnique({ where: { id } })).not.toBeNull();

    await purgeArchivedEmployees(admin.user, opts, null);
    expect(await prisma.employee.findUnique({ where: { id } })).toBeNull();
    expect(await prisma.payslip.count({ where: { employeeId: id } })).toBe(0);
    expect(await tablesContaining("Archivfall")).toEqual([]);
    expect(await prisma.archiveExport.count({ where: { employeeIds: { has: id } } })).toBe(1);
  }, 120_000);

  it("eine Änderung nach dem Export hebt die Abdeckung auf", async () => {
    const admin = await createTestUser("ADMIN");
    const id = await createMinijobEmployee(admin.user);
    await finalized(admin, id);
    await createRetentionArchive(admin.user, { password: ARCHIVE_PASSWORD, employeeIds: [id] }, null);
    await finalized(admin, id, 4);
    await expect(purgeArchivedEmployees(admin.user, { employeeIds: [id], password: TEST_PASSWORD, phrase: "AUFBEWAHRUNGSDATEN LÖSCHEN", declaration: true }, null)).rejects.toThrow(/Archiv/);
  }, 120_000);
});

describe("Einzelne Krankenkasse löschen", () => {
  it("stellt Versicherte um, entfernt Beitragssätze und anonymisiert die Importhistorie", async () => {
    const admin = await createTestUser("ADMIN");
    const run = await createImportRun(admin.user, { name: "kasse.csv", data: Buffer.from("Krankenkasse;Zusatzbeitrag;Umlage U1;Umlage U2;Gültig ab\nWegdamit Kasse;2,7;1,5;0,2;01.01.2026\n") }, "INSURERS", null);
    await applyImport(admin.user, run, (await getImportView(admin.user, run)).preview!.fingerprint, null);
    const insurer = await prisma.healthInsurer.findUniqueOrThrow({ where: { name: "Wegdamit Kasse" }, include: { rates: true } });
    expect(insurer.rates).toHaveLength(1);
    const target = await prisma.healthInsurer.create({ data: { name: "Ersatzkasse Ziel", additionalRate: 1.9 } });
    const emp = await createMinijobEmployee(admin.user, { healthInsurerId: insurer.id });

    expect(await insurerDeletionPreview(admin.user, insurer.id)).toMatchObject({ ratePeriods: 1, insured: [expect.stringContaining("Test")] });
    const payroll = await createTestUser("PAYROLL");
    await expect(deleteInsurer(payroll.user, insurer.id, { reassignToId: null }, null)).rejects.toThrow(/Administratoren/);
    await expect(deleteInsurer(admin.user, insurer.id, { reassignToId: insurer.id }, null)).rejects.toBeInstanceOf(UserError);

    await deleteInsurer(admin.user, insurer.id, { reassignToId: target.id }, null);
    expect(await prisma.healthInsurer.findUnique({ where: { id: insurer.id } })).toBeNull();
    expect(await prisma.healthInsurerRate.count({ where: { healthInsurerId: insurer.id } })).toBe(0);
    const sv = await prisma.employeeSocialInsurance.findUniqueOrThrow({ where: { employeeId: emp } });
    expect(sv.healthInsurerId).toBe(target.id);
    expect(Number(sv.kvAdditionalRate)).toBe(1.9);
    expect((await prisma.importRun.findUniqueOrThrow({ where: { id: run } })).documentId).toBeNull();
    expect(await tablesContaining("Wegdamit")).toEqual([]);

    await deleteInsurer(admin.user, target.id, { reassignToId: null }, null);
    expect((await prisma.employeeSocialInsurance.findUniqueOrThrow({ where: { employeeId: emp } })).healthInsurerId).toBeNull();
  });
});

// Am Ende: leert die Testdatenbank (andere Testdateien legen ihre Daten selbst an)
describe("Komplettes Zurücksetzen", () => {
  const base: ResetOptions = { phrase: "ALLE DATEN LÖSCHEN", password: TEST_PASSWORD, includeRetentionBound: false, declaration: false, deleteUsers: false, deleteBackups: false, createBackup: false };

  it("verlangt den genauen Bestätigungstext, das Passwort und Administratorrechte", async () => {
    const admin = await createTestUser("ADMIN");
    const before = await prisma.employee.count();
    await expect(fullReset(admin.user, { ...base, phrase: "alle daten löschen" }, null)).rejects.toThrow(/ALLE DATEN LÖSCHEN/);
    await expect(fullReset(admin.user, { ...base, password: "falsch" }, null)).rejects.toThrow(/Passwort/);
    const payroll = await createTestUser("PAYROLL");
    await expect(fullReset(payroll.user, base, null)).rejects.toThrow(/Administratoren/);
    expect(await prisma.employee.count()).toBe(before);
  });

  it("behält standardmäßig aufbewahrungspflichtige Unterlagen und löscht alles andere", async () => {
    const admin = await createTestUser("ADMIN");
    const free = await createMinijobEmployee(admin.user, { lastName: "Freiloeschbar" });
    const bound = await createMinijobEmployee(admin.user, { lastName: "Bleibtarchiviert", email: "x@example.org" });
    await prisma.company.updateMany({ data: { name: "Vorher GmbH", street: "Irgendwo 1" } });
    const draft = await createDraft(admin.user, bound, 2026, 5, null);
    const kept = await finalized(admin, bound);
    await prisma.wageType.create({ data: { code: "9X1", name: "Eigene Lohnart", category: "BEZUG", unit: "AMOUNT", taxTreatment: "LAUFEND", svTreatment: "PFLICHTIG" } });
    writeFileSync(join(backupDir, "lohn_20260101_000000_manual.dump.enc"), "x");
    writeFileSync(join(backupDir, "lohn_20260101_000000_manual.json"), "{}");

    const preview = await resetPreview(admin.user);
    expect(preview.boundEmployees).toBeGreaterThanOrEqual(1);
    await expect(fullReset(admin.user, { ...base, includeRetentionBound: true }, null)).rejects.toThrow(/bestätigen/);

    const summary = await fullReset(admin.user, { ...base, deleteBackups: true }, null);
    expect(summary.aufbewahrt).toBe(preview.boundEmployees);
    expect(summary.backups).toBe(1);
    expect(readdirSync(backupDir)).toEqual([]);
    expect(await prisma.employee.findUnique({ where: { id: free } })).toBeNull();
    const e = await prisma.employee.findUniqueOrThrow({ where: { id: bound } });
    expect(e).toMatchObject({ status: "ARCHIVED", email: null });
    expect(await prisma.payslip.findUnique({ where: { id: kept } })).not.toBeNull();
    expect(await prisma.payslip.findUnique({ where: { id: draft } })).toBeNull();
    expect(await prisma.employee.count()).toBe(preview.boundEmployees);
    expect(await prisma.importRun.count()).toBe(0);
    expect((await prisma.company.findFirstOrThrow()).name).toMatch(/Meine Firma/);
    expect(await prisma.wageType.count({ where: { isSystem: false } })).toBe(0);
    expect(await prisma.auditLog.findMany()).toEqual([expect.objectContaining({ action: "SYSTEM_RESET" })]);
    expect(await tablesContaining("Freiloeschbar")).toEqual([]);
    expect(await tablesContaining("Vorher GmbH")).toEqual(["Payslip"]); // Momentaufnahme der aufbewahrten Abrechnung
  }, 120_000);

  it("mit Archiv und Erklärung wird wirklich alles gelöscht; Zugang und Grunddaten bleiben", async () => {
    const admin = await createTestUser("ADMIN");
    const id = await createMinijobEmployee(admin.user, { lastName: "Allesweg" });
    await finalized(admin, id);
    const all = { ...base, includeRetentionBound: true, declaration: true, deleteUsers: true };
    await expect(fullReset(admin.user, all, null)).rejects.toThrow(/Archiv/);
    await createRetentionArchive(admin.user, { password: ARCHIVE_PASSWORD }, null);

    await fullReset(admin.user, all, null);
    for (const count of [
      prisma.employee.count(), prisma.payslip.count(), prisma.payslipItem.count(), prisma.document.count(), prisma.healthInsurer.count(), prisma.healthInsurerRate.count(),
      prisma.importRun.count(), prisma.importRunItem.count(), prisma.vacationEntry.count(), prisma.employeeYearTotal.count(), prisma.employment.count(),
      prisma.employeeTaxData.count(), prisma.employeeSocialInsurance.count(), prisma.employeeBankAccount.count(),
    ]) expect(await count).toBe(0);
    expect(await tablesContaining("Allesweg")).toEqual([]);
    expect(await tablesContaining("Bleibtarchiviert")).toEqual([]);
    const users = await prisma.user.findMany();
    expect(users.map((u) => u.id)).toEqual([admin.user.id]);
    expect(await prisma.role.count()).toBeGreaterThanOrEqual(4);
    expect(await prisma.wageType.count({ where: { isSystem: true } })).toBeGreaterThan(10);
    expect(await prisma.legalParameterSet.count({ where: { status: "ACTIVE" } })).toBe(2);
    expect(await prisma.archiveExport.count()).toBeGreaterThan(0);

    // Nach dem Zurücksetzen lässt sich wieder normal abrechnen
    const again = await createMinijobEmployee(admin.user);
    const payslip = await finalized(admin, again);
    expect(Number((await prisma.payslip.findUniqueOrThrow({ where: { id: payslip } })).grossTotal)).toBe(541.44);
  }, 120_000);
});
