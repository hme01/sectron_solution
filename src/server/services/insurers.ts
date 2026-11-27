import "server-only";
import { z } from "zod";
import { prisma } from "@/lib/db";
import type { CurrentUser } from "@/lib/auth/guard";
import { audit } from "@/server/audit";
import { UserError } from "@/server/action";
import { checkbox, decimal, optionalText, requiredText } from "@/lib/validation/schemas";

export const insurerSchema = z.object({
  name: requiredText("Name", 120),
  betriebsnummer: optionalText(8),
  additionalRate: decimal("Zusatzbeitrag", { min: 0, max: 10 }),
  u1Rate: decimal("U1", { min: 0, max: 10 }),
  u2Rate: decimal("U2", { min: 0, max: 5 }),
  active: checkbox,
});

export async function saveInsurer(actor: CurrentUser, id: string | null, raw: unknown, ip: string | null) {
  const d = insurerSchema.parse(raw);
  const clash = await prisma.healthInsurer.findFirst({ where: { name: d.name, ...(id ? { NOT: { id } } : {}) } });
  if (clash) throw new UserError("Eine Krankenkasse mit diesem Namen existiert bereits.", { name: "Bereits vorhanden." });
  const data = { ...d, betriebsnummer: d.betriebsnummer ?? null };
  const row = id ? await prisma.healthInsurer.update({ where: { id }, data }) : await prisma.healthInsurer.create({ data });
  await audit({ userId: actor.id, username: actor.username, action: id ? "INSURER_UPDATED" : "INSURER_CREATED", entityType: "HealthInsurer", entityId: row.id, summary: `Krankenkasse ${row.name} gespeichert`, details: data, ipAddress: ip });
}
