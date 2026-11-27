/** Länderspezifische Kirchensteuersätze (unverändert seit Jahren). */
export const CHURCH_RATE = {
  BW: 8, BY: 8, BE: 9, BB: 9, HB: 9, HH: 9, HE: 9, MV: 9, NI: 9, NW: 9, RP: 9, SL: 9, SN: 9, ST: 9, SH: 9, TH: 9,
} as const;

/**
 * Kirchensteuer bei Pauschalierung der Lohnsteuer – vereinfachtes Verfahren
 * (gleichlautende Ländererlasse). VOR PRODUKTIVEM EINSATZ PRÜFEN.
 */
export const CHURCH_RATE_FLAT = {
  BW: 5.5, BY: 7, BE: 5, BB: 5, HB: 7, HH: 4, HE: 7, MV: 5, NI: 6, NW: 7, RP: 7, SL: 7, SN: 5, ST: 5, SH: 6, TH: 5,
} as const;

export const SFN_LIMITS = {
  /** § 3b Abs. 2 EStG: Grundlohn höchstens 50 €/Std. für die Steuerfreiheit */
  taxBaseMaxHourly: 50,
  /** § 1 Abs. 1 Satz 1 Nr. 1 SvEV: SV-Freiheit nur bis Grundlohn 25 €/Std. */
  svBaseMaxHourly: 25,
  /** § 3b Abs. 1 EStG: steuerfreie Höchstsätze in % des Grundlohns */
  maxPercent: { SONNTAG: 50, FEIERTAG: 125, FEIERTAG_SPEZIAL: 150, NACHT: 25, NACHT_0_4: 40 },
} as const;
