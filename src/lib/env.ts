import "server-only";
import { z } from "zod";

/**
 * Zentrale, validierte Konfiguration aus Umgebungsvariablen.
 * Geheimnisse werden ausschließlich über Umgebungsvariablen (.env) gesetzt –
 * niemals im Quellcode.
 */
const base64Key = z
  .string()
  .min(1)
  .refine((v) => Buffer.from(v, "base64").length === 32, {
    message: "muss ein Base64-kodierter 32-Byte-Schlüssel sein (openssl rand -base64 32)",
  });

const schema = z.object({
  NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
  DATABASE_URL: z.string().min(1),
  FIELD_ENCRYPTION_KEY: base64Key,
  BACKUP_ENCRYPTION_KEY: base64Key.optional(),
  APP_URL: z.string().url().default("http://localhost:3000"),
  COOKIE_SECURE: z
    .enum(["true", "false"])
    .optional()
    .transform((v) => (v === undefined ? undefined : v === "true")),
  BACKUP_DIR: z.string().default("./backups"),
  LOG_LEVEL: z.enum(["debug", "info", "warn", "error"]).default("info"),
});

export type AppEnv = z.infer<typeof schema>;

let cached: AppEnv | null = null;

export function env(): AppEnv {
  if (cached) return cached;
  const parsed = schema.safeParse(process.env);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("\n");
    throw new Error(`Ungültige Konfiguration (Umgebungsvariablen):\n${issues}`);
  }
  cached = parsed.data;
  return cached;
}

/** Sichere Cookies sind im Produktivbetrieb Pflicht (HTTPS). */
export function cookieSecure(): boolean {
  const e = env();
  return e.COOKIE_SECURE ?? e.NODE_ENV === "production";
}
