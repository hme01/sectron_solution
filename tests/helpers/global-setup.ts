/**
 * Vorbereitung der Integrationstests: Testdatenbank neu anlegen, Migrationen
 * einspielen und Grunddaten (Rollen, Lohnarten, Jahresparameter) seeden.
 */
import { execSync } from "node:child_process";
import { config } from "dotenv";
import pg from "pg";

export default async function setup() {
  config({ path: ".env.test", quiet: true });
  config({ path: ".env", quiet: true });
  const url = new URL(process.env.DATABASE_URL_TEST ?? process.env.DATABASE_URL!);
  if (!process.env.DATABASE_URL_TEST && !url.pathname.endsWith("_test")) url.pathname += "_test";
  const dbName = url.pathname.slice(1);
  if (!dbName.endsWith("_test")) throw new Error("Testdatenbank muss auf _test enden (Schutz vor Datenverlust)");
  const admin = new URL(url.toString());
  admin.pathname = "/postgres";
  const client = new pg.Client({ connectionString: admin.toString() });
  await client.connect();
  await client.query(`DROP DATABASE IF EXISTS "${dbName}" WITH (FORCE)`);
  await client.query(`CREATE DATABASE "${dbName}"`);
  await client.end();
  const env = { ...process.env, DATABASE_URL: url.toString(), SEED_DEMO: "false", INITIAL_ADMIN_PASSWORD: "" };
  execSync("npx prisma migrate deploy", { env, stdio: "pipe" });
  execSync("npx tsx prisma/seed.ts", { env, stdio: "pipe" });
}
