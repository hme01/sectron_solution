/**
 * Lohnarten-Katalog: Kategorien, steuer-/SV-rechtliche Behandlung und
 * Standard-Lohnarten (werden beim Seed angelegt und sind in der Oberfläche
 * erweiterbar).
 */
export const WAGE_CATEGORIES = {
  GRUNDLOHN: "Grundlohn (Stunden)",
  GEHALT: "Gehalt",
  MEHRARBEIT: "Mehrarbeit / Überstunden",
  FORTZAHLUNG: "Urlaubs-/Krankheitsentgelt",
  ZUSCHLAG: "Zuschlag",
  SONDERZAHLUNG: "Sonderzahlung",
  BONUS: "Bonus / Prämie",
  PROVISION: "Provision",
  FAHRTKOSTEN: "Fahrtkostenzuschuss",
  SACHBEZUG: "Sachbezug",
  SONSTIGES: "Sonstiger Bezug",
  NETTOBEZUG: "Nettobezug",
  NETTOABZUG: "Nettoabzug",
} as const;
export type WageCategory = keyof typeof WAGE_CATEGORIES;

export const TAX_TREATMENTS = {
  LAUFEND: "steuerpflichtig – laufender Bezug",
  SONSTIGER_BEZUG: "steuerpflichtig – sonstiger Bezug (Einmalzahlung)",
  STEUERFREI: "steuerfrei",
  PAUSCHAL: "pauschal versteuert (Arbeitgeber)",
  SFN: "SFN-Zuschlag § 3b EStG (steuerfrei bis Höchstgrenzen)",
  FREIGRENZE_50: "Sachbezug – 50-€-Freigrenze § 8 Abs. 2 EStG",
  NETTO: "Netto-Be-/Abzug (keine Steuer)",
} as const;
export type TaxTreatment = keyof typeof TAX_TREATMENTS;

export const SV_TREATMENTS = {
  LAUFEND: "SV-pflichtig – laufendes Entgelt",
  EINMALIG: "SV-pflichtig – einmalig gezahltes Entgelt",
  FREI: "SV-frei",
  SFN: "SFN-Zuschlag (SV-frei bis Grundlohn 25 €/Std.)",
  FREIGRENZE_50: "Sachbezug – 50-€-Freigrenze",
  NETTO: "Netto-Be-/Abzug (keine SV)",
} as const;
export type SvTreatment = keyof typeof SV_TREATMENTS;

export const SFN_KINDS = {
  SONNTAG: "Sonntagsarbeit (bis 50 %)",
  FEIERTAG: "Feiertagsarbeit (bis 125 %)",
  FEIERTAG_SPEZIAL: "24.12. ab 14 Uhr, 25./26.12., 1.5. (bis 150 %)",
  NACHT: "Nachtarbeit 20–6 Uhr (bis 25 %)",
  NACHT_0_4: "Nachtarbeit 0–4 Uhr bei Beginn vor 0 Uhr (bis 40 %)",
} as const;
export type SfnKind = keyof typeof SFN_KINDS;

export const UNITS = { STD: "Std", TAG: "Tage", EUR: "EUR", KM: "km", STK: "Stk" } as const;

export interface WageTypeDef {
  code: string;
  name: string;
  category: WageCategory;
  unit: keyof typeof UNITS;
  taxTreatment: TaxTreatment;
  svTreatment: SvTreatment;
  flatTaxRate?: number;
  sfnKind?: SfnKind;
  defaultPercent?: number;
  description?: string;
  sortOrder: number;
}

/** Systemlohnarten – Codes werden vom Abrechnungsassistenten verwendet. */
export const SYSTEM_WAGE_CODES = {
  HOURLY: "100",
  HOURLY_MINIJOB: "102",
  OVERTIME: "110",
  VACATION_PAY: "120",
  SICK_PAY: "130",
  SALARY: "200",
  SUNDAY: "300",
  PKV_SUBSIDY: "450",
  PPV_SUBSIDY: "451",
  HOLIDAY: "310",
  NIGHT: "320",
} as const;

export const DEFAULT_WAGE_TYPES: WageTypeDef[] = [
  { code: "100", name: "Stundenlohn", category: "GRUNDLOHN", unit: "STD", taxTreatment: "LAUFEND", svTreatment: "LAUFEND", sortOrder: 10 },
  { code: "102", name: "Stundenlohn Minijob", category: "GRUNDLOHN", unit: "STD", taxTreatment: "LAUFEND", svTreatment: "LAUFEND", sortOrder: 11 },
  { code: "110", name: "Mehrarbeit / Überstunden", category: "MEHRARBEIT", unit: "STD", taxTreatment: "LAUFEND", svTreatment: "LAUFEND", sortOrder: 20 },
  { code: "120", name: "Urlaubsentgelt", category: "FORTZAHLUNG", unit: "STD", taxTreatment: "LAUFEND", svTreatment: "LAUFEND", sortOrder: 30, description: "Fortzahlung bei Urlaub (Stundenlöhner)" },
  { code: "130", name: "Entgeltfortzahlung Krankheit", category: "FORTZAHLUNG", unit: "STD", taxTreatment: "LAUFEND", svTreatment: "LAUFEND", sortOrder: 31, description: "Entgeltfortzahlung (Stundenlöhner), max. 6 Wochen" },
  { code: "200", name: "Gehalt", category: "GEHALT", unit: "EUR", taxTreatment: "LAUFEND", svTreatment: "LAUFEND", sortOrder: 5 },
  { code: "300", name: "Sonntagszuschlag", category: "ZUSCHLAG", unit: "STD", taxTreatment: "SFN", svTreatment: "SFN", sfnKind: "SONNTAG", defaultPercent: 50, sortOrder: 40 },
  { code: "310", name: "Feiertagszuschlag", category: "ZUSCHLAG", unit: "STD", taxTreatment: "SFN", svTreatment: "SFN", sfnKind: "FEIERTAG", defaultPercent: 125, sortOrder: 41 },
  { code: "315", name: "Feiertagszuschlag (Weihnachten/1. Mai)", category: "ZUSCHLAG", unit: "STD", taxTreatment: "SFN", svTreatment: "SFN", sfnKind: "FEIERTAG_SPEZIAL", defaultPercent: 150, sortOrder: 42 },
  { code: "320", name: "Nachtzuschlag", category: "ZUSCHLAG", unit: "STD", taxTreatment: "SFN", svTreatment: "SFN", sfnKind: "NACHT", defaultPercent: 25, sortOrder: 43 },
  { code: "325", name: "Nachtzuschlag 0–4 Uhr", category: "ZUSCHLAG", unit: "STD", taxTreatment: "SFN", svTreatment: "SFN", sfnKind: "NACHT_0_4", defaultPercent: 40, sortOrder: 44 },
  { code: "330", name: "Überstundenzuschlag", category: "ZUSCHLAG", unit: "STD", taxTreatment: "LAUFEND", svTreatment: "LAUFEND", defaultPercent: 25, sortOrder: 45 },
  { code: "400", name: "Weihnachtsgeld", category: "SONDERZAHLUNG", unit: "EUR", taxTreatment: "SONSTIGER_BEZUG", svTreatment: "EINMALIG", sortOrder: 50 },
  { code: "410", name: "Urlaubsgeld", category: "SONDERZAHLUNG", unit: "EUR", taxTreatment: "SONSTIGER_BEZUG", svTreatment: "EINMALIG", sortOrder: 51 },
  { code: "420", name: "Prämie / Bonus", category: "BONUS", unit: "EUR", taxTreatment: "SONSTIGER_BEZUG", svTreatment: "EINMALIG", sortOrder: 52 },
  { code: "430", name: "Provision (laufend)", category: "PROVISION", unit: "EUR", taxTreatment: "LAUFEND", svTreatment: "LAUFEND", sortOrder: 53 },
  { code: "450", name: "AG-Zuschuss Krankenversicherung", category: "SONSTIGES", unit: "EUR", taxTreatment: "STEUERFREI", svTreatment: "FREI", sortOrder: 56, description: "Automatisch bei privat Versicherten (§ 257 SGB V, § 3 Nr. 62 EStG)" },
  { code: "451", name: "AG-Zuschuss Pflegeversicherung", category: "SONSTIGES", unit: "EUR", taxTreatment: "STEUERFREI", svTreatment: "FREI", sortOrder: 57, description: "Automatisch bei privat Versicherten (§ 61 SGB XI, § 3 Nr. 62 EStG)" },
  { code: "500", name: "Fahrtkostenzuschuss (pauschal 15 %)", category: "FAHRTKOSTEN", unit: "EUR", taxTreatment: "PAUSCHAL", svTreatment: "FREI", flatTaxRate: 15, sortOrder: 60, description: "§ 40 Abs. 2 Satz 2 EStG – max. Entfernungspauschale" },
  { code: "510", name: "Deutschlandticket / Jobticket (steuerfrei)", category: "FAHRTKOSTEN", unit: "EUR", taxTreatment: "STEUERFREI", svTreatment: "FREI", sortOrder: 61, description: "§ 3 Nr. 15 EStG – zusätzlich zum ohnehin geschuldeten Lohn" },
  { code: "600", name: "Sachbezug (50-€-Freigrenze)", category: "SACHBEZUG", unit: "EUR", taxTreatment: "FREIGRENZE_50", svTreatment: "FREIGRENZE_50", sortOrder: 70, description: "z. B. Gutscheine/Tankkarte – Freigrenze 50 € monatlich" },
  { code: "610", name: "Sachbezug (steuerpflichtig)", category: "SACHBEZUG", unit: "EUR", taxTreatment: "LAUFEND", svTreatment: "LAUFEND", sortOrder: 71 },
  { code: "700", name: "Sonstiger laufender Bezug", category: "SONSTIGES", unit: "EUR", taxTreatment: "LAUFEND", svTreatment: "LAUFEND", sortOrder: 80 },
  { code: "710", name: "Sonstiger einmaliger Bezug", category: "SONSTIGES", unit: "EUR", taxTreatment: "SONSTIGER_BEZUG", svTreatment: "EINMALIG", sortOrder: 81 },
  { code: "720", name: "Steuerfreier Bezug", category: "SONSTIGES", unit: "EUR", taxTreatment: "STEUERFREI", svTreatment: "FREI", sortOrder: 82 },
  { code: "800", name: "Auslagenersatz", category: "NETTOBEZUG", unit: "EUR", taxTreatment: "NETTO", svTreatment: "NETTO", sortOrder: 90 },
  { code: "900", name: "Vorschuss", category: "NETTOABZUG", unit: "EUR", taxTreatment: "NETTO", svTreatment: "NETTO", sortOrder: 95 },
  { code: "910", name: "Sonstiger Nettoabzug", category: "NETTOABZUG", unit: "EUR", taxTreatment: "NETTO", svTreatment: "NETTO", sortOrder: 96 },
];
