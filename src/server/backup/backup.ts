/**
 * Verschlüsselte Datenbank-Backups (wird von der Oberfläche UND den Skripten
 * verwendet – eine einzige Implementierung).
 *
 *  - pg_dump im Custom-Format, gestreamt durch AES-256-GCM (authentifiziert)
 *  - Dateiformat: "LOHNBAK1" (8 Byte) | IV (12 Byte) | Chiffrat | Auth-Tag (16 Byte)
 *  - Begleitdatei *.json mit Zeitpunkt, Größe, SHA-256 und Zeilenzahlen je Tabelle
 *  - Wiederherstellungstest: Einspielen in eine temporäre Datenbank und Abgleich
 *    der Zeilenzahlen mit dem Manifest
 *
 * Schlüssel: BACKUP_ENCRYPTION_KEY (Base64, 32 Byte) – getrennt vom Feldschlüssel
 * und NICHT im Backup enthalten. Ohne diesen Schlüssel ist keine Wiederherstellung möglich!
 */
import { spawn } from "node:child_process";
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { createReadStream, createWriteStream, promises as fs } from "node:fs";
import { join, basename } from "node:path";
import { tmpdir } from "node:os";
import { pipeline } from "node:stream/promises";
import { Transform } from "node:stream";
import pg from "pg";

const MAGIC = Buffer.from("LOHNBAK1");
const IV_LEN = 12;
const TAG_LEN = 16;

export interface BackupManifest {
  file: string;
  createdAt: string;
  kind: "manual" | "scheduled" | "pre-restore" | "pre-update";
  sizeBytes: number;
  sha256: string;
  database: string;
  tableCounts: Record<string, number>;
  appVersion: string;
  verifiedAt?: string;
  verifyResult?: { ok: boolean; message: string; mismatches?: string[] };
}

export function backupKey(raw = process.env.BACKUP_ENCRYPTION_KEY): Buffer {
  if (!raw) throw new Error("BACKUP_ENCRYPTION_KEY ist nicht gesetzt");
  const key = Buffer.from(raw, "base64");
  if (key.length !== 32) throw new Error("BACKUP_ENCRYPTION_KEY muss 32 Byte (Base64) lang sein");
  return key;
}

function dbNameFromUrl(url: string): string {
  return new URL(url).pathname.replace(/^\//, "") || "postgres";
}

function withDatabase(url: string, db: string): string {
  const u = new URL(url);
  u.pathname = "/" + db;
  return u.toString();
}

/** Zeilenzahlen aller Anwendungstabellen (für Plausibilitätsprüfung der Wiederherstellung). */
export async function tableCounts(databaseUrl: string): Promise<Record<string, number>> {
  const client = new pg.Client({ connectionString: databaseUrl });
  await client.connect();
  try {
    const tables = await client.query<{ tablename: string }>(
      "SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations' ORDER BY tablename",
    );
    const out: Record<string, number> = {};
    for (const t of tables.rows) {
      const r = await client.query<{ n: string }>(`SELECT count(*)::text AS n FROM "${t.tablename.replace(/"/g, '""')}"`);
      out[t.tablename] = Number(r.rows[0]?.n ?? 0);
    }
    return out;
  } finally {
    await client.end();
  }
}

function run(cmd: string, args: string[], opts: { input?: NodeJS.ReadableStream; env?: NodeJS.ProcessEnv } = {}): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { stdio: [opts.input ? "pipe" : "ignore", "ignore", "pipe"], env: { ...process.env, ...opts.env } });
    let stderr = "";
    child.stderr?.on("data", (d) => (stderr += d.toString()));
    if (opts.input && child.stdin) opts.input.pipe(child.stdin);
    child.on("error", reject);
    child.on("close", (code) => (code === 0 ? resolve() : reject(new Error(`${cmd} beendet mit Code ${code}: ${stderr.slice(0, 2000)}`))));
  });
}

function timestamp(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

async function sha256File(path: string): Promise<string> {
  const h = createHash("sha256");
  await pipeline(createReadStream(path), new Transform({ transform(chunk, _e, cb) { h.update(chunk); cb(); } }));
  return h.digest("hex");
}

/** Erstellt ein verschlüsseltes Backup. */
export async function createBackup(opts: { databaseUrl: string; backupDir: string; kind?: BackupManifest["kind"]; key?: Buffer }): Promise<BackupManifest> {
  const key = opts.key ?? backupKey();
  await fs.mkdir(opts.backupDir, { recursive: true });
  const database = dbNameFromUrl(opts.databaseUrl);
  const file = `lohn_${timestamp()}_${opts.kind ?? "manual"}.dump.enc`;
  const path = join(opts.backupDir, file);
  const counts = await tableCounts(opts.databaseUrl);

  const iv = randomBytes(IV_LEN);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const out = createWriteStream(path, { mode: 0o600 });
  out.write(Buffer.concat([MAGIC, iv]));

  const dump = spawn("pg_dump", ["--format=custom", "--no-owner", "--no-privileges", "--dbname", opts.databaseUrl], { stdio: ["ignore", "pipe", "pipe"] });
  let stderr = "";
  dump.stderr.on("data", (d) => (stderr += d.toString()));
  const exit = new Promise<void>((resolve, reject) => {
    dump.on("error", reject);
    dump.on("close", (code) => (code === 0 ? resolve() : reject(new Error(`pg_dump beendet mit Code ${code}: ${stderr.slice(0, 2000)}`))));
  });
  try {
    await pipeline(dump.stdout, cipher, out, { end: false });
    await exit;
    await new Promise<void>((resolve, reject) => out.end(cipher.getAuthTag(), (err?: Error | null) => (err ? reject(err) : resolve())));
  } catch (e) {
    out.destroy();
    await fs.rm(path, { force: true });
    throw e;
  }
  const stat = await fs.stat(path);
  const manifest: BackupManifest = {
    file, createdAt: new Date().toISOString(), kind: opts.kind ?? "manual", sizeBytes: stat.size, sha256: await sha256File(path),
    database, tableCounts: counts, appVersion: process.env.npm_package_version ?? "1.0.0",
  };
  await fs.writeFile(join(opts.backupDir, file.replace(/\.dump\.enc$/, ".json")), JSON.stringify(manifest, null, 2), { mode: 0o600 });

  // Optional: Kopie auf ein getrenntes Speicherziel (z. B. gemountetes NAS-Verzeichnis)
  const copyDir = process.env.BACKUP_COPY_DIR;
  if (copyDir) {
    await fs.mkdir(copyDir, { recursive: true });
    await fs.copyFile(path, join(copyDir, file));
    await fs.copyFile(join(opts.backupDir, file.replace(/\.dump\.enc$/, ".json")), join(copyDir, file.replace(/\.dump\.enc$/, ".json")));
  }
  return manifest;
}

/** Entschlüsselt eine Backup-Datei in eine temporäre Dump-Datei (Integrität per GCM-Tag geprüft). */
export async function decryptBackupToFile(path: string, outPath: string, key = backupKey()): Promise<void> {
  const fh = await fs.open(path, "r");
  try {
    const { size } = await fh.stat();
    if (size < MAGIC.length + IV_LEN + TAG_LEN) throw new Error("Backup-Datei ist zu klein oder beschädigt");
    const header = Buffer.alloc(MAGIC.length + IV_LEN);
    await fh.read(header, 0, header.length, 0);
    if (!header.subarray(0, MAGIC.length).equals(MAGIC)) throw new Error("Keine gültige Backup-Datei (Kennung fehlt)");
    const tag = Buffer.alloc(TAG_LEN);
    await fh.read(tag, 0, TAG_LEN, size - TAG_LEN);
    const decipher = createDecipheriv("aes-256-gcm", key, header.subarray(MAGIC.length));
    decipher.setAuthTag(tag);
    await pipeline(createReadStream(path, { start: header.length, end: size - TAG_LEN - 1 }), decipher, createWriteStream(outPath, { mode: 0o600 }));
  } catch (e) {
    await fs.rm(outPath, { force: true });
    if (e instanceof Error && /auth/i.test(e.message)) throw new Error("Backup konnte nicht entschlüsselt werden (falscher Schlüssel oder Datei beschädigt)");
    throw e;
  } finally {
    await fh.close();
  }
}

/** Spielt ein Backup in die Zieldatenbank ein (bestehende Objekte werden ersetzt). */
export async function restoreBackup(path: string, targetDatabaseUrl: string, key = backupKey()): Promise<void> {
  const tmp = join(tmpdir(), `lohn-restore-${randomBytes(6).toString("hex")}.dump`);
  try {
    await decryptBackupToFile(path, tmp, key);
    await run("pg_restore", ["--clean", "--if-exists", "--no-owner", "--no-privileges", "--single-transaction", "--exit-on-error", "--dbname", targetDatabaseUrl, tmp]);
  } finally {
    await fs.rm(tmp, { force: true });
  }
}

/**
 * Wiederherstellungstest: legt eine temporäre Datenbank an, spielt das Backup ein,
 * vergleicht die Zeilenzahlen mit dem Manifest und löscht die Testdatenbank wieder.
 */
export async function verifyBackup(path: string, databaseUrl: string, key = backupKey()): Promise<{ ok: boolean; message: string; mismatches: string[] }> {
  const testDb = `lohn_verify_${randomBytes(4).toString("hex")}`;
  const admin = new pg.Client({ connectionString: databaseUrl });
  await admin.connect();
  const manifestPath = path.replace(/\.dump\.enc$/, ".json");
  let manifest: BackupManifest | null = null;
  try {
    manifest = JSON.parse(await fs.readFile(manifestPath, "utf8")) as BackupManifest;
  } catch {
    /* ohne Manifest nur Einspieltest */
  }
  try {
    await admin.query(`CREATE DATABASE "${testDb}"`);
    const testUrl = withDatabase(databaseUrl, testDb);
    await restoreBackup(path, testUrl, key);
    const counts = await tableCounts(testUrl);
    const mismatches: string[] = [];
    if (manifest) {
      for (const [t, n] of Object.entries(manifest.tableCounts)) {
        if (counts[t] !== n) mismatches.push(`${t}: erwartet ${n}, wiederhergestellt ${counts[t] ?? "fehlt"}`);
      }
      if (manifest.sha256 !== (await sha256File(path))) mismatches.push("SHA-256 der Backup-Datei weicht vom Manifest ab");
    }
    const total = Object.values(counts).reduce((a, b) => a + b, 0);
    const result = {
      ok: mismatches.length === 0,
      message: mismatches.length === 0 ? `Wiederherstellung erfolgreich getestet (${Object.keys(counts).length} Tabellen, ${total} Datensätze).` : "Abweichungen bei der Wiederherstellung festgestellt.",
      mismatches,
    };
    if (manifest) {
      manifest.verifiedAt = new Date().toISOString();
      manifest.verifyResult = result;
      await fs.writeFile(manifestPath, JSON.stringify(manifest, null, 2), { mode: 0o600 });
    }
    return result;
  } finally {
    await admin.query(`DROP DATABASE IF EXISTS "${testDb}" WITH (FORCE)`).catch(() => undefined);
    await admin.end();
  }
}

export async function listBackups(backupDir: string): Promise<BackupManifest[]> {
  let files: string[] = [];
  try {
    files = await fs.readdir(backupDir);
  } catch {
    return [];
  }
  const out: BackupManifest[] = [];
  for (const f of files.filter((x) => x.endsWith(".dump.enc"))) {
    try {
      out.push(JSON.parse(await fs.readFile(join(backupDir, f.replace(/\.dump\.enc$/, ".json")), "utf8")));
    } catch {
      const st = await fs.stat(join(backupDir, f));
      out.push({ file: f, createdAt: st.mtime.toISOString(), kind: "manual", sizeBytes: st.size, sha256: "", database: "", tableCounts: {}, appVersion: "" });
    }
  }
  return out.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/** Entfernt alte Backups (behält die neuesten `keep` Dateien). */
export async function pruneBackups(backupDir: string, keep: number): Promise<string[]> {
  const list = await listBackups(backupDir);
  const removed: string[] = [];
  for (const b of list.slice(keep)) {
    await fs.rm(join(backupDir, b.file), { force: true });
    await fs.rm(join(backupDir, b.file.replace(/\.dump\.enc$/, ".json")), { force: true });
    removed.push(b.file);
  }
  return removed;
}

/** Schutz vor Pfad-Manipulation bei Dateinamen aus Anfragen. */
export function safeBackupPath(backupDir: string, file: string): string {
  const name = basename(file);
  if (name !== file || !/^lohn_[\w-]+\.dump\.enc$/.test(name)) throw new Error("Ungültiger Dateiname");
  return join(backupDir, name);
}
