/**
 * Beitragsgruppenschlüssel (BGRS) und Personengruppen – Auswahllisten und
 * Angabe, welche Kombinationen die Berechnungsengine unterstützt.
 */
export const KV_KEYS = {
  "0": "0 – kein Beitrag",
  "1": "1 – allgemeiner Beitrag",
  "3": "3 – ermäßigter Beitrag",
  "6": "6 – Pauschalbeitrag geringfügig Beschäftigte",
  "9": "9 – freiwillig versichert (Firmenzahler)",
} as const;

export const RV_KEYS = {
  "0": "0 – kein Beitrag",
  "1": "1 – voller Beitrag",
  "3": "3 – halber Beitrag (nur Arbeitgeberanteil)",
  "5": "5 – Pauschalbeitrag geringfügig Beschäftigte (RV-befreit)",
} as const;

export const AV_KEYS = {
  "0": "0 – kein Beitrag",
  "1": "1 – voller Beitrag",
  "2": "2 – halber Beitrag (nur Arbeitgeberanteil)",
} as const;

export const PV_KEYS = {
  "0": "0 – kein Beitrag",
  "1": "1 – voller Beitrag",
} as const;

export const PERSON_GROUPS = {
  "101": "101 – SV-pflichtig Beschäftigte ohne besondere Merkmale",
  "102": "102 – Auszubildende",
  "103": "103 – Altersteilzeit",
  "105": "105 – Praktikanten",
  "106": "106 – Werkstudenten",
  "109": "109 – Geringfügig entlohnte Beschäftigte",
  "110": "110 – Kurzfristig Beschäftigte",
  "119": "119 – Versicherungsfreie Altersvollrentner und Versorgungsbezieher",
  "190": "190 – Beschäftigte, die ausschließlich in der gesetzlichen Unfallversicherung versichert sind",
} as const;

export const EMPLOYMENT_TYPES = {
  VOLLZEIT: "Vollzeit",
  TEILZEIT: "Teilzeit",
  MINIJOB: "Minijob (geringfügig entlohnt)",
  MIDIJOB: "Midijob (Übergangsbereich)",
  AUSZUBILDENDER: "Auszubildende/r",
  WERKSTUDENT: "Werkstudent/in",
  AUSHILFE: "Aushilfe",
  KURZFRISTIG: "Kurzfristige Beschäftigung",
} as const;
export type EmploymentType = keyof typeof EMPLOYMENT_TYPES;

export const PAY_TYPES = { HOURLY: "Stundenlohn", SALARY: "Monatsgehalt" } as const;

export const DENOMINATIONS = {
  "--": "keine Kirchensteuer",
  ev: "ev – evangelisch",
  rk: "rk – römisch-katholisch",
  ak: "ak – altkatholisch",
  lt: "lt – lutherisch",
  rf: "rf – reformiert",
  fr: "fr – französisch-reformiert",
  is: "is – israelitisch",
  jd: "jd – jüdisch",
  fa: "fa – freireligiös",
} as const;

/** Beitragsgruppenschlüssel als 4-stellige Zeichenkette (KV RV AV PV). */
export function contributionGroupKey(k: { kvKey: string; rvKey: string; avKey: string; pvKey: string }): string {
  return `${k.kvKey}${k.rvKey}${k.avKey}${k.pvKey}`;
}

/** Vorschlagswerte je Beschäftigungsart */
export function defaultsForEmploymentType(t: EmploymentType) {
  switch (t) {
    case "MINIJOB":
      return { kvKey: "6", rvKey: "1", avKey: "0", pvKey: "0", personGroup: "109", midijob: false };
    case "MIDIJOB":
      return { kvKey: "1", rvKey: "1", avKey: "1", pvKey: "1", personGroup: "101", midijob: true };
    case "AUSZUBILDENDER":
      return { kvKey: "1", rvKey: "1", avKey: "1", pvKey: "1", personGroup: "102", midijob: false };
    case "KURZFRISTIG":
      return { kvKey: "0", rvKey: "0", avKey: "0", pvKey: "0", personGroup: "110", midijob: false };
    case "WERKSTUDENT":
      return { kvKey: "0", rvKey: "1", avKey: "0", pvKey: "0", personGroup: "106", midijob: false };
    default:
      return { kvKey: "1", rvKey: "1", avKey: "1", pvKey: "1", personGroup: "101", midijob: false };
  }
}
