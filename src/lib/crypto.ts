import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

/**
 * Feldverschlüsselung für besonders schützenswerte Daten (IBAN, Steuer-ID,
 * SV-Nummer, Dokumente) mit AES-256-GCM (authentifizierte Verschlüsselung).
 *
 * Format eines verschlüsselten Strings:  v1.<iv>.<tag>.<ciphertext>  (Base64url)
 * Der Präfix "v1" erlaubt später eine Schlüsselrotation (v2 ...).
 */
const VERSION = "v1";

function key(): Buffer {
  const raw = process.env.FIELD_ENCRYPTION_KEY;
  if (!raw) throw new Error("FIELD_ENCRYPTION_KEY ist nicht gesetzt");
  const buf = Buffer.from(raw, "base64");
  if (buf.length !== 32) throw new Error("FIELD_ENCRYPTION_KEY muss 32 Byte (Base64) lang sein");
  return buf;
}

export function encryptString(plain: string | null | undefined): string | null {
  if (plain === null || plain === undefined || plain === "") return null;
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  const ct = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [VERSION, iv.toString("base64url"), tag.toString("base64url"), ct.toString("base64url")].join(".");
}

export function decryptString(enc: string | null | undefined): string | null {
  if (!enc) return null;
  const [version, ivB64, tagB64, ctB64] = enc.split(".");
  if (version !== VERSION || !ivB64 || !tagB64 || ctB64 === undefined) {
    throw new Error("Unbekanntes Verschlüsselungsformat");
  }
  const decipher = createDecipheriv("aes-256-gcm", key(), Buffer.from(ivB64, "base64url"));
  decipher.setAuthTag(Buffer.from(tagB64, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(ctB64, "base64url")), decipher.final()]).toString("utf8");
}

/** Verschlüsselt Binärdaten (z. B. PDF). Layout: [12 Byte IV][16 Byte Tag][Ciphertext] */
export function encryptBuffer(data: Buffer): Buffer {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  const ct = Buffer.concat([cipher.update(data), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), ct]);
}

export function decryptBuffer(data: Buffer): Buffer {
  const iv = data.subarray(0, 12);
  const tag = data.subarray(12, 28);
  const ct = data.subarray(28);
  const decipher = createDecipheriv("aes-256-gcm", key(), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ct), decipher.final()]);
}

export function sha256Hex(data: string | Buffer): string {
  return createHash("sha256").update(data).digest("hex");
}

/** Fingerabdruck mit geheimem Schlüssel – verrät nichts über enthaltene schützenswerte Werte. */
export function keyedHash(data: string): string {
  return createHmac("sha256", key()).update(data).digest("hex");
}

/** Kryptografisch sicheres Zufallstoken (Base64url). */
export function randomToken(bytes = 32): string {
  return randomBytes(bytes).toString("base64url");
}

export function safeEqual(a: string, b: string): boolean {
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  return ba.length === bb.length && timingSafeEqual(ba, bb);
}

/** Maskiert z. B. eine IBAN für die Anzeige: DE89 **** **** **** **30 00 */
export function maskValue(value: string | null | undefined, visibleEnd = 4): string {
  if (!value) return "";
  const v = value.replace(/\s+/g, "");
  if (v.length <= visibleEnd) return "*".repeat(v.length);
  return "•".repeat(Math.max(0, v.length - visibleEnd)) + v.slice(-visibleEnd);
}
