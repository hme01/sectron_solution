import { describe, expect, it } from "vitest";
import { mkdtempSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import pg from "pg";
import { createBackup, listBackups, restoreBackup, verifyBackup, decryptBackupToFile, pruneBackups, safeBackupPath } from "@/server/backup/backup";
import { createMinijobEmployee, createTestUser } from "../helpers/fixtures";

describe("Backup und Wiederherstellung", () => {
  it("erstellt verschlüsselte Backups, prüft und stellt sie wieder her", async () => {
    const admin = await createTestUser("ADMIN");
    await createMinijobEmployee(admin.user, { lastName: "Backuptest" });
    const dir = mkdtempSync(join(tmpdir(), "lohn-backup-test-"));
    const m = await createBackup({ databaseUrl: process.env.DATABASE_URL!, backupDir: dir });
    const bytes = readFileSync(join(dir, m.file));
    expect(bytes.subarray(0, 8).toString()).toBe("LOHNBAK1");
    expect(bytes.includes(Buffer.from("Backuptest"))).toBe(false); // kein Klartext
    expect(m.tableCounts.Employee).toBeGreaterThan(0);

    const v = await verifyBackup(join(dir, m.file), process.env.DATABASE_URL!);
    expect(v.ok).toBe(true);
    expect((await listBackups(dir))[0]!.verifyResult?.ok).toBe(true);

    // Wiederherstellung in eine separate Datenbank (wie beim Serverumzug)
    const target = new URL(process.env.DATABASE_URL!);
    const name = `lohn_restore_target_test`;
    const admin2 = new pg.Client({ connectionString: process.env.DATABASE_URL });
    await admin2.connect();
    await admin2.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
    await admin2.query(`CREATE DATABASE "${name}"`);
    target.pathname = "/" + name;
    await restoreBackup(join(dir, m.file), target.toString());
    const c = new pg.Client({ connectionString: target.toString() });
    await c.connect();
    const r = await c.query(`SELECT count(*)::int AS n FROM "Employee" WHERE "lastName" = 'Backuptest'`);
    await c.end();
    await admin2.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
    await admin2.end();
    expect(r.rows[0].n).toBe(1);
  });

  it("falscher Schlüssel oder manipulierte Datei werden erkannt", async () => {
    const dir = mkdtempSync(join(tmpdir(), "lohn-backup-test-"));
    const m = await createBackup({ databaseUrl: process.env.DATABASE_URL!, backupDir: dir });
    await expect(decryptBackupToFile(join(dir, m.file), join(dir, "out.dump"), Buffer.alloc(32, 1))).rejects.toThrow(/entschlüsselt|Schlüssel/);
  });

  it("Aufbewahrung und sichere Dateinamen", async () => {
    const dir = mkdtempSync(join(tmpdir(), "lohn-backup-test-"));
    await createBackup({ databaseUrl: process.env.DATABASE_URL!, backupDir: dir });
    await new Promise((r) => setTimeout(r, 1100));
    await createBackup({ databaseUrl: process.env.DATABASE_URL!, backupDir: dir });
    expect(await pruneBackups(dir, 1)).toHaveLength(1);
    expect(await listBackups(dir)).toHaveLength(1);
    expect(() => safeBackupPath(dir, "../../etc/passwd")).toThrow();
    expect(() => safeBackupPath(dir, "lohn_x.dump.enc/../a")).toThrow();
  });
});
