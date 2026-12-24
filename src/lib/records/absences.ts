/** Abwesenheiten und Urlaubskonto. */
import { ABSENCE_TYPES, UserError, employeeName, formatDate, isoDate, lastDayOfMonth, monthEnd, monthStart, newId, type Absence, type AbsenceType, type ChangeMeta, type Employee, type Store } from "./model";
import { log } from "./changes";
import { periodAt } from "./periods";

/** Arbeitstage Montag–Freitag zwischen zwei Daten (Feiertage sind nicht berücksichtigt). */
export function weekdays(from: string, to: string): number {
  let n = 0;
  for (let t = Date.parse(`${from}T00:00:00Z`); t <= Date.parse(`${to}T00:00:00Z`); t += 86_400_000) {
    const d = new Date(t).getUTCDay();
    if (d !== 0 && d !== 6) n++;
  }
  return n;
}

/** Anteil einer Abwesenheit im Monat (monatsübergreifende Einträge werden nach Arbeitstagen verteilt). */
export function absenceDaysInMonth(a: Absence, year: number, month: number): number {
  const start = monthStart(year, month), end = monthEnd(year, month);
  if (a.to < start || a.from > end) return 0;
  if (a.from >= start && a.to <= end) return a.days;
  const total = weekdays(a.from, a.to);
  if (!total) return 0;
  // fortlaufend auf halbe Tage runden, damit die Summe über alle Monate genau stimmt
  const upTo = (date: string) => Math.round((a.days * weekdays(a.from, date < a.to ? date : a.to)) / total * 2) / 2;
  const before = a.from >= start ? 0 : upTo(isoDate(month === 1 ? year - 1 : year, month === 1 ? 12 : month - 1, lastDayOfMonth(month === 1 ? year - 1 : year, month === 1 ? 12 : month - 1)));
  return upTo(end) - before;
}

export function monthAbsences(store: Store, employeeId: string, year: number, month: number): Record<AbsenceType, number> {
  const sum: Record<AbsenceType, number> = { URLAUB: 0, SONDERURLAUB: 0, KRANK: 0, SONSTIGES: 0 };
  for (const a of store.absences) if (a.employeeId === employeeId) sum[a.type] += absenceDaysInMonth(a, year, month);
  return sum;
}

export interface VacationAccount {
  entitlement: number; carryOver: number;
  /** Aus abgeschlossenen Abrechnungen, sonst aus eingetragenen Abwesenheiten */
  taken: number;
  /** davon noch nicht abgerechnet */
  planned: number;
  remaining: number;
  months: { month: number; days: number; settled: boolean }[];
}

/**
 * Urlaubskonto eines Jahres. Je Monat zählt genau eine Quelle: die abgeschlossene Abrechnung,
 * sonst die eingetragenen Abwesenheiten – dadurch wird nichts doppelt gezählt.
 */
export function vacationAccount(store: Store, e: Employee, year: number): VacationAccount {
  const entitlement = e.vacationEntitlement?.[String(year)] ?? (periodAt(e, "employment", isoDate(year, 12, 31)).value as Employee["employment"]).vacationDaysPerYear ?? 0;
  const carryOver = e.vacationCarryOver?.[String(year)] ?? 0;
  const months = Array.from({ length: 12 }, (_, i) => {
    const p = store.payslips.find((x) => x.employeeId === e.id && x.year === year && x.month === i + 1 && x.status === "ABGESCHLOSSEN");
    return { month: i + 1, days: p ? p.input.time.vacationDays ?? 0 : monthAbsences(store, e.id, year, i + 1).URLAUB, settled: !!p };
  });
  const taken = months.reduce((s, m) => s + m.days, 0);
  const planned = months.filter((m) => !m.settled).reduce((s, m) => s + m.days, 0);
  return { entitlement, carryOver, taken, planned, remaining: entitlement + carryOver - taken, months };
}

export function saveAbsence(store: Store, a: Absence, meta: ChangeMeta): Absence {
  const e = store.employees.find((x) => x.id === a.employeeId);
  if (!e) throw new UserError("Bitte einen Mitarbeiter wählen.");
  if (!a.from || !a.to) throw new UserError("Bitte Beginn und Ende angeben.");
  if (a.to < a.from) throw new UserError("Das Ende liegt vor dem Beginn.");
  if (Date.parse(a.to) - Date.parse(a.from) > 370 * 86_400_000) throw new UserError("Der Zeitraum ist länger als ein Jahr – bitte aufteilen.");
  if (!Number.isFinite(a.days) || a.days <= 0 || a.days > 366) throw new UserError("Bitte die Anzahl der Tage angeben.");
  const overlap = store.absences.find((x) => x.id !== a.id && x.employeeId === a.employeeId && x.from <= a.to && x.to >= a.from);
  if (overlap) throw new UserError(`Überschneidung mit ${ABSENCE_TYPES[overlap.type]} vom ${formatDate(overlap.from)} bis ${formatDate(overlap.to)}.`);
  const text = (x: Absence) => `${ABSENCE_TYPES[x.type]} ${formatDate(x.from)} – ${formatDate(x.to)} (${String(x.days).replace(".", ",")} Tage)`;
  const saved = { ...a, id: a.id || newId("abw") };
  const k = store.absences.findIndex((x) => x.id === saved.id);
  log(store, meta, { entity: "absence", entityId: saved.id, employeeId: e.id, label: employeeName(e), field: "*", header: "Abwesenheit", from: k >= 0 ? text(store.absences[k]!) : "", to: text(saved) });
  if (k >= 0) store.absences[k] = saved;
  else store.absences.push(saved);
  return saved;
}

/**
 * Anteiliger Jahresurlaub bei Ein- oder Austritt im Jahr (volle Monate, § 5 BUrlG vereinfacht), 0 außerhalb
 * der Beschäftigung, `null` in vollen Jahren (dann gilt der Anspruch laut Beschäftigung).
 */
export function proRataEntitlement(e: Employee, year: number): number | null {
  if (!e.entryDate) return null;
  const y = (iso: string) => Number(iso.slice(0, 4)), m = (iso: string) => Number(iso.slice(5, 7)), d = (iso: string) => Number(iso.slice(8, 10));
  const start = y(e.entryDate) === year ? m(e.entryDate) - 1 + (d(e.entryDate) === 1 ? 0 : 1) : y(e.entryDate) > year ? 12 : 0;
  const end = e.exitDate && y(e.exitDate) === year ? m(e.exitDate) - 1 + (d(e.exitDate) >= 28 ? 1 : 0) : e.exitDate && y(e.exitDate) < year ? 0 : 12;
  const months = Math.max(0, end - start);
  if (months >= 12) return null;
  const days = (periodAt(e, "employment", isoDate(year, 12, 31)).value as Employee["employment"]).vacationDaysPerYear ?? 0;
  return Math.ceil((days * months) / 12 * 2) / 2;
}
