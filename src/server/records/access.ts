import "server-only";
import { ForbiddenError, assertCan, can, type CurrentUser } from "@/lib/auth/guard";
import type { Permission } from "@/lib/auth/permissions";
import { EMPLOYEE_CSV_COLUMNS } from "@/lib/import/employee-csv";
import type { Employee, HistoryEntry, Store } from "@/lib/records/model";
import { blockPeriods, canonical } from "@/lib/records/periods";

/** Rechte an den Bereichen der Personalakte – für Anzeige, Export und jede Änderung. */

export type Area = "person" | "beschaeftigung" | "gehalt" | "steuer" | "sv" | "kasse" | "bank";
const VIEW: Record<Area, Permission> = {
  person: "employees.view", beschaeftigung: "employees.view", gehalt: "employees.salary.view", steuer: "employees.tax.view", sv: "employees.sv.view", kasse: "employees.sv.view", bank: "employees.bank.view",
};
const EDIT: Record<Area, Permission> = {
  person: "employees.edit", beschaeftigung: "employees.edit", gehalt: "employees.salary.edit", steuer: "employees.tax.edit", sv: "employees.sv.edit", kasse: "employees.sv.edit", bank: "employees.bank.edit",
};
export const canViewArea = (actor: CurrentUser, area: Area) => can(actor, VIEW[area]);
/** Beschäftigung (Stunden, Urlaubstage) darf auch pflegen, wer das Gehalt pflegt. */
export const canEditArea = (actor: CurrentUser, area: Area) => can(actor, EDIT[area]) || (area === "beschaeftigung" && can(actor, "employees.salary.edit"));

const PAY_COLUMNS = new Set(["payType", "monthlySalary", "hourlyWage"]);
/** Bereich zu einer Spalte aus Import, Export und Verlauf */
export function areaOfColumn(id: string): Area {
  if (PAY_COLUMNS.has(id)) return "gehalt";
  const group = EMPLOYEE_CSV_COLUMNS.find((c) => c.id === id)?.group ?? "";
  return group === "Steuer" ? "steuer" : group === "Sozialversicherung" ? "sv" : group === "Krankenkasse" ? "kasse" : group === "Bank" ? "bank" : group === "Beschäftigung" ? "beschaeftigung" : "person";
}

/** Rechte, die für das Übernehmen von Stammdaten aus Dateien nötig sind */
export const IMPORT_PERMISSIONS: Permission[] = [
  "data.import", "employees.view", "employees.edit", "employees.salary.view", "employees.salary.edit",
  "employees.tax.view", "employees.tax.edit", "employees.sv.view", "employees.sv.edit", "employees.bank.view", "employees.bank.edit",
];

const pay = (e: Employee) => blockPeriods(e, "employment").map((p) => { const v = p.value as Employee["employment"]; return [v.payType, v.hourlyWage ?? null, v.monthlySalary ?? null]; });
const work = (e: Employee) => blockPeriods(e, "employment").map((p) => { const v = p.value as Employee["employment"]; return [p.validFrom, v.employmentType, v.weeklyHours ?? null, v.vacationDaysPerYear ?? null]; });
/** Vergütung unabhängig davon, wie viele Stände es gibt (neuer Stand mit gleichem Gehalt ist keine Gehaltsänderung) */
const payDistinct = (e: Employee) => pay(e).filter((x, i, l) => i === 0 || canonical(x) !== canonical(l[i - 1]));

/** Prüft jede geänderte Angabe gegen das passende Recht (letzte Instanz vor dem Speichern). */
export function assertEmployeeChange(actor: CurrentUser, before: Employee | null, after: Employee): void {
  const need = (ok: boolean, area: Area) => { if (!ok && !canEditArea(actor, area)) throw new ForbiddenError(); };
  if (!before) {
    assertCan(actor, "employees.create");
    need(!after.employment.monthlySalary && !after.employment.hourlyWage, "gehalt");
    need(!after.tax.taxId, "steuer");
    need(!after.sv.svNumber && !after.sv.insurerId, "sv");
    need(!after.bank.iban, "bank");
    return;
  }
  const same = (get: (e: Employee) => unknown) => canonical(get(before)) === canonical(get(after));
  if (!!before.archived !== !!after.archived) assertCan(actor, "employees.archive");
  need(same(({ employment, tax, sv, bank, periods, archived, vacationCarryOver, vacationEntitlement, createdAt, ...person }) => {
    void employment; void tax; void sv; void bank; void periods; void archived; void vacationCarryOver; void vacationEntitlement; void createdAt;
    return person;
  }), "person");
  need(same(work), "beschaeftigung");
  need(same(payDistinct), "gehalt");
  need(same((e) => blockPeriods(e, "tax").map((p) => p.value)), "steuer");
  need(same((e) => blockPeriods(e, "sv").map((p) => p.value)), "sv");
  need(same((e) => e.bank), "bank");
  if (!same((e) => Object.fromEntries(Object.entries(e.vacationCarryOver ?? {}).filter(([, d]) => d))) && !can(actor, "vacation.edit") && !can(actor, "employees.edit")) throw new ForbiddenError();
}

/** Personalakte ohne die Bereiche, die der Benutzer nicht sehen darf (Anzeige, Suche, Export). */
export function maskEmployee(actor: CurrentUser, e: Employee): Employee {
  const m = structuredClone(e);
  const each = <K extends "employment" | "tax" | "sv">(block: K, fn: (v: Employee[K]) => void) => {
    fn(m[block]);
    for (const p of m.periods?.[block] ?? []) fn(p.value as Employee[K]);
  };
  if (!canViewArea(actor, "gehalt")) each("employment", (v) => { v.monthlySalary = null; v.hourlyWage = null; });
  if (!canViewArea(actor, "steuer")) each("tax", (v) => Object.assign(v, { taxId: "", taxClass: 0, factor: null, childAllowances: 0, denomination: "", monthlyAllowance: 0, monthlyAddition: 0 }));
  if (!canViewArea(actor, "sv")) each("sv", (v) => Object.assign(v, { svNumber: "", insurerId: null, numberOfChildren: 0, childrenUnder25: 0, privateKvPremium: null, privatePvPremium: null, privateBasisPremium: null }));
  if (!canViewArea(actor, "bank")) m.bank = {};
  return m;
}
export function visibleHistory(actor: CurrentUser, h: HistoryEntry): boolean {
  if (h.entity === "employee") return h.field === "*" || h.field === "status" ? can(actor, "employees.view") : canViewArea(actor, areaOfColumn(h.field));
  if (h.entity === "payslip") return can(actor, "payroll.view");
  if (h.entity === "absence") return can(actor, "vacation.view");
  if (h.entity === "document") return can(actor, "documents.view");
  if (h.entity === "import") return can(actor, "data.import");
  return true;
}
/** Bestand, wie ihn dieser Benutzer sehen darf. */
export function visibleStore(actor: CurrentUser, store: Store): Store {
  const people = can(actor, "employees.view");
  return {
    ...store,
    employees: people ? store.employees.map((e) => maskEmployee(actor, e)) : [],
    payslips: can(actor, "payroll.view") ? store.payslips : [],
    documents: can(actor, "documents.view") ? store.documents : [],
    absences: can(actor, "vacation.view") ? store.absences : [],
    imports: can(actor, "data.import") ? store.imports : [],
    history: store.history.filter((h) => visibleHistory(actor, h)),
    trash: can(actor, "records.delete") ? store.trash : [],
  };
}
