/**
 * Jahreswerte (kumulierte Vorwerte) aus abgeschlossenen Abrechnungen – rein funktional,
 * damit Server (Datenbank) und Artefakt-Version (lokale Datei) dieselbe Summierung nutzen.
 */
import { EMPTY_YTD, type PayrollResult, type YearToDate } from "./engine/types";

/** Summiert die Ergebnisse abgeschlossener Abrechnungen eines Jahres (ohne Vollständigkeitsprüfung). */
export function sumYearToDate(results: PayrollResult[]): YearToDate {
  const ytd: YearToDate = { ...EMPTY_YTD };
  for (const res of results) {
    if (!res) continue;
    ytd.months += 1;
    ytd.svDays += res.period.svDays;
    ytd.grossTotal += res.totals.grossTotal;
    if (res.taxMethod === "INDIVIDUAL") {
      ytd.taxLaufend += res.totals.taxLaufend;
      ytd.taxSonstig += res.totals.taxSonstig;
    }
    ytd.kvGross += res.sv.kv.gross;
    ytd.rvGross += res.sv.rv.gross;
    ytd.avGross += res.sv.av.gross;
    ytd.pvGross += res.sv.pv.gross;
    ytd.incomeTax += res.tax.incomeTax + res.tax.incomeTaxOther;
    ytd.solidarity += res.tax.solidarity + res.tax.solidarityOther;
    ytd.churchTax += res.tax.churchTax + res.tax.churchTaxOther;
    ytd.flatTax += res.employer.flatTaxMinijob + (res.employer.flatTaxShortTerm ?? 0) + res.employer.flatTaxOther;
    ytd.svEmployee += res.sv.employeeTotal;
    ytd.svEmployer += res.sv.employerTotal;
    ytd.taxFree += res.totals.taxFree;
    ytd.netPay += res.net.netEarnings;
    ytd.payout += res.net.payout;
    ytd.employerCost += res.employer.totalCost;
  }
  for (const k of Object.keys(ytd) as (keyof YearToDate)[]) {
    if (typeof ytd[k] === "number") (ytd[k] as number) = Math.round((ytd[k] as number) * 100) / 100;
  }
  return ytd;
}

/**
 * Anzahl der Monate, die vor `beforeMonth` abgerechnet sein müssten (seit Eintritt bzw. Jahresbeginn).
 * `entryDate` als YYYY-MM-DD.
 */
export function expectedPriorMonths(entryDate: string, year: number, beforeMonth: number): number {
  const entryYear = Number(entryDate.slice(0, 4));
  const entryMonth = Number(entryDate.slice(5, 7));
  const firstMonth = entryYear === year ? entryMonth : entryYear < year ? 1 : beforeMonth;
  return Math.max(0, beforeMonth - firstMonth);
}

/**
 * Märzklausel: Einmalzahlungen, die in früheren Monaten des laufenden Jahres bereits dem Vorjahr
 * zugeordnet wurden, erhöhen die Vorjahres-Beitragsbemessungsgrundlagen.
 */
export function addPreviousYearAssignments(ytd: YearToDate, earlierThisYear: PayrollResult[]): YearToDate {
  const out = { ...ytd };
  for (const r of earlierThisYear) {
    const otp = r?.sv.oneTimePayment;
    if (otp?.assignedToPreviousYear) {
      out.kvGross += otp.kv;
      out.rvGross += otp.rv;
    }
  }
  return out;
}
