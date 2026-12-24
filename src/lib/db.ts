import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";

/**
 * Prisma-Client (Singleton). In der Entwicklung wird der Client über Hot-Reloads
 * hinweg wiederverwendet, damit nicht unbegrenzt Verbindungen geöffnet werden.
 */
const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

/** Tabellen mit Papierkorb-Kennzeichen */
const TRASHABLE = new Set(["Employee", "HealthInsurer", "Document", "VacationEntry", "ImportRun", "Payslip"]);
const FILTERED = new Set(["findUnique", "findUniqueOrThrow", "findFirst", "findFirstOrThrow", "findMany", "count", "aggregate", "groupBy", "updateMany", "updateManyAndReturn", "deleteMany"]);

/** Als Teil von `where`: auch Datensätze im Papierkorb und endgültig gelöschte Platzhalter einbeziehen. */
export const WITH_TRASH = { trashId: undefined } as const;

function createClient(): PrismaClient {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error("DATABASE_URL ist nicht gesetzt");
  const adapter = new PrismaPg({ connectionString });
  const base = new PrismaClient({ adapter });
  // Datensätze im Papierkorb sind für alle Abfragen unsichtbar, solange `where` nicht selbst nach
  // `trashId` fragt. Verschachtelte `include`-Listen müssen ausdrücklich filtern.
  const extended = base.$extends({
    query: {
      $allModels: {
        $allOperations({ model, operation, args, query }) {
          if (!TRASHABLE.has(model) || !FILTERED.has(operation)) return query(args);
          const a = (args ?? {}) as { where?: Record<string, unknown> };
          if (a.where && "trashId" in a.where) return query(args);
          return query({ ...a, where: { ...a.where, trashId: null, ...(model === "Employee" ? { erasedAt: null } : {}) } } as typeof args);
        },
      },
    },
  });
  return extended as unknown as PrismaClient;
}

export const prisma: PrismaClient = globalForPrisma.prisma ?? createClient();

if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = prisma;

export type Tx = Parameters<Parameters<PrismaClient["$transaction"]>[0]>[0];
