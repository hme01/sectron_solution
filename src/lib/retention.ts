/**
 * Aufbewahrung von Lohnunterlagen (siehe docs/DATENSCHUTZ_SICHERHEIT.md) – gemeinsam genutzt von
 * der Server- und der Artefakt-Version: mindestens RETENTION_YEARS volle Kalenderjahre nach dem
 * Jahr der letzten Abrechnung bzw. des Austritts.
 */
export const RETENTION_YEARS = 10;

/** Erstes Kalenderjahr, in dem die Unterlagen gelöscht werden dürfen. */
export function deletableFromYear(lastPayslipYear: number, exitYear = 0): number {
  return Math.max(exitYear, lastPayslipYear) + RETENTION_YEARS + 1;
}
