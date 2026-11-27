import { z } from "zod";

/** Bundesländer (Kürzel) */
export const FEDERAL_STATES = {
  BW: "Baden-Württemberg",
  BY: "Bayern",
  BE: "Berlin",
  BB: "Brandenburg",
  HB: "Bremen",
  HH: "Hamburg",
  HE: "Hessen",
  MV: "Mecklenburg-Vorpommern",
  NI: "Niedersachsen",
  NW: "Nordrhein-Westfalen",
  RP: "Rheinland-Pfalz",
  SL: "Saarland",
  SN: "Sachsen",
  ST: "Sachsen-Anhalt",
  SH: "Schleswig-Holstein",
  TH: "Thüringen",
} as const;
export type FederalState = keyof typeof FEDERAL_STATES;
export const FEDERAL_STATE_KEYS = Object.keys(FEDERAL_STATES) as FederalState[];

const stateRecord = z.record(z.enum(FEDERAL_STATE_KEYS as [FederalState, ...FederalState[]]), z.number());

/**
 * Schema der gesetzlichen Jahresparameter. Alle Prozentwerte in Prozent
 * (z. B. 14.6 = 14,6 %), alle Beträge in Euro.
 *
 * Die Lohnsteuer selbst (Tarif, Freibeträge, Vorsorgepauschale) ist im amtlichen
 * PAP des jeweiligen Jahres enthalten (src/lib/payroll/pap) und daher nicht Teil
 * dieser Parameter.
 */
export const legalParametersSchema = z.object({
  year: z.number().int(),
  validFrom: z.string(),
  label: z.string(),
  sources: z.array(z.string()),
  /** Hinweise auf Werte, die vor produktiver Nutzung zu prüfen sind */
  reviewNotes: z.array(z.string()).default([]),
  minimumWage: z.number(),
  sv: z.object({
    bbgKvPvMonth: z.number(),
    bbgRvAvMonth: z.number(),
    jaegYear: z.number(),
    kvGeneralRate: z.number(),
    kvReducedRate: z.number(),
    kvAverageAdditionalRate: z.number(),
    pvRate: z.number(),
    pvEmployerRate: z.number(),
    pvEmployerRateSaxony: z.number(),
    pvChildlessSurcharge: z.number(),
    pvChildlessMinAge: z.number().int(),
    pvReductionPerChild: z.number(),
    pvReductionMaxChildren: z.number().int(),
    pvReductionMaxAgeOfChild: z.number().int(),
    rvRate: z.number(),
    avRate: z.number(),
    insolvencyRate: z.number(),
  }),
  minijob: z.object({
    limitMonth: z.number(),
    kvFlatRate: z.number(),
    rvEmployerRate: z.number(),
    rvMinimumBase: z.number(),
    flatTaxRate: z.number(),
    u1Rate: z.number(),
    u2Rate: z.number(),
  }),
  /** Kurzfristige Beschäftigung (§ 8 Abs. 1 Nr. 2 SGB IV, § 40a Abs. 1 EStG) */
  shortTerm: z
    .object({
      maxMonths: z.number().int(),
      maxWorkingDays: z.number().int(),
      flatTaxRate: z.number(),
      flatTaxMaxConsecutiveDays: z.number().int(),
      flatTaxMaxDailyWage: z.number(),
      flatTaxMaxHourlyWage: z.number(),
      u1MinDays: z.number().int(),
    })
    .default({ maxMonths: 3, maxWorkingDays: 70, flatTaxRate: 25, flatTaxMaxConsecutiveDays: 18, flatTaxMaxDailyWage: 150, flatTaxMaxHourlyWage: 19, u1MinDays: 29 }),
  midijob: z.object({
    upperLimitMonth: z.number(),
    /** Faktor F = 28 % / Gesamtsozialversicherungsbeitragssatz (4 Nachkommastellen) */
    factorF: z.number(),
  }),
  sfn: z.object({
    taxBaseMaxHourly: z.number(),
    svBaseMaxHourly: z.number(),
    maxPercent: z.object({
      SONNTAG: z.number(),
      FEIERTAG: z.number(),
      FEIERTAG_SPEZIAL: z.number(),
      NACHT: z.number(),
      NACHT_0_4: z.number(),
    }),
  }),
  tax: z.object({
    churchRate: stateRecord,
    /** Kirchensteuersatz bei Pauschalierung (vereinfachtes Verfahren) */
    churchRateFlat: stateRecord,
    soliRateFlat: z.number(),
    benefitInKindExemptionMonth: z.number(),
  }),
});

export type LegalParameters = z.infer<typeof legalParametersSchema>;
