/**
 * Lohnsteuer nach amtlichem Programmablaufplan (PAP) – jahresabhängige Auswahl.
 *
 * Alle Geldbeträge der PAP-Schnittstelle sind in CENT. Diese Hülle nimmt Euro-
 * Werte als BigDecimal/number entgegen und liefert Euro-Ergebnisse zurück.
 */
import { BigDecimal } from "./bigdecimal";
import { lohnsteuer2025, PAP_META as META_2025 } from "./generated/Lohnsteuer2025";
import { lohnsteuer2026, PAP_META as META_2026 } from "./generated/Lohnsteuer2026";

/** Lohnzahlungszeitraum: 1 = Jahr, 2 = Monat, 3 = Woche, 4 = Tag */
export type Lzz = 1 | 2 | 3 | 4;

export interface PapInput {
  /** Kalenderjahr, in dem der Lohnzahlungszeitraum endet */
  year: number;
  lzz: Lzz;
  /** Steuerpflichtiger laufender Arbeitslohn im LZZ (Euro) */
  re4: number;
  taxClass: 1 | 2 | 3 | 4 | 5 | 6;
  /** Zahl der Kinderfreibeträge */
  childAllowances: number;
  /** Kirchensteuerpflicht (R=1) */
  church: boolean;
  /** Kassenindividueller KV-Zusatzbeitrag in Prozent */
  kvAdditionalRate: number;
  /** 0 = gesetzlich, 1 = ausschließlich privat krankenversichert */
  pkv: 0 | 1;
  /** Beiträge zur privaten Basiskranken-/Pflegepflichtversicherung (Monatsbetrag, Euro) */
  pkpv?: number;
  /** Arbeitgeberzuschuss zur privaten Basiskranken-/Pflegepflichtversicherung (Monatsbetrag, Euro) */
  pkpvagz?: number;
  /** 1 = Beschäftigungsort Sachsen (PV-Sonderregel) */
  pvSaxony: boolean;
  /** 1 = Beitragszuschlag für Kinderlose */
  pvChildless: boolean;
  /** Anzahl Beitragsabschläge PV (Kinder 2–5 unter 25) */
  pvReductionChildren: number;
  /** 0 = RV-pflichtig (allgemeine BBG), 1 = nicht RV-pflichtig */
  krv: 0 | 1;
  /** 0 = AV-pflichtig, 1 = nicht AV-pflichtig */
  alv: 0 | 1;
  /** Freibetrag bzw. Hinzurechnungsbetrag für den LZZ (Euro) */
  lzzFreibetrag?: number;
  lzzHinzurechnung?: number;
  /** 1 = 64. Lebensjahr vor Beginn des Kalenderjahres vollendet (Altersentlastungsbetrag) */
  alter1?: 0 | 1;
  /** Auf die Vollendung des 64. Lebensjahres folgendes Kalenderjahr */
  ajahr?: number;
  /** Faktorverfahren (nur Steuerklasse IV) */
  factor?: number | null;
  /** Sonstiger Bezug (Euro) */
  sonstb?: number;
  /** Voraussichtlicher Jahresarbeitslohn ohne sonstige Bezüge (Euro) – Pflicht bei sonstb */
  jre4?: number;
  /** Jahresfreibetrag/Hinzurechnung für sonstige Bezüge (Euro) */
  jfreib?: number;
  jhinzu?: number;
}

export interface PapResult {
  /** Lohnsteuer für den LZZ (Euro) */
  lst: number;
  /** Solidaritätszuschlag für den LZZ (Euro) */
  soli: number;
  /** Bemessungsgrundlage für die Kirchenlohnsteuer (Euro) */
  bk: number;
  /** Lohnsteuer/Soli/KiSt-Bemessung für sonstige Bezüge (Euro) */
  sts: number;
  solzs: number;
  bks: number;
  papName: string;
  papVersion: string;
}

const PAP: Record<number, { fn: typeof lohnsteuer2026; meta: typeof META_2026 | typeof META_2025 }> = {
  2025: { fn: lohnsteuer2025 as unknown as typeof lohnsteuer2026, meta: META_2025 },
  2026: { fn: lohnsteuer2026, meta: META_2026 },
};

export function supportedTaxYears(): number[] {
  return Object.keys(PAP).map(Number).sort();
}

export function papMeta(year: number) {
  return PAP[year]?.meta ?? null;
}

const cent = (euro: number | undefined): BigDecimal =>
  BigDecimal.valueOf(Math.round((euro ?? 0) * 100));

const euro = (c: BigDecimal): number => Number(c.toString()) / 100;

export function calculateLohnsteuer(i: PapInput): PapResult {
  const entry = PAP[i.year];
  if (!entry) throw new Error(`Für das Jahr ${i.year} ist kein Programmablaufplan hinterlegt`);
  const factor = i.taxClass === 4 && i.factor && i.factor > 0 && i.factor < 1 ? i.factor : null;
  const out = entry.fn({
    LZZ: i.lzz,
    RE4: cent(i.re4),
    STKL: i.taxClass,
    ZKF: BigDecimal.valueOf(i.taxClass === 5 || i.taxClass === 6 ? 0 : i.childAllowances),
    R: i.church ? 1 : 0,
    KVZ: BigDecimal.valueOf(i.kvAdditionalRate.toFixed(2)),
    PKV: i.pkv,
    PKPV: cent(i.pkpv),
    PKPVAGZ: cent(i.pkpvagz),
    PVS: i.pvSaxony ? 1 : 0,
    PVZ: i.pvChildless ? 1 : 0,
    PVA: BigDecimal.valueOf(i.pvReductionChildren),
    KRV: i.krv,
    ALV: i.alv,
    LZZFREIB: cent(i.lzzFreibetrag),
    LZZHINZU: cent(i.lzzHinzurechnung),
    ALTER1: i.alter1 ?? 0,
    AJAHR: i.ajahr ?? 0,
    af: factor ? 1 : 0,
    f: factor ?? 1,
    SONSTB: cent(i.sonstb),
    JRE4: cent(i.jre4),
    JFREIB: cent(i.jfreib),
    JHINZU: cent(i.jhinzu),
  });
  return {
    lst: euro(out.LSTLZZ),
    soli: euro(out.SOLZLZZ),
    bk: euro(out.BK),
    sts: euro(out.STS),
    solzs: euro(out.SOLZS),
    bks: euro(out.BKS),
    papName: entry.meta.name,
    papVersion: `${entry.meta.version} (${entry.meta.stand})`,
  };
}
