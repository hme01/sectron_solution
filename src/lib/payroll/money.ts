import Decimal from "decimal.js";

/**
 * Geldrechnung mit Dezimalarithmetik (keine Gleitkommafehler).
 * Rundungsregeln:
 *  - round2: kaufmännisch auf Cent (Sozialversicherungsbeiträge, Entgelte)
 *  - floor2: Abrundung auf volle Cent (Kirchensteuer, Pauschsteuer)
 */
export const Dec = Decimal.clone({ precision: 40, rounding: Decimal.ROUND_HALF_UP });
export type Dec = Decimal;

export const d = (v: Decimal.Value | null | undefined): Decimal => new Dec(v ?? 0);

export const round2 = (v: Decimal.Value): Decimal => new Dec(v).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
export const floor2 = (v: Decimal.Value): Decimal => new Dec(v).toDecimalPlaces(2, Decimal.ROUND_DOWN);
export const pct = (base: Decimal.Value, percent: Decimal.Value): Decimal => new Dec(base).times(percent).div(100);
export const min = (a: Decimal.Value, b: Decimal.Value): Decimal => Dec.min(a, b);
export const max = (a: Decimal.Value, b: Decimal.Value): Decimal => Dec.max(a, b);
export const sum = (values: Decimal.Value[]): Decimal => values.reduce<Decimal>((acc, v) => acc.plus(v), new Dec(0));

/** Zahl mit 2 Nachkommastellen für JSON/Speicherung. */
export const num = (v: Decimal.Value): number => round2(v).toNumber();
