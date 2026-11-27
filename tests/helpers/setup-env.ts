import { config } from "dotenv";

// Testumgebung: .env.test (falls vorhanden) hat Vorrang vor .env
config({ path: ".env.test", quiet: true });
config({ path: ".env", quiet: true });

process.env.FIELD_ENCRYPTION_KEY ??= Buffer.alloc(32, 7).toString("base64");
process.env.BACKUP_ENCRYPTION_KEY ??= Buffer.alloc(32, 9).toString("base64");
