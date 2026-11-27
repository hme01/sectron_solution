/**
 * Prüft ein Backup durch Wiederherstellung in eine temporäre Datenbank.
 *   npm run backup:verify -- [datei.dump.enc]   (ohne Angabe: neuestes Backup)
 */
import "dotenv/config";
import { join } from "node:path";
import { listBackups, verifyBackup } from "../src/server/backup/backup";

async function main() {
  const dir = process.env.BACKUP_DIR || "./backups";
  let file = process.argv.slice(2).find((a) => !a.startsWith("--"));
  if (!file) {
    const latest = (await listBackups(dir))[0];
    if (!latest) throw new Error(`Keine Backups in ${dir} gefunden`);
    file = join(dir, latest.file);
  }
  const res = await verifyBackup(file, process.env.DATABASE_URL!);
  console.log(`${res.ok ? "✔" : "✖"} ${file}: ${res.message}`);
  for (const m of res.mismatches) console.log("   - " + m);
  process.exit(res.ok ? 0 : 1);
}

main().catch((e) => {
  console.error("✖ Prüfung fehlgeschlagen:", e instanceof Error ? e.message : e);
  process.exit(1);
});
