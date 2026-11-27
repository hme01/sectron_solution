import type { LegalParameters } from "./types";
import { CHURCH_RATE, CHURCH_RATE_FLAT, SFN_LIMITS } from "./common";

export const PARAMS_2025: LegalParameters = {
  year: 2025,
  validFrom: "2025-01-01",
  label: "Gesetzliche Parameter 2025",
  sources: [
    "Sozialversicherungsrechengrößen-Verordnung 2025 (BBG KV/PV 66.150 €, RV/AV 96.600 € jährlich; JAEG 73.800 €)",
    "Bekanntmachung des durchschnittlichen Zusatzbeitragssatzes 2025: 2,5 %",
    "PAP Lohnsteuer 2025 des BMF (BBG-Werte und Beitragssätze identisch hinterlegt)",
    "Mindestlohn 12,82 €/Std. (Vierte Mindestlohnanpassungsverordnung); Geringfügigkeitsgrenze 556 €",
  ],
  reviewNotes: [
    "Umlagesätze der Minijob-Zentrale (U1/U2) und Insolvenzgeldumlage bitte gegen die aktuelle Veröffentlichung prüfen.",
  ],
  minimumWage: 12.82,
  sv: {
    bbgKvPvMonth: 5512.5,
    bbgRvAvMonth: 8050,
    jaegYear: 73800,
    kvGeneralRate: 14.6,
    kvReducedRate: 14.0,
    kvAverageAdditionalRate: 2.5,
    pvRate: 3.6,
    pvEmployerRate: 1.8,
    pvEmployerRateSaxony: 1.3,
    pvChildlessSurcharge: 0.6,
    pvChildlessMinAge: 23,
    pvReductionPerChild: 0.25,
    pvReductionMaxChildren: 5,
    pvReductionMaxAgeOfChild: 25,
    rvRate: 18.6,
    avRate: 2.6,
    insolvencyRate: 0.15,
  },
  minijob: {
    limitMonth: 556,
    kvFlatRate: 13,
    rvEmployerRate: 15,
    rvMinimumBase: 175,
    flatTaxRate: 2,
    u1Rate: 0.8,
    u2Rate: 0.22,
  },
  midijob: {
    upperLimitMonth: 2000,
    factorF: 0.6683,
  },
  sfn: { ...SFN_LIMITS, maxPercent: { ...SFN_LIMITS.maxPercent } },
  tax: {
    churchRate: { ...CHURCH_RATE },
    churchRateFlat: { ...CHURCH_RATE_FLAT },
    soliRateFlat: 5.5,
    benefitInKindExemptionMonth: 50,
  },
};
