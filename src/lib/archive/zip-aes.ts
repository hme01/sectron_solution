/**
 * ZIP-Archiv mit AES-256-Verschlüsselung nach dem WinZip-Verfahren (AE-2). Öffnen z. B. mit
 * 7-Zip, WinRAR oder macOS „The Unarchiver“ – der Windows-Explorer kann AES-ZIPs nicht lesen.
 * Bewusst ohne Zusatzpaket: nur node:crypto und node:zlib.
 */
import { createCipheriv, createHmac, pbkdf2Sync, randomBytes } from "node:crypto";
import { deflateRawSync } from "node:zlib";

export interface ZipEntry {
  /** Pfad im Archiv mit „/“ */
  name: string;
  data: Buffer;
}

/** AES im Zählermodus mit Little-Endian-Zähler ab 1 (Vorgabe des WinZip-Verfahrens). */
export function winzipCtr(key: Buffer, data: Buffer): Buffer {
  const blocks = Math.ceil(data.length / 16);
  const counters = Buffer.alloc(blocks * 16);
  for (let i = 0; i < blocks; i++) counters.writeUInt32LE(i + 1, i * 16);
  const cipher = createCipheriv("aes-256-ecb", key, null);
  cipher.setAutoPadding(false);
  const stream = cipher.update(counters);
  const out = Buffer.allocUnsafe(data.length);
  for (let i = 0; i < data.length; i++) out[i] = data[i]! ^ stream[i]!;
  return out;
}

export function zipKeys(password: string, salt: Buffer) {
  const derived = pbkdf2Sync(Buffer.from(password, "utf8"), salt, 1000, 66, "sha1");
  return { encryption: derived.subarray(0, 32), authentication: derived.subarray(32, 64), verifier: derived.subarray(64, 66) };
}

function dosDateTime(d: Date) {
  return {
    time: (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1),
    date: ((Math.max(d.getFullYear(), 1980) - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(),
  };
}

// AE-2, Hersteller „AE“, Stärke 3 (AES-256), eigentliches Verfahren 8 (Deflate)
const AES_EXTRA = Buffer.from([0x01, 0x99, 0x07, 0x00, 0x02, 0x00, 0x41, 0x45, 0x03, 0x08, 0x00]);
const FLAGS = 0x0801; // verschlüsselt, Dateinamen in UTF-8
const METHOD = 99;
const VERSION = 51;

export function encryptedZip(entries: ZipEntry[], password: string, createdAt = new Date()): Buffer {
  if (!password) throw new Error("Passwort fehlt");
  if (entries.length > 65_000) throw new Error("Zu viele Dateien für ein Archiv");
  const { time, date } = dosDateTime(createdAt);
  const parts: Buffer[] = [];
  const directory: Buffer[] = [];
  let offset = 0;
  for (const entry of entries) {
    const name = Buffer.from(entry.name, "utf8");
    const salt = randomBytes(16);
    const keys = zipKeys(password, salt);
    const encrypted = winzipCtr(keys.encryption, deflateRawSync(entry.data));
    const code = createHmac("sha1", keys.authentication).update(encrypted).digest().subarray(0, 10);
    const body = Buffer.concat([salt, keys.verifier, encrypted, code]);

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(VERSION, 4);
    local.writeUInt16LE(FLAGS, 6);
    local.writeUInt16LE(METHOD, 8);
    local.writeUInt16LE(time, 10);
    local.writeUInt16LE(date, 12);
    local.writeUInt32LE(0, 14); // CRC entfällt bei AE-2
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(entry.data.length, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(AES_EXTRA.length, 28);
    parts.push(local, name, AES_EXTRA, body);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(VERSION, 4);
    central.writeUInt16LE(VERSION, 6);
    central.writeUInt16LE(FLAGS, 8);
    central.writeUInt16LE(METHOD, 10);
    central.writeUInt16LE(time, 12);
    central.writeUInt16LE(date, 14);
    central.writeUInt32LE(0, 16);
    central.writeUInt32LE(body.length, 20);
    central.writeUInt32LE(entry.data.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt16LE(AES_EXTRA.length, 30);
    central.writeUInt32LE(offset, 42);
    directory.push(Buffer.concat([central, name, AES_EXTRA]));
    offset += local.length + name.length + AES_EXTRA.length + body.length;
  }
  const centralSize = directory.reduce((s, b) => s + b.length, 0);
  if (offset + centralSize > 0xfffffff0) throw new Error("Das Archiv wäre größer als 4 GB – bitte in Teilen archivieren.");
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralSize, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, ...directory, end]);
}
