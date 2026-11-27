import "server-only";
import { prisma } from "@/lib/db";
import type { CurrentUser } from "@/lib/auth/guard";
import { audit } from "@/server/audit";
import { UserError } from "@/server/action";

/**
 * Lösch- und Aufbewahrungskonzept (siehe docs/DATENSCHUTZ_SICHERHEIT.md):
 * Lohnunterlagen werden mindestens RETENTION_YEARS volle Kalenderjahre nach dem
 * Jahr der letzten Abrechnung bzw. des Austritts aufbewahrt. Erst danach schlägt
 * das System die endgültige Löschung vor; diese erfolgt nur manuell durch einen
 * Administrator und wird protokolliert.
 */
export const RETENTION_YEARS = 10;

export async function retentionCandidates(now = new Date()) {
  const currentYear = now.getUTCFullYear();
  const employees = await prisma.employee.findMany({
    where: { status: { in: ["EXITED", "ARCHIVED"] } },
    select: { id: true, personnelNumber: true, firstName: true, lastName: true, exitDate: true, payslips: { select: { year: true }, orderBy: { year: "desc" }, take: 1 } },
  });
  return employees
    .map((e) => {
      const lastYear = Math.max(e.exitDate?.getUTCFullYear() ?? 0, e.payslips[0]?.year ?? 0);
      return { ...e, lastYear, deletableFrom: lastYear + RETENTION_YEARS + 1 };
    })
    .filter((e) => e.lastYear > 0 && currentYear >= e.deletableFrom);
}

export async function purgeEmployee(actor: CurrentUser, employeeId: string, ip: string | null) {
  if (actor.roleKey !== "ADMIN") throw new UserError("Nur Administratoren dürfen Daten endgültig löschen.");
  const candidates = await retentionCandidates();
  const c = candidates.find((x) => x.id === employeeId);
  if (!c) throw new UserError("Die Aufbewahrungsfrist dieses Mitarbeiters ist noch nicht abgelaufen.");
  await prisma.$transaction(async (tx) => {
    const payslips = await tx.payslip.findMany({ where: { employeeId }, select: { id: true, pdfDocumentId: true } });
    await tx.payslip.updateMany({ where: { employeeId }, data: { supersedesId: null, pdfDocumentId: null } });
    await tx.payslip.deleteMany({ where: { employeeId } });
    await tx.document.deleteMany({ where: { OR: [{ employeeId }, { id: { in: payslips.map((p) => p.pdfDocumentId).filter((x): x is string => !!x) } }] } });
    await tx.employee.delete({ where: { id: employeeId } });
    await audit({ userId: actor.id, username: actor.username, action: "EMPLOYEE_PURGED", entityType: "Employee", entityId: employeeId, summary: `Personalakte ${c.personnelNumber} nach Ablauf der Aufbewahrungsfrist gelöscht (${payslips.length} Abrechnungen)`, ipAddress: ip }, tx);
  });
}
