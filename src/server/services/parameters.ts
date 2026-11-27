import "server-only";
import { prisma } from "@/lib/db";
import { parseLegalParameters, type LegalParameters } from "@/lib/payroll/params";
import { supportedTaxYears } from "@/lib/payroll/pap";
import type { CurrentUser } from "@/lib/auth/guard";
import { audit } from "@/server/audit";
import { UserError } from "@/server/action";

/** Aktiver (neuester) Parametersatz eines Jahres. */
export async function activeParameterSet(year: number): Promise<{ id: string; version: number; data: LegalParameters } | null> {
  const row = await prisma.legalParameterSet.findFirst({ where: { year, status: "ACTIVE" }, orderBy: { version: "desc" } });
  if (!row) return null;
  return { id: row.id, version: row.version, data: parseLegalParameters(row.data) };
}

/** Neue Version eines Jahresparametersatzes anlegen (alte bleibt für bestehende Abrechnungen erhalten). */
export async function createParameterVersion(actor: CurrentUser, year: number, json: string, note: string, ip: string | null) {
  let parsed: LegalParameters;
  try {
    parsed = parseLegalParameters(JSON.parse(json));
  } catch (e) {
    throw new UserError(`Parameter ungültig: ${e instanceof Error ? e.message.slice(0, 400) : "Formatfehler"}`);
  }
  if (parsed.year !== year) throw new UserError("Das Jahr im JSON stimmt nicht überein.");
  const last = await prisma.legalParameterSet.findFirst({ where: { year }, orderBy: { version: "desc" } });
  const version = (last?.version ?? 0) + 1;
  await prisma.$transaction(async (tx) => {
    await tx.legalParameterSet.updateMany({ where: { year, status: "ACTIVE" }, data: { status: "SUPERSEDED" } });
    await tx.legalParameterSet.create({
      data: { year, version, validFrom: new Date(`${parsed.validFrom}T00:00:00Z`), name: parsed.label, data: parsed, source: [note, ...parsed.sources].filter(Boolean).join("\n"), status: "ACTIVE" },
    });
    await audit({ userId: actor.id, username: actor.username, action: "PARAMETERS_VERSION", entityType: "LegalParameterSet", entityId: `${year}`, summary: `Jahresparameter ${year} Version ${version} angelegt`, details: { note }, ipAddress: ip }, tx);
  });
  return version;
}

export function taxYearSupported(year: number) {
  return supportedTaxYears().includes(year);
}
