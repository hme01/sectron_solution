import "server-only";
import { WITH_TRASH, prisma } from "@/lib/db";
import type { CurrentUser } from "@/lib/auth/guard";
import { audit } from "@/server/audit";
import { UserError } from "@/server/action";
import { deletableFromYear, RETENTION_YEARS } from "@/lib/retention";
import { eraseEmployees } from "./erase";

/**
 * Lösch- und Aufbewahrungskonzept (siehe docs/DATENSCHUTZ_SICHERHEIT.md):
 * Lohnunterlagen werden mindestens RETENTION_YEARS volle Kalenderjahre nach dem
 * Jahr der letzten Abrechnung bzw. des Austritts aufbewahrt. Abgeschlossene (und
 * korrigierte) Abrechnungen lassen sich vorher nicht mit der normalen Löschfunktion
 * entfernen, sondern nur nach einem vollständigen, verschlüsselten Archiv-Export
 * über die gesonderte Bereinigung.
 */
export { RETENTION_YEARS };

export interface RetentionInfo {
  /** Abgeschlossene bzw. korrigierte Abrechnungen */
  payslips: number;
  /** Ab diesem Kalenderjahr normal löschbar */
  deletableFrom: number;
  /** Aufbewahrungsfrist läuft noch */
  bound: boolean;
}

/** Aufbewahrungsstand je Mitarbeiter (nur solche mit abgeschlossenen Abrechnungen). */
export async function retentionInfo(employeeIds?: string[], now = new Date()): Promise<Map<string, RetentionInfo>> {
  const rows = await prisma.payslip.groupBy({
    by: ["employeeId"],
    where: { status: { in: ["FINALIZED", "CORRECTED"] }, ...(employeeIds ? { employeeId: { in: employeeIds } } : {}) },
    _max: { year: true },
    _count: { _all: true },
  });
  if (!rows.length) return new Map();
  const exits = await prisma.employee.findMany({ where: { id: { in: rows.map((r) => r.employeeId) }, ...WITH_TRASH }, select: { id: true, exitDate: true } });
  const currentYear = now.getUTCFullYear();
  return new Map(rows.map((r) => {
    const exit = exits.find((e) => e.id === r.employeeId)?.exitDate?.getUTCFullYear() ?? 0;
    const deletableFrom = deletableFromYear(r._max.year ?? 0, exit);
    return [r.employeeId, { payslips: r._count._all, deletableFrom, bound: currentYear < deletableFrom }];
  }));
}

export async function retentionBoundIds(employeeIds: string[], now = new Date()): Promise<Set<string>> {
  if (!employeeIds.length) return new Set();
  const info = await retentionInfo(employeeIds, now);
  return new Set([...info].filter(([, v]) => v.bound).map(([id]) => id));
}

export async function retentionCandidates(now = new Date()) {
  const currentYear = now.getUTCFullYear();
  const employees = await prisma.employee.findMany({
    // auch endgültig gelöschte Personalakten, deren Abrechnungen noch aufbewahrt sind
    where: { status: { in: ["EXITED", "ARCHIVED"] }, trashId: null },
    select: { id: true, personnelNumber: true, firstName: true, lastName: true, exitDate: true, payslips: { select: { year: true }, orderBy: { year: "desc" }, take: 1 } },
  });
  return employees
    .map((e) => {
      const lastYear = Math.max(e.exitDate?.getUTCFullYear() ?? 0, e.payslips[0]?.year ?? 0);
      return { ...e, lastYear, deletableFrom: deletableFromYear(lastYear) };
    })
    .filter((e) => e.lastYear > 0 && currentYear >= e.deletableFrom);
}

export async function purgeEmployee(actor: CurrentUser, employeeId: string, ip: string | null) {
  if (actor.roleKey !== "ADMIN") throw new UserError("Nur Administratoren dürfen Daten endgültig löschen.");
  const candidates = await retentionCandidates();
  if (!candidates.some((x) => x.id === employeeId)) throw new UserError("Die Aufbewahrungsfrist dieses Mitarbeiters ist noch nicht abgelaufen.");
  await prisma.$transaction(async (tx) => {
    const erased = await eraseEmployees(tx, [employeeId]);
    await audit({ userId: actor.id, username: actor.username, action: "EMPLOYEE_PURGED", entityType: "Employee", entityId: employeeId, summary: `Personalakte nach Ablauf der Aufbewahrungsfrist gelöscht (${erased.payslips} Abrechnungen)`, ipAddress: ip }, tx);
  }, { timeout: 60_000 });
}
