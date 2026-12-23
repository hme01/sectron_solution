import "server-only";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { assertCan, type CurrentUser } from "@/lib/auth/guard";
import { audit } from "@/server/audit";
import { UserError } from "@/server/action";
import { checkbox, decimal, optionalDecimal, optionalText, requiredText } from "@/lib/validation/schemas";
import { effectiveRates, type InsurerRecord } from "@/lib/import/insurer-csv";
import { parseDateInput } from "@/lib/utils";
import { todayIso } from "./periods";

const emptyToUndefined = (v: unknown) => (typeof v === "string" && v.trim() === "" ? undefined : v);

export const insurerSchema = z.object({
  name: requiredText("Name", 120),
  betriebsnummer: optionalText(8),
  ikNumber: z.preprocess(emptyToUndefined, z.string().trim().regex(/^\d{9}$/, "IK: 9 Ziffern.").optional()),
  additionalRate: decimal("Zusatzbeitrag", { min: 0, max: 10 }),
  u1Rate: decimal("U1", { min: 0, max: 10 }),
  u2Rate: decimal("U2", { min: 0, max: 5 }),
  generalRate: optionalDecimal("Allgemeiner Beitragssatz", { min: 0, max: 30 }),
  insolvencyRate: optionalDecimal("Insolvenzgeldumlage", { min: 0, max: 5 }),
  u1Reimbursement: optionalDecimal("U1-Erstattungssatz", { min: 0, max: 100 }),
  note: optionalText(500),
  active: checkbox,
});

export async function saveInsurer(actor: CurrentUser, id: string | null, raw: unknown, ip: string | null) {
  assertCan(actor, "settings.manage");
  const d = insurerSchema.parse(raw);
  const clash = await prisma.healthInsurer.findFirst({ where: { name: d.name, ...(id ? { NOT: { id } } : {}) } });
  if (clash) throw new UserError("Eine Krankenkasse mit diesem Namen existiert bereits.", { name: "Bereits vorhanden." });
  const data = {
    ...d, betriebsnummer: d.betriebsnummer ?? null, ikNumber: d.ikNumber ?? null, note: d.note ?? null,
    generalRate: d.generalRate ?? null, insolvencyRate: d.insolvencyRate ?? null, u1Reimbursement: d.u1Reimbursement ?? null,
  };
  // Das Formular zeigt die aktuell geltenden Sätze – ein laufender Zeitraum wird mitgeändert
  const current = id ? (await loadInsurerRecords({ id }))[0] : undefined;
  const period = current ? effectiveRates(current, todayIso()).period : null;
  const row = await prisma.$transaction(async (tx) => {
    const saved = id ? await tx.healthInsurer.update({ where: { id }, data }) : await tx.healthInsurer.create({ data });
    if (period) {
      await tx.healthInsurerRate.update({
        where: { healthInsurerId_validFrom: { healthInsurerId: saved.id, validFrom: parseDateInput(period.validFrom)! } },
        data: { additionalRate: data.additionalRate, u1Rate: data.u1Rate, u2Rate: data.u2Rate, generalRate: data.generalRate, insolvencyRate: data.insolvencyRate, u1Reimbursement: data.u1Reimbursement },
      });
    }
    return saved;
  });
  await audit({ userId: actor.id, username: actor.username, action: id ? "INSURER_UPDATED" : "INSURER_CREATED", entityType: "HealthInsurer", entityId: row.id, summary: `Krankenkasse ${row.name} gespeichert`, details: data, ipAddress: ip });
}

export async function deleteRatePeriod(actor: CurrentUser, periodId: string, ip: string | null) {
  assertCan(actor, "settings.manage");
  const period = await prisma.healthInsurerRate.findUnique({ where: { id: periodId }, include: { healthInsurer: { select: { name: true } } } });
  if (!period) throw new UserError("Zeitraum nicht gefunden.");
  await prisma.healthInsurerRate.delete({ where: { id: periodId } });
  await audit({ userId: actor.id, username: actor.username, action: "INSURER_RATE_DELETED", entityType: "HealthInsurer", entityId: period.healthInsurerId, summary: `Beitragssatz-Zeitraum ab ${period.validFrom.toISOString().slice(0, 10)} der ${period.healthInsurer.name} gelöscht`, ipAddress: ip });
}

const num = (d: unknown) => (d === null || d === undefined ? null : Number(d));
const iso = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);

/** Kassen samt Beitragssatz-Zeiträumen in der Form, die Import und Berechnung nutzen. */
export async function loadInsurerRecords(where: { id?: string } = {}): Promise<InsurerRecord[]> {
  const rows = await prisma.healthInsurer.findMany({ where, include: { rates: { orderBy: { validFrom: "desc" } } }, orderBy: { name: "asc" } });
  return rows.map((r) => ({
    id: r.id, name: r.name, betriebsnummer: r.betriebsnummer, ik: r.ikNumber, note: r.note,
    additionalRate: Number(r.additionalRate), u1Rate: Number(r.u1Rate), u2Rate: Number(r.u2Rate),
    generalRate: num(r.generalRate), insolvencyRate: num(r.insolvencyRate), u1Reimbursement: num(r.u1Reimbursement),
    rates: r.rates.map((p) => ({
      validFrom: iso(p.validFrom)!, validTo: iso(p.validTo),
      additionalRate: Number(p.additionalRate), u1Rate: Number(p.u1Rate), u2Rate: Number(p.u2Rate),
      generalRate: num(p.generalRate), insolvencyRate: num(p.insolvencyRate), u1Reimbursement: num(p.u1Reimbursement),
    })),
  }));
}
