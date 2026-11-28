import type { PayrollResult } from "./engine/types";

/**
 * Kumulierte Werte für die Lohnabrechnung (SV-/Steuertage je Zweig, AN-Beiträge je Zweig),
 * die über die Jahreswerte der Engine (`ytdAfter`) hinausgehen. Reine Summation bereits
 * berechneter Ergebnisse – keine eigene Berechnungslogik.
 */
export interface BranchDays {
  kv: number;
  rv: number;
  av: number;
  pv: number;
  /** Steuertage (nur bei individueller Lohnsteuer) */
  tax: number;
}

export interface PayslipCumulative {
  month: BranchDays;
  year: BranchDays;
  /** AN-Beiträge je Zweig im Kalenderjahr bis einschließlich Abrechnungsmonat */
  employee: { kv: number; rv: number; av: number; pv: number };
}

/** SV-Tage je Zweig: nur Zweige mit beitragspflichtigem Entgelt im Monat zählen. */
export function branchDays(r: PayrollResult): BranchDays {
  const days = (gross: number) => (gross > 0 ? r.period.svDays : 0);
  return {
    kv: days(r.sv.kv.gross),
    rv: days(r.sv.rv.gross),
    av: days(r.sv.av.gross),
    pv: days(r.sv.pv.gross),
    tax: r.taxMethod === "INDIVIDUAL" ? r.period.taxDays : 0,
  };
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * @param previous abgeschlossene (gültige) Abrechnungen desselben Jahres vor dem Abrechnungsmonat
 * @param current  Ergebnis des Abrechnungsmonats
 */
export function payslipCumulative(previous: PayrollResult[], current: PayrollResult): PayslipCumulative {
  const month = branchDays(current);
  const year: BranchDays = { ...month };
  const employee = { kv: current.sv.kv.employee, rv: current.sv.rv.employee, av: current.sv.av.employee, pv: current.sv.pv.employee };
  for (const r of previous) {
    const d = branchDays(r);
    year.kv += d.kv;
    year.rv += d.rv;
    year.av += d.av;
    year.pv += d.pv;
    year.tax += d.tax;
    employee.kv += r.sv.kv.employee;
    employee.rv += r.sv.rv.employee;
    employee.av += r.sv.av.employee;
    employee.pv += r.sv.pv.employee;
  }
  return { month, year, employee: { kv: round2(employee.kv), rv: round2(employee.rv), av: round2(employee.av), pv: round2(employee.pv) } };
}
