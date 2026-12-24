import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { assertCan, can, type CurrentUser } from "@/lib/auth/guard";
import type { Permission } from "@/lib/auth/permissions";
import { originName } from "@/lib/records/datasets";
import { EMPLOYMENT_TYPES } from "@/lib/payroll/sv-keys";
import { employeeName, employeeState, type HistoryEntry, type Store } from "@/lib/records/model";
import { openTasks, searchStore, type SearchHit, type Task, type TaskKind } from "@/lib/records/overview";
import { canViewArea, visibleHistory, visibleStore } from "@/server/records/access";
import { readStore } from "@/server/records/store";
import { visibleIssues, type EmployeeListRow } from "./employees";
import { formatEuro } from "@/lib/utils";

/** Übersicht: offene Aufgaben, zentrale Suche, Mitarbeiterliste, Änderungsverlauf */

const TASK_PERMISSIONS: Record<TaskKind, Permission[]> = {
  PROBLEM: ["employees.view", "employees.tax.view", "employees.sv.view", "employees.bank.view"], PAYROLL: ["employees.view", "employees.tax.view", "employees.sv.view", "employees.salary.view"], INSURER: ["employees.sv.view"], RATES: ["settings.manage"],
  IMPORT_FAILED: ["data.import"], IMPORT_OPEN: ["data.import"], DOCUMENT: ["documents.view"], BANK: ["employees.bank.view"], DATA: ["employees.view", "employees.tax.view", "employees.sv.view"],
};
export async function listTasks(actor: CurrentUser): Promise<Task[]> {
  const store = await readStore();
  return openTasks(store).filter((t) => can(actor, ...TASK_PERMISSIONS[t.kind]));
}

/** Suche über alles, was der Benutzer sehen darf */
export async function search(actor: CurrentUser, query: string): Promise<SearchHit[]> {
  const q = query.trim().slice(0, 100);
  if (q.length < 2) return [];
  const store: Store = visibleStore(actor, await readStore());
  if (!can(actor, "settings.manage") && !can(actor, "employees.sv.view")) store.insurers = [];
  return searchStore(store, q, 6);
}

export async function listEmployees(actor: CurrentUser): Promise<EmployeeListRow[]> {
  assertCan(actor, "employees.view");
  const full = await readStore(), store = visibleStore(actor, full);
  const insurers = new Map(store.insurers.map((i) => [i.id, i.name]));
  return [...store.employees].sort((a, b) => employeeName(a).localeCompare(employeeName(b), "de")).map((e) => {
    const { gaps, problems } = visibleIssues(actor, full, full.employees.find((x) => x.id === e.id)!), v = e.employment;
    return {
      id: e.id, name: employeeName(e), personnelNumber: e.personnelNumber, jobTitle: e.jobTitle ?? "", department: e.department ?? "", employmentType: EMPLOYMENT_TYPES[v.employmentType as keyof typeof EMPLOYMENT_TYPES] ?? "",
      insurer: insurers.get(e.sv.insurerId ?? "") ?? "", pay: !canViewArea(actor, "gehalt") ? "" : v.payType === "HOURLY" ? (v.hourlyWage ? `${formatEuro(v.hourlyWage)}/Std.` : "") : v.monthlySalary ? formatEuro(v.monthlySalary) : "",
      state: employeeState(e), gaps: gaps.length, blocking: gaps.some((g) => g.level === "ABRECHNUNG"), problems: problems.length,
    };
  });
}

export interface EmployeeIssues { id: string; name: string; problems: string[]; gaps: { label: string; blocking: boolean }[] }
/** Fehlende und falsche Angaben je Mitarbeiter („Daten prüfen“) */
export async function employeeIssues(actor: CurrentUser, ids: string[]): Promise<EmployeeIssues[]> {
  assertCan(actor, "employees.view");
  const store = await readStore();
  return store.employees.filter((e) => ids.includes(e.id)).map((e) => {
    const { gaps, problems } = visibleIssues(actor, store, e);
    return { id: e.id, name: employeeName(e), problems: problems.map((p) => p.message), gaps: gaps.map((g) => ({ label: g.label, blocking: g.level === "ABRECHNUNG" })) };
  }).sort((a, b) => a.name.localeCompare(b.name, "de"));
}

export interface HistoryRow extends HistoryEntry { origin: string }
/** Änderungsverlauf (neueste zuerst) mit Herkunft; `query` sucht in Datensatz, Angabe und Benutzer (die Bezeichnungen sind verschlüsselt gespeichert). */
export async function listHistory(actor: CurrentUser, where: Prisma.ChangeRecordWhereInput, query = ""): Promise<HistoryRow[]> {
  assertCan(actor, "employees.view");
  const store = await readStore({ history: where }), words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return store.history.filter((h) => visibleHistory(actor, h) && words.every((w) => `${h.label} ${h.header} ${h.user}`.toLowerCase().includes(w))).reverse().map((h) => ({ ...h, origin: originName(store, h) }));
}
