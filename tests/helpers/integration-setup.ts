import { vi } from "vitest";
import { config } from "dotenv";

config({ path: ".env.test", quiet: true });
config({ path: ".env", quiet: true });

// Eigene Testdatenbank – niemals die Entwicklungs- oder Produktionsdatenbank verwenden
process.env.DATABASE_URL = testDatabaseUrl();
process.env.FIELD_ENCRYPTION_KEY ??= Buffer.alloc(32, 7).toString("base64");
process.env.BACKUP_ENCRYPTION_KEY ??= Buffer.alloc(32, 9).toString("base64");
process.env.APP_URL ??= "http://localhost:3000";

export function testDatabaseUrl(): string {
  if (process.env.DATABASE_URL_TEST) return process.env.DATABASE_URL_TEST;
  const u = new URL(process.env.DATABASE_URL!);
  if (!u.pathname.endsWith("_test")) u.pathname = u.pathname + "_test";
  return u.toString();
}

vi.mock("next/headers", async () => {
  const { sessionState } = await import("./session-state");
  return {
    cookies: async () => ({
      get: (name: string) => (name === "lohn_session" && sessionState.token ? { name, value: sessionState.token } : undefined),
      set: () => undefined,
      delete: () => undefined,
    }),
    headers: async () => new Headers({ "x-forwarded-for": sessionState.ip, "user-agent": "vitest" }),
  };
});
