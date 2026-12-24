/**
 * Felder der Personalakte für die Oberfläche: Bereich, Bezeichnung, Eingabeart. Grundlage für die
 * Bearbeitung im Profil, „Mitarbeiterdaten vervollständigen“ und die Sammelbearbeitung.
 */
import { AV_KEYS, DENOMINATIONS, EMPLOYMENT_TYPES, KV_KEYS, PERSON_GROUPS, PV_KEYS, RV_KEYS } from "@/lib/payroll/sv-keys";
import { FEDERAL_STATES } from "@/lib/payroll/params/types";
import { formatDate, type BlockName, type Employee, type Store } from "./model";
import { formatIban } from "@/lib/validation/identifiers";

export type FieldKind = "text" | "date" | "eur" | "num" | "int" | "select" | "check";
export interface FieldDef {
  /** Pfad in der Personalakte, z. B. „employment.monthlySalary“ (auch Feldname im Formular) */
  path: string;
  /** Spaltenkennung (Verlauf, Import, Export) */
  column: string;
  label: string;
  kind: FieldKind;
  options?: [string, string][];
  hint?: string;
  /** Nur anzeigen, wenn zutreffend */
  when?: (e: Employee) => boolean;
  /** In der Sammelbearbeitung angeboten */
  bulk?: boolean;
  /** Selten gebraucht – im Formular eingeklappt */
  rare?: boolean;
  wide?: boolean;
}
export interface SectionDef { key: string; title: string; validity: boolean; fields: FieldDef[] }

const options = (o: Record<string, string>): [string, string][] => Object.entries(o);
const pkv = (e: Employee) => e.sv.kvKey === "0" && !e.tax.minijobFlatTax && !e.tax.shortTermFlatTax;
const taxed = (e: Employee) => !e.tax.minijobFlatTax && !e.tax.shortTermFlatTax;

export const EMPLOYEE_SECTIONS: SectionDef[] = [
  {
    key: "person", title: "Persönliche Stammdaten", validity: false, fields: [
      { path: "salutation", column: "salutation", label: "Anrede", kind: "select", options: [["", "–"], ["Herr", "Herr"], ["Frau", "Frau"], ["Divers", "Divers"]] },
      { path: "personnelNumber", column: "personnelNumber", label: "Personalnummer", kind: "text" },
      { path: "firstName", column: "firstName", label: "Vorname", kind: "text" },
      { path: "lastName", column: "lastName", label: "Nachname", kind: "text" },
      { path: "birthDate", column: "birthDate", label: "Geburtsdatum", kind: "date" },
      { path: "street", column: "street", label: "Straße und Hausnummer", kind: "text", wide: true },
      { path: "zip", column: "zip", label: "PLZ", kind: "text" },
      { path: "city", column: "city", label: "Ort", kind: "text" },
      { path: "email", column: "email", label: "E-Mail", kind: "text" },
      { path: "phone", column: "phone", label: "Telefon", kind: "text" },
    ],
  },
  {
    key: "beschaeftigung", title: "Beschäftigung und Vertrag", validity: true, fields: [
      { path: "entryDate", column: "entryDate", label: "Eintritt", kind: "date", bulk: true },
      { path: "exitDate", column: "exitDate", label: "Austritt", kind: "date", hint: "leer = unbefristet", bulk: true },
      { path: "employment.employmentType", column: "employmentType", label: "Beschäftigungsart", kind: "select", options: [["", "– bitte wählen –"], ...options(EMPLOYMENT_TYPES)], hint: "Setzt SV-Schlüssel und Pauschsteuer passend", wide: true },
      { path: "jobTitle", column: "jobTitle", label: "Tätigkeit", kind: "text", bulk: true },
      { path: "department", column: "department", label: "Abteilung", kind: "text", bulk: true },
      { path: "costCenter", column: "costCenter", label: "Kostenstelle", kind: "text", bulk: true },
      { path: "employment.weeklyHours", column: "weeklyHours", label: "Wochenstunden", kind: "num", bulk: true },
      { path: "employment.vacationDaysPerYear", column: "vacationDays", label: "Urlaubstage pro Jahr", kind: "num", bulk: true },
    ],
  },
  {
    key: "gehalt", title: "Gehalt und Vergütung", validity: true, fields: [
      { path: "employment.payType", column: "payType", label: "Vergütungsart", kind: "select", options: [["SALARY", "Monatsgehalt"], ["HOURLY", "Stundenlohn"]] },
      { path: "employment.monthlySalary", column: "monthlySalary", label: "Monatsgehalt (brutto)", kind: "eur", when: (e) => e.employment.payType !== "HOURLY" },
      { path: "employment.hourlyWage", column: "hourlyWage", label: "Stundenlohn (brutto)", kind: "eur", when: (e) => e.employment.payType === "HOURLY" },
    ],
  },
  {
    key: "steuer", title: "Steuerdaten", validity: true, fields: [
      { path: "tax.taxId", column: "taxId", label: "Steuer-ID", kind: "text", hint: "11 Ziffern" },
      { path: "tax.taxClass", column: "taxClass", label: "Steuerklasse", kind: "select", options: [["0", "– unbekannt –"], ["1", "1"], ["2", "2"], ["3", "3"], ["4", "4"], ["5", "5"], ["6", "6"]], when: taxed },
      { path: "tax.childAllowances", column: "childAllowances", label: "Kinderfreibeträge", kind: "num", when: taxed },
      { path: "tax.denomination", column: "denomination", label: "Konfession", kind: "select", options: [["", "– unbekannt –"], ...options(DENOMINATIONS)], when: taxed },
      { path: "tax.federalState", column: "federalState", label: "Bundesland (Arbeitsstätte)", kind: "select", options: [["", "– bitte wählen –"], ...options(FEDERAL_STATES)], bulk: true },
      { path: "tax.factor", column: "factor", label: "Faktor", kind: "num", hint: "nur Steuerklasse 4", rare: true, when: (e) => e.tax.taxClass === 4 },
      { path: "tax.monthlyAllowance", column: "monthlyAllowance", label: "Freibetrag monatlich", kind: "eur", rare: true, when: taxed },
      { path: "tax.monthlyAddition", column: "monthlyAddition", label: "Hinzurechnung monatlich", kind: "eur", rare: true, when: taxed },
      { path: "tax.minijobFlatTax", column: "flatTax", label: "Pauschsteuer Minijob (2 %)", kind: "check", rare: true },
      { path: "tax.shortTermFlatTax", column: "flatTax", label: "Pauschsteuer kurzfristig (25 %)", kind: "check", rare: true },
    ],
  },
  {
    key: "sv", title: "Sozialversicherung", validity: true, fields: [
      { path: "sv.svNumber", column: "svNumber", label: "SV-Nummer", kind: "text", hint: "12 Stellen" },
      { path: "sv.numberOfChildren", column: "children", label: "Kinder", kind: "int", hint: "Elterneigenschaft Pflegeversicherung" },
      { path: "sv.childrenUnder25", column: "childrenUnder25", label: "davon unter 25", kind: "int" },
      { path: "sv.personGroup", column: "personGroup", label: "Personengruppe", kind: "select", options: Object.entries(PERSON_GROUPS), rare: true, wide: true },
      { path: "sv.kvKey", column: "bgrs", label: "Krankenversicherung", kind: "select", options: Object.entries(KV_KEYS), rare: true, wide: true },
      { path: "sv.rvKey", column: "bgrs", label: "Rentenversicherung", kind: "select", options: Object.entries(RV_KEYS), rare: true, wide: true },
      { path: "sv.avKey", column: "bgrs", label: "Arbeitslosenversicherung", kind: "select", options: Object.entries(AV_KEYS), rare: true, wide: true },
      { path: "sv.pvKey", column: "bgrs", label: "Pflegeversicherung", kind: "select", options: Object.entries(PV_KEYS), rare: true, wide: true },
      { path: "sv.midijob", column: "midijob", label: "Übergangsbereich (Midijob)", kind: "check", rare: true },
      { path: "sv.multipleEmployment", column: "multipleEmployment", label: "Mehrfachbeschäftigung", kind: "check", rare: true },
    ],
  },
  {
    key: "kasse", title: "Krankenkasse", validity: true, fields: [
      { path: "sv.insurerId", column: "insurer", label: "Krankenkasse", kind: "select", options: [], bulk: true, wide: true },
      { path: "sv.privateKvPremium", column: "privateKv", label: "PKV-Beitrag monatlich", kind: "eur", when: pkv },
      { path: "sv.privatePvPremium", column: "privatePv", label: "PPV-Beitrag monatlich", kind: "eur", when: pkv },
      { path: "sv.privateBasisPremium", column: "privateBasis", label: "davon Basisbeitrag", kind: "eur", when: pkv },
    ],
  },
  {
    key: "bank", title: "Bankverbindung", validity: false, fields: [
      { path: "bank.iban", column: "iban", label: "IBAN", kind: "text", wide: true },
      { path: "bank.bic", column: "bic", label: "BIC", kind: "text" },
      { path: "bank.bankName", column: "bankName", label: "Bank", kind: "text" },
      { path: "bank.accountHolder", column: "accountHolder", label: "Kontoinhaber", kind: "text", hint: "leer = Mitarbeiter" },
    ],
  },
];

export const FIELD_BY_PATH = new Map(EMPLOYEE_SECTIONS.flatMap((s) => s.fields.map((f) => [f.path, { ...f, section: s.key }] as const)));

export function fieldOptions(store: Store, f: FieldDef): [string, string][] {
  if (f.path !== "sv.insurerId") return f.options ?? [];
  return [["", "– keine gesetzliche Kasse / privat –"], ...[...store.insurers].sort((a, b) => a.name.localeCompare(b.name, "de")).map((i): [string, string] => [i.id, i.name])];
}

export function getPath(o: unknown, path: string): unknown {
  return path.split(".").reduce<unknown>((v, k) => (v && typeof v === "object" ? (v as Record<string, unknown>)[k] : undefined), o);
}
export function setPath(o: object, path: string, value: unknown): void {
  const keys = path.split("."), last = keys.pop()!;
  const target = keys.reduce<Record<string, unknown>>((v, k) => (v[k] ??= {}) as Record<string, unknown>, o as Record<string, unknown>);
  target[last] = value;
}

// ---------------------------------------------------------------------------
// Anzeige
// ---------------------------------------------------------------------------

const eur = (n: number | null | undefined) => (n === null || n === undefined ? "" : n.toLocaleString("de-DE", { style: "currency", currency: "EUR" }));
const num = (n: number | null | undefined) => (n === null || n === undefined ? "" : n.toLocaleString("de-DE", { maximumFractionDigits: 4 }));

/** Wert eines Feldes als lesbarer Text */
export function valueText(store: Store, e: Employee, f: FieldDef): string {
  const v = getPath(e, f.path);
  if (f.kind === "check") return v ? "ja" : "nein";
  if (f.kind === "eur") return eur(v as number | null);
  if (f.kind === "date") return formatDate(v as string | null);
  if (f.path === "sv.insurerId") return store.insurers.find((i) => i.id === v)?.name ?? (pkv(e) ? "privat versichert" : "");
  if (f.kind === "select") return fieldOptions(store, f).find(([k]) => k === String(v ?? ""))?.[1] ?? String(v ?? "");
  if (f.path === "bank.iban") return v ? formatIban(String(v)) : "";
  return typeof v === "number" ? num(v) : String(v ?? "");
}

/** Welche Felder zeigt die Akte? Leeres und Übliches bleibt weg, Fehlendes und Kernangaben nicht. */
export function shownFields(e: Employee, s: SectionDef, missing: Set<string>): FieldDef[] {
  const keys = ["sv.kvKey", "sv.rvKey", "sv.avKey", "sv.pvKey"];
  return s.fields.filter((f) => {
    if (keys.includes(f.path) || (f.when && !f.when(e))) return false;
    const v = getPath(e, f.path);
    if (f.kind === "check") return !!v;
    if (f.path === "sv.numberOfChildren" || f.path === "tax.childAllowances" || f.path === "sv.insurerId") return true;
    if (f.path === "sv.childrenUnder25") return !!e.sv.numberOfChildren;
    return missing.has(f.path) || !(v === null || v === undefined || v === "" || v === 0);
  });
}

/** Zu welchem Block mit Gültigkeitsdatum gehört ein Bereich? */
export const BLOCK_OF_SECTION: Record<string, BlockName> = { gehalt: "employment", beschaeftigung: "employment", steuer: "tax", sv: "sv", kasse: "sv" };
/** Kurzbeschreibung eines Stands (Vergütungshistorie, frühere Steuerdaten …) */
export function periodText(store: Store, section: string, value: Employee[BlockName]): string {
  if (section === "gehalt" || section === "beschaeftigung") {
    const v = value as Employee["employment"];
    if (section === "gehalt") return v.payType === "HOURLY" ? `${eur(v.hourlyWage) || "–"} je Stunde` : eur(v.monthlySalary) || "–";
    return [EMPLOYMENT_TYPES[v.employmentType as keyof typeof EMPLOYMENT_TYPES], v.weeklyHours ? `${num(v.weeklyHours)} Std./Woche` : "", v.vacationDaysPerYear ? `${num(v.vacationDaysPerYear)} Urlaubstage` : ""].filter(Boolean).join(", ") || "–";
  }
  if (section === "steuer") {
    const v = value as Employee["tax"];
    return [`Steuerklasse ${v.taxClass || "unbekannt"}`, `Kinderfreibeträge ${num(v.childAllowances)}`, DENOMINATIONS[v.denomination as keyof typeof DENOMINATIONS] ?? ""].filter(Boolean).join(", ");
  }
  const v = value as Employee["sv"];
  if (section === "sv") return `Kinder ${v.numberOfChildren}, Beitragsgruppe ${v.kvKey}${v.rvKey}${v.avKey}${v.pvKey}`;
  return store.insurers.find((i) => i.id === v.insurerId)?.name ?? "keine gesetzliche Kasse";
}

/** Formularfelder zu fehlenden Angaben (Monatsgehalt/Stundenlohn gemeinsam mit der Vergütungsart) */
export function fieldsForGaps(gaps: { field: string }[]): FieldDef[] {
  const paths = gaps.flatMap((g) => (/^employment\.(monthlySalary|hourlyWage)$/.test(g.field) ? ["employment.payType", "employment.monthlySalary", "employment.hourlyWage"] : FIELD_BY_PATH.has(g.field) ? [g.field] : []));
  return [...new Set(paths)].map((p) => FIELD_BY_PATH.get(p)!);
}
