import "server-only";
import { z } from "zod";
import { prisma, type Tx } from "@/lib/db";
import { assertCan, type CurrentUser } from "@/lib/auth/guard";
import { audit } from "@/server/audit";
import { UserError } from "@/server/action";
import { dateString, decimal, optionalText } from "@/lib/validation/schemas";
import { parseDateInput } from "@/lib/utils";

/**
 * Urlaubsverwaltung je Mitarbeiter und Jahr:
 * Anspruch (Jahresurlaub) + Resturlaub Vorjahr − genommener Urlaub = verbleibend.
 */

/** Jahresurlaub laut Beschäftigungsstand (anteilig bei Ein-/Austritt im Jahr, volle Monate, § 5 BUrlG vereinfacht). */
export async function defaultEntitlement(employeeId: string, year: number, db: Pick<Tx, "employee"> = prisma): Promise<number> {
  const e = await db.employee.findUnique({ where: { id: employeeId }, include: { employments: { where: { validFrom: { lte: new Date(Date.UTC(year, 11, 31)) } }, orderBy: { validFrom: "desc" }, take: 1 } } });
  const days = e?.employments[0]?.vacationDaysPerYear ? Number(e.employments[0].vacationDaysPerYear) : 0;
  if (!e || !days) return 0;
  const startMonth = e.entryDate.getUTCFullYear() === year ? e.entryDate.getUTCMonth() + (e.entryDate.getUTCDate() === 1 ? 0 : 1) : e.entryDate.getUTCFullYear() > year ? 12 : 0;
  const endMonth = e.exitDate && e.exitDate.getUTCFullYear() === year ? e.exitDate.getUTCMonth() + (e.exitDate.getUTCDate() >= 28 ? 1 : 0) : e.exitDate && e.exitDate.getUTCFullYear() < year ? 0 : 12;
  const months = Math.max(0, endMonth - startMonth);
  return months >= 12 ? days : Math.ceil(((days * months) / 12) * 2) / 2;
}

export async function vacationOverview(employeeId: string, year: number) {
  const [ent, entries, prev] = await Promise.all([
    prisma.vacationEntitlement.findUnique({ where: { employeeId_year: { employeeId, year } } }),
    prisma.vacationEntry.findMany({ where: { employeeId, year }, orderBy: { startDate: "asc" } }),
    prisma.vacationEntitlement.findUnique({ where: { employeeId_year: { employeeId, year: year - 1 } } }),
  ]);
  const entitlement = ent ? Number(ent.entitlementDays) : await defaultEntitlement(employeeId, year);
  const carryOver = ent ? Number(ent.carryOverDays) : 0;
  const taken = entries.filter((e) => e.type === "URLAUB").reduce((s, e) => s + Number(e.days), 0);
  let suggestedCarryOver: number | null = null;
  if (prev) {
    const prevTaken = await prisma.vacationEntry.aggregate({ where: { employeeId, year: year - 1, type: "URLAUB" }, _sum: { days: true } });
    suggestedCarryOver = Math.max(0, Number(prev.entitlementDays) + Number(prev.carryOverDays) - Number(prevTaken._sum.days ?? 0));
  }
  return { year, entitlement, carryOver, taken, remaining: entitlement + carryOver - taken, entries, stored: !!ent, note: ent?.note ?? null, suggestedCarryOver };
}

/**
 * Für die PDF: Urlaubsstand zum Ende des Abrechnungsmonats
 * (Resturlaub Vorjahr, Jahresanspruch, im Monat genommen, verbleibend).
 * Urlaubseinträge zählen in dem Monat, in dem sie beginnen.
 */
export async function vacationSummary(employeeId: string, year: number, month: number) {
  const ov = await vacationOverview(employeeId, year);
  const monthStart = new Date(Date.UTC(year, month - 1, 1));
  const monthEnd = new Date(Date.UTC(year, month, 0));
  const vac = ov.entries.filter((e) => e.type === "URLAUB");
  const taken = vac.filter((e) => e.startDate <= monthEnd).reduce((s, e) => s + Number(e.days), 0);
  const takenInMonth = vac.filter((e) => e.startDate >= monthStart && e.startDate <= monthEnd).reduce((s, e) => s + Number(e.days), 0);
  if (!ov.entitlement && !ov.carryOver && !taken) return null;
  return { carryOver: ov.carryOver, entitlement: ov.entitlement, takenInMonth, taken, remaining: ov.entitlement + ov.carryOver - taken };
}

export const entitlementSchema = z.object({
  entitlementDays: decimal("Jahresurlaub", { min: 0, max: 100 }),
  carryOverDays: decimal("Resturlaub Vorjahr", { min: 0, max: 100 }),
  note: optionalText(300),
});

export async function saveEntitlement(actor: CurrentUser, employeeId: string, year: number, raw: unknown, ip: string | null) {
  assertCan(actor, "vacation.edit");
  const d = entitlementSchema.parse(raw);
  await prisma.vacationEntitlement.upsert({
    where: { employeeId_year: { employeeId, year } },
    create: { employeeId, year, entitlementDays: d.entitlementDays, carryOverDays: d.carryOverDays, note: d.note ?? null },
    update: { entitlementDays: d.entitlementDays, carryOverDays: d.carryOverDays, note: d.note ?? null },
  });
  await audit({ userId: actor.id, username: actor.username, action: "VACATION_ENTITLEMENT", entityType: "Employee", entityId: employeeId, summary: `Urlaubsanspruch ${year} gespeichert`, details: d, ipAddress: ip });
}

export const vacationEntrySchema = z
  .object({
    startDate: dateString("Von"),
    endDate: dateString("Bis"),
    days: decimal("Tage", { min: 0.5, max: 60 }),
    type: z.enum(["URLAUB", "SONDERURLAUB"]),
    note: optionalText(300),
  })
  .refine((d) => d.endDate >= d.startDate, { message: "Bis-Datum vor Von-Datum.", path: ["endDate"] })
  .refine((d) => d.startDate.slice(0, 4) === d.endDate.slice(0, 4), { message: "Urlaub bitte je Kalenderjahr getrennt erfassen.", path: ["endDate"] })
  .refine((d) => Math.round(d.days * 2) === d.days * 2, { message: "In halben Tagen.", path: ["days"] });

/** Arbeitstage Mo–Fr zwischen zwei Daten (Vorschlag; Feiertage bitte manuell abziehen). */
export function weekdaysBetween(start: Date, end: Date): number {
  let n = 0;
  for (let t = start.getTime(); t <= end.getTime(); t += 86400000) {
    const wd = new Date(t).getUTCDay();
    if (wd !== 0 && wd !== 6) n++;
  }
  return n;
}

export async function addVacationEntry(actor: CurrentUser, employeeId: string, raw: unknown, ip: string | null) {
  assertCan(actor, "vacation.edit");
  const d = vacationEntrySchema.parse(raw);
  const start = parseDateInput(d.startDate)!;
  const end = parseDateInput(d.endDate)!;
  const overlap = await prisma.vacationEntry.findFirst({ where: { employeeId, startDate: { lte: end }, endDate: { gte: start } } });
  if (overlap) throw new UserError("Der Zeitraum überschneidet sich mit einem bestehenden Eintrag.");
  const year = start.getUTCFullYear();
  await prisma.vacationEntry.create({ data: { employeeId, year, startDate: start, endDate: end, days: d.days, type: d.type, note: d.note ?? null, createdById: actor.id } });
  await audit({ userId: actor.id, username: actor.username, action: "VACATION_ADDED", entityType: "Employee", entityId: employeeId, summary: `${d.type === "URLAUB" ? "Urlaub" : "Sonderurlaub"} ${d.startDate} – ${d.endDate} (${d.days} Tage) erfasst`, ipAddress: ip });
}

export async function deleteVacationEntry(actor: CurrentUser, employeeId: string, entryId: string, ip: string | null) {
  assertCan(actor, "vacation.edit");
  const e = await prisma.vacationEntry.findFirst({ where: { id: entryId, employeeId } });
  if (!e) throw new UserError("Eintrag nicht gefunden.");
  await prisma.vacationEntry.delete({ where: { id: e.id } });
  await audit({ userId: actor.id, username: actor.username, action: "VACATION_DELETED", entityType: "Employee", entityId: employeeId, summary: `Urlaubseintrag ${e.startDate.toISOString().slice(0, 10)} gelöscht`, ipAddress: ip });
}
