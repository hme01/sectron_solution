/** Formulareingaben (Text je Feldpfad, siehe `fields.ts`) in eine Personalakte übernehmen. */
import { parseGermanNumber } from "@/lib/import/employee-csv";
import { applyEmploymentTypeDefaults, isIsoDate, type EmployeeMasterData, type FieldError } from "@/lib/import/employee-master";
import { EMPLOYMENT_TYPES, type EmploymentType } from "@/lib/payroll/sv-keys";
import { formatIban } from "@/lib/validation/identifiers";
import { FIELD_BY_PATH, fieldOptions, setPath, type FieldDef } from "./fields";
import type { Employee, Store } from "./model";

export type FormValues = Record<string, string>;
/** Gespeicherter Wert in der Schreibweise des Eingabefelds */
export function inputValue(f: FieldDef, v: unknown): string {
  if (f.kind === "check") return String(!!v);
  if (v === null || v === undefined) return "";
  if (typeof v === "number") return String(v).replace(".", ",");
  return f.path === "bank.iban" && v ? formatIban(String(v)) : String(v);
}
const NUMBER_DEFAULT: Record<string, number> = { "tax.childAllowances": 0, "tax.monthlyAllowance": 0, "tax.monthlyAddition": 0, "sv.numberOfChildren": 0, "sv.childrenUnder25": 0 };
const MAX_TEXT = 200;

function parseField(store: Store, f: FieldDef, raw: string, fail: (message: string) => void): unknown {
  const v = raw.trim();
  if (f.kind === "check") return v === "true" || v === "on";
  if (f.kind === "eur" || f.kind === "num" || f.kind === "int") {
    const n = parseGermanNumber(v);
    if (n === undefined) return NUMBER_DEFAULT[f.path] ?? null;
    if (!Number.isFinite(n)) fail(`${f.label}: »${v}« ist keine gültige Zahl.`);
    else if (n < 0) fail(`${f.label}: nicht negativ.`);
    else if (f.kind === "int" && !Number.isInteger(n)) fail(`${f.label}: bitte eine ganze Zahl.`);
    return n;
  }
  if (f.path === "tax.taxClass") return Number(v) || 0;
  if (f.path === "sv.insurerId") {
    if (v && !store.insurers.some((i) => i.id === v)) fail("Die Krankenkasse gibt es nicht mehr.");
    return v || null;
  }
  if (f.kind === "select" && v && !fieldOptions(store, f).some(([k]) => k === v)) fail(`${f.label}: ungültige Auswahl.`);
  if (f.kind === "date" && v && !isIsoDate(v)) fail(`${f.label}: kein gültiges Datum.`);
  if (f.path === "exitDate") return v || null;
  if (f.path === "bank.iban" || f.path === "bank.bic") return v.replace(/\s/g, "").toUpperCase();
  if (f.path === "tax.taxId" || f.path === "sv.svNumber") return v.replace(/[\s/]/g, "").toUpperCase();
  if (f.path === "personnelNumber" && v && !/^[A-Za-z0-9-]+$/.test(v)) fail("Personalnummer: nur Buchstaben, Ziffern und Bindestrich.");
  if (v.length > MAX_TEXT) fail(`${f.label}: höchstens ${MAX_TEXT} Zeichen.`);
  return v;
}

/**
 * Übernimmt genau die übergebenen Felder in eine Kopie. `typeDefaults`: Eine neue Beschäftigungsart
 * setzt die passenden SV-Schlüssel und Pauschsteuern; danach gelten die einzelnen Felder.
 */
export function applyFields<T extends EmployeeMasterData>(store: Store, base: T, values: FormValues, o: { typeDefaults?: boolean } = {}): { next: T; errors: FieldError[] } {
  const next = structuredClone(base), errors: FieldError[] = [];
  const type = values["employment.employmentType"];
  if (type !== undefined) {
    if (type && !(type in EMPLOYMENT_TYPES)) errors.push({ field: "employment.employmentType", message: "Beschäftigungsart: ungültige Auswahl." });
    else if (type && type !== base.employment.employmentType && o.typeDefaults !== false) applyEmploymentTypeDefaults(next, type as EmploymentType);
    next.employment.employmentType = type;
  }
  for (const [path, raw] of Object.entries(values)) {
    if (path === "employment.employmentType") continue;
    if (path === "note") { (next as Partial<Employee>).note = raw.trim().slice(0, 2000) || undefined; continue; }
    const f = FIELD_BY_PATH.get(path);
    if (!f) continue;
    setPath(next, path, parseField(store, f, raw, (message) => errors.push({ field: path, message })));
  }
  if (["employment.payType", "employment.hourlyWage", "employment.monthlySalary", "employment.employmentType"].some((p) => p in values)) {
    if (next.employment.payType === "HOURLY") next.employment.monthlySalary = null;
    else next.employment.hourlyWage = null;
  }
  return { next, errors };
}
