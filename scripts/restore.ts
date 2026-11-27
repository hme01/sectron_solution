/**
 * Stellt ein Backup in der Datenbank aus DATABASE_URL wieder her.
 *   npm run backup:restore -- <datei.dump.enc> --yes
 * Vorher wird automatisch ein Sicherheits-Backup des aktuellen Stands erstellt.
 * Die Anwendung sollte während der Wiederherstellung gestoppt sein.
 *
 * Serverumzug: Wurde das Backup mit einem anderen Backup-Schlüssel erstellt
 * (z. B. lokal), diesen einmalig über RESTORE_BACKUP_KEY übergeben.
 */
import "dotenv/config";
import { backupKey, createBackup, restoreBackup } from "../src/server/backup/backup";
import { existsSync } from "node:fs";

async function main() {
  const file = process.argv.slice(2).find((a) => !a.startsWith("--"));
  if (!file || !existsSync(file)) {
    console.error("Bitte eine vorhandene Backup-Datei angeben: npm run backup:restore -- backups/lohn_....dump.enc --yes");
    process.exit(2);
  }
  if (!process.argv.includes("--yes")) {
    console.error("ACHTUNG: Die aktuelle Datenbank wird vollständig durch das Backup ersetzt. Zum Bestätigen --yes anhängen.");
    process.exit(2);
  }
  const dir = process.env.BACKUP_DIR || "./backups";
  if (!process.argv.includes("--no-safety-backup")) {
    try {
      const safety = await createBackup({ databaseUrl: process.env.DATABASE_URL!, backupDir: dir, kind: "pre-restore" });
      console.log(`✔ Sicherheits-Backup des aktuellen Stands: ${safety.file}`);
    } catch (e) {
      console.warn("⚠ Sicherheits-Backup nicht möglich (leere/neue Datenbank?):", e instanceof Error ? e.message : e);
    }
  }
  const key = backupKey(process.env.RESTORE_BACKUP_KEY || process.env.BACKUP_ENCRYPTION_KEY);
  await restoreBackup(file, process.env.DATABASE_URL!, key);
  console.log("✔ Wiederherstellung abgeschlossen. Bitte die Anwendung neu starten.");
}

main().catch((e) => {
  console.error("✖ Wiederherstellung fehlgeschlagen:", e instanceof Error ? e.message : e);
  process.exit(1);
});
