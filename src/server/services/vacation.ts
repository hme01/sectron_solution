import "server-only";
import { z } from "zod";
import { assertCan, type CurrentUser } from "@/lib/auth/guard";
import { audit } from "@/server/audit";
import { UserError } from "@/server/action";
import { decimal, optionalDecimal, optionalText } from "@/lib/validation/schemas";
import { absenceDaysInMonth, saveAbsence as saveRecord, vacationAccount, weekdays, type VacationAccount } from "@/lib/records/absences";
import { log } from "@/lib/records/changes";
import { ABSENCE_TYPES, employeeName, formatDate, type Absence, type AbsenceType, type Employee, type Store } from "@/lib/records/model";
import { deleteAbsences as trashAbsences } from "@/lib/records/trash";
import { addHistory, changeRecords, readStore } from "@/server/records/store";

/**
 * Urlaub und Fehlzeiten. Das Urlaubskonto rechnet `vacationAccount` (`src/lib/records/absences.ts`):
 * Anspruch + Übertrag − genommen; je Monat zählt die abgeschlossene Abrechnung, sonst die Einträge.
 */

const isoDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Bitte ein Datum angeben.");
export const absenceSchema = z.object({
  id: z.string().default(""),
  employeeId: z.string().min(1, "Bitte einen Mitarbeiter wählen."),
  type: z.enum(Object.keys(ABSENCE_TYPES) as [AbsenceType, ...AbsenceType[]]),
  from: isoDay,
  to: isoDay,
  /** leer = Wochentage ohne Samstag und Sonntag */
  days: optionalDecimal("Arbeitstage", { min: 0.5, max: 366 }).refine((d) => d === undefined || Math.round(d * 2) === d * 2, { message: "Bitte in ganzen oder halben Tagen." }),
  note: optionalText(300),
});

/** Abwesenheit eintragen oder ändern. `settled`: Für den Zeitraum ist bereits abgerechnet. */
export async function saveAbsence(actor: CurrentUser, raw: unknown, ip: string | null): Promise<{ id: string; settled: boolean }> {
  assertCan(actor, "vacation.edit");
  const { note, days, ...input } = absenceSchema.parse(raw), d = { ...input, days: days ?? (weekdays(input.from, input.to) || 1) };
  return changeRecords(actor, (store, meta) => {
    if (d.id && !store.absences.some((a) => a.id === d.id)) throw new UserError("Der Eintrag wurde inzwischen gelöscht.");
    const saved = saveRecord(store, { ...d, ...(note ? { note } : {}) }, meta);
    const settled = store.payslips.some((p) => p.employeeId === saved.employeeId && p.status === "ABGESCHLOSSEN" && absenceDaysInMonth(saved, p.year, p.month) > 0);
    return { id: saved.id, settled };
  }, {
    after: (tx) => audit({ userId: actor.id, username: actor.username, action: d.id ? "VACATION_CHANGED" : "VACATION_ADDED", entityType: "Employee", entityId: d.employeeId, summary: `${ABSENCE_TYPES[d.type]} ${formatDate(d.from)} – ${formatDate(d.to)} (${d.days} Tage) ${d.id ? "geändert" : "erfasst"}`, ipAddress: ip }, tx),
  });
}

export async function deleteAbsences(actor: CurrentUser, ids: string[], ip: string | null): Promise<void> {
  assertCan(actor, "vacation.edit");
  await changeRecords(actor, (store, meta) => trashAbsences(store, ids, meta), {
    after: async (tx, { result }) => {
      for (const t of result) await audit({ userId: actor.id, username: actor.username, action: "VACATION_DELETED", entityType: "Employee", entityId: t.bundle.absences?.[0]?.employeeId ?? null, summary: `${t.label} in den Papierkorb gelegt`, ipAddress: ip }, tx);
    },
  });
}

export const vacationYearSchema = z.object({
  /** leer = laut Beschäftigung, bei Ein- oder Austritt im Jahr anteilig */
  entitlementDays: optionalDecimal("Jahresurlaub", { min: 0, max: 100 }),
  carryOverDays: decimal("Übertrag aus dem Vorjahr", { min: 0, max: 100 }),
});
const days = (n: number | undefined) => (n === undefined ? "laut Beschäftigung" : n.toLocaleString("de-DE"));

/** Anspruch und Übertrag eines Jahres festlegen */
export async function saveVacationYear(actor: CurrentUser, employeeId: string, year: number, raw: unknown, ip: string | null): Promise<void> {
  assertCan(actor, "vacation.edit");
  if (!Number.isInteger(year) || year < 1990 || year > 2100) throw new UserError("Ungültiges Jahr.");
  const d = vacationYearSchema.parse(raw);
  await changeRecords(actor, (store, meta) => {
    const e = store.employees.find((x) => x.id === employeeId);
    if (!e) throw new UserError("Die Personalakte gibt es nicht mehr.");
    const before = e.vacationCarryOver?.[String(year)] ?? 0;
    e.vacationCarryOver = { ...(e.vacationCarryOver ?? {}), [String(year)]: d.carryOverDays };
    const entry = { entity: "employee", entityId: employeeId, employeeId, label: employeeName(e) } as const;
    if (before !== d.carryOverDays) log(store, meta, { ...entry, field: "carryOver", header: `Resturlaub Übertrag ${year}`, from: days(before), to: days(d.carryOverDays) });
    return { entry };
  }, {
    after: async (tx, { result: { entry } }) => {
      const where = { employeeId_year: { employeeId, year } };
      const row = await tx.vacationEntitlement.findUnique({ where });
      const before = row?.entitlementDays == null ? undefined : Number(row.entitlementDays);
      const entitlementDays = d.entitlementDays ?? null;
      await tx.vacationEntitlement.upsert({ where, create: { employeeId, year, entitlementDays, carryOverDays: d.carryOverDays }, update: { entitlementDays } });
      if (before !== d.entitlementDays) await addHistory(tx, actor, { ...entry, field: "vacationDays", header: `Urlaubsanspruch ${year}`, from: days(before), to: days(d.entitlementDays) });
      await audit({ userId: actor.id, username: actor.username, action: "VACATION_ENTITLEMENT", entityType: "Employee", entityId: employeeId, summary: `Urlaubsanspruch ${year} gespeichert`, details: d, ipAddress: ip }, tx);
    },
  });
}

export interface AbsenceItem extends Absence { name: string }
export interface AccountRow extends Omit<VacationAccount, "months"> { id: string; name: string; /** Urlaubstage pro Jahr sind nicht hinterlegt */ unknown: boolean }
const unknownEntitlement = (e: Employee, year: number) => (e.employment.vacationDaysPerYear ?? null) === null && e.vacationEntitlement?.[String(year)] === undefined;

/** Urlaubskonten und Einträge eines Jahres */
export async function vacationOverview(actor: CurrentUser, year: number): Promise<{ rows: AccountRow[]; absences: AbsenceItem[]; people: { id: string; name: string }[] }> {
  assertCan(actor, "vacation.view");
  const store = await readStore(), names = new Map(store.employees.map((e) => [e.id, employeeName(e)]));
  const people = store.employees.filter((e) => !e.archived).sort((a, b) => employeeName(a).localeCompare(employeeName(b), "de"));
  return {
    rows: people.filter((e) => !e.exitDate || e.exitDate >= `${year}-01-01`).map((e) => {
      const { months, ...account } = vacationAccount(store, e, year);
      void months;
      return { id: e.id, name: employeeName(e), unknown: unknownEntitlement(e, year), ...account };
    }),
    absences: store.absences.filter((a) => a.from.slice(0, 4) <= String(year) && a.to.slice(0, 4) >= String(year)).map((a) => ({ ...a, name: names.get(a.employeeId) ?? "" })).sort((a, b) => b.from.localeCompare(a.from)),
    people: people.map((e) => ({ id: e.id, name: employeeName(e) })),
  };
}

/** Urlaubskonto und Einträge einer Personalakte (`store` nach den Rechten des Benutzers gefiltert) */
export function employeeVacation(store: Store, e: Employee, year: number) {
  return {
    account: vacationAccount(store, e, year), unknown: unknownEntitlement(e, year), entitlementOverride: e.vacationEntitlement?.[String(year)] ?? null,
    absences: store.absences.filter((a) => a.employeeId === e.id).map((a) => ({ ...a, name: employeeName(e) })).sort((a, b) => b.from.localeCompare(a.from)),
  };
}
