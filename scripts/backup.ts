/**
 * Erstellt ein verschlüsseltes Backup.  Aufruf: npm run backup [-- --kind=manual]
 */
import "dotenv/config";
import { createBackup, pruneBackups } from "../src/server/backup/backup";

async function main() {
  const kindArg = process.argv.find((a) => a.startsWith("--kind="))?.split("=")[1];
  const kind = (["manual", "scheduled", "pre-restore", "pre-update"].includes(kindArg ?? "") ? kindArg : "manual") as "manual";
  const dir = process.env.BACKUP_DIR || "./backups";
  const m = await createBackup({ databaseUrl: process.env.DATABASE_URL!, backupDir: dir, kind });
  console.log(`✔ Backup erstellt: ${dir}/${m.file} (${(m.sizeBytes / 1024).toFixed(1)} KB, ${Object.values(m.tableCounts).reduce((a, b) => a + b, 0)} Datensätze)`);
  const keep = Number(process.env.BACKUP_KEEP || 30);
  const removed = await pruneBackups(dir, keep);
  if (removed.length) console.log(`  ${removed.length} alte Backups entfernt (Aufbewahrung: ${keep} Dateien)`);
}

main().catch((e) => {
  console.error("✖ Backup fehlgeschlagen:", e instanceof Error ? e.message : e);
  process.exit(1);
});
