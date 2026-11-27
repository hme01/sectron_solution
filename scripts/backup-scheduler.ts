/**
 * Dauerprozess für automatische Backups (läuft im Container „backup“).
 *  - täglich zur Uhrzeit BACKUP_TIME (Standard 02:30, Zeitzone des Containers/TZ)
 *  - sonntags zusätzlich Wiederherstellungstest des neuen Backups
 *  - Aufbewahrung: BACKUP_KEEP Dateien (Standard 30)
 */
import "dotenv/config";
import { join } from "node:path";
import { createBackup, pruneBackups, verifyBackup } from "../src/server/backup/backup";

const [hh, mm] = (process.env.BACKUP_TIME || "02:30").split(":").map(Number);
const dir = process.env.BACKUP_DIR || "./backups";
const keep = Number(process.env.BACKUP_KEEP || 30);

function log(msg: string, extra: Record<string, unknown> = {}) {
  console.log(JSON.stringify({ t: new Date().toISOString(), service: "backup", msg, ...extra }));
}

function msUntilNext(): number {
  const now = new Date();
  const next = new Date(now);
  next.setHours(hh ?? 2, mm ?? 30, 0, 0);
  if (next <= now) next.setDate(next.getDate() + 1);
  return next.getTime() - now.getTime();
}

async function runOnce() {
  try {
    const m = await createBackup({ databaseUrl: process.env.DATABASE_URL!, backupDir: dir, kind: "scheduled" });
    log("Backup erstellt", { file: m.file, sizeBytes: m.sizeBytes });
    const removed = await pruneBackups(dir, keep);
    if (removed.length) log("Alte Backups entfernt", { count: removed.length });
    if (new Date().getDay() === 0 || process.env.BACKUP_VERIFY_DAILY === "true") {
      const v = await verifyBackup(join(dir, m.file), process.env.DATABASE_URL!);
      log(v.ok ? "Wiederherstellungstest erfolgreich" : "Wiederherstellungstest FEHLGESCHLAGEN", { message: v.message, mismatches: v.mismatches });
    }
  } catch (e) {
    log("Backup FEHLGESCHLAGEN", { error: e instanceof Error ? e.message : String(e) });
  }
}

function schedule() {
  const ms = msUntilNext();
  log("Nächstes Backup geplant", { inMinutes: Math.round(ms / 60000) });
  setTimeout(async () => {
    await runOnce();
    schedule();
  }, ms);
}

log("Backup-Dienst gestartet", { time: `${hh}:${String(mm).padStart(2, "0")}`, dir, keep });
if (process.argv.includes("--now")) void runOnce().then(schedule);
else schedule();
