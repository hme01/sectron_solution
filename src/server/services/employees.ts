import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { prisma, type Tx } from "@/lib/db";
import { assertCan, can, type CurrentUser } from "@/lib/auth/guard";
import { newEmployeeDefaults, type FieldError } from "@/lib/import/employee-master";
import * as records from "@/lib/records/changes";
import { BLOCK_OF_SECTION, FIELD_BY_PATH, periodText } from "@/lib/records/fields";
import { applyFields, type FormValues } from "@/lib/records/form";
import { employeeName, type BlockName, type Employee, type EmployeeState, type Store } from "@/lib/records/model";
import { asOf, blockPeriods, defaultValidFrom, masterOnly } from "@/lib/records/periods";
import { audit } from "@/server/audit";
import { UserError } from "@/server/action";
import { canEditArea, canViewArea, visibleStore, type Area } from "@/server/records/access";
import { changeRecords, readStore } from "@/server/records/store";
import { todayIso } from "./periods";

/** Personalakten: anlegen, ändern, archivieren, lesen. Gespeichert wird ausschließlich über `changeRecords`. */

const fieldErrors = (errors: FieldError[]) => Object.fromEntries([...errors].reverse().map((e) => [e.field, e.message]));
function reject(errors: FieldError[]): void {
  if (errors.length) throw new UserError(errors.length === 1 ? errors[0]!.message : `Bitte prüfen: ${errors.map((e) => e.message).join(" ")}`, fieldErrors(errors));
}
export const employeeAudit = (actor: CurrentUser, ip: string | null, action: string, id: string, summary: string, details?: unknown) =>
  (tx: Tx) => audit({ userId: actor.id, username: actor.username, action, entityType: "Employee", entityId: id, summary, details, ipAddress: ip }, tx);

/** Neue Personalakte: nur der Name ist nötig. Unbekanntes bleibt leer und wird als fehlend angezeigt. */
export async function createEmployee(actor: CurrentUser, values: FormValues, ip: string | null): Promise<string> {
  assertCan(actor, "employees.create");
  return (await changeRecords(actor, (store, meta) => {
    const base = newEmployeeDefaults({ personnelNumber: "", federalState: store.company?.federalState ?? "" });
    Object.assign(base.tax, { taxClass: 0, denomination: "" });
    Object.assign(base.employment, { employmentType: "" });
    const type = values["employment.employmentType"] ?? "";
    // Übliche Vorgaben nur, wo sie zur Beschäftigung passen
    const usual = !type || type === "VOLLZEIT";
    if (!usual) Object.assign(base.employment, { weeklyHours: null, vacationDaysPerYear: null });
    const { next, errors } = applyFields(store, base, values);
    next.personnelNumber ||= records.nextPersonnelNumber(store);
    reject([...errors, ...records.checkEmployee(store, next, null)]);
    const assumed = usual ? [!values["employment.weeklyHours"] && "40 Wochenstunden", !values["employment.vacationDaysPerYear"] && "30 Urlaubstage"].filter((x): x is string => !!x) : [];
    if (usual) { next.employment.weeklyHours ??= 40; next.employment.vacationDaysPerYear ??= 30; }
    return records.createEmployee(store, next, meta, { assumed });
  }, { after: (tx, { result: e }) => employeeAudit(actor, ip, "EMPLOYEE_CREATED", e.id, `Mitarbeiter ${e.personnelNumber} ${e.firstName} ${e.lastName} angelegt`)(tx) })).id;
}

export interface UpdateResult { fields: string[]; validFrom: string; /** Erster noch nicht abgerechneter Tag, wenn abgeschlossene Monate betroffen wären */ settled: string }

/** Ändert genau die übergebenen Felder. `validFrom` leer = Berichtigung des heute gültigen Stands. */
export async function updateEmployee(actor: CurrentUser, id: string, values: FormValues, o: { validFrom?: string; version?: number }, ip: string | null): Promise<UpdateResult> {
  assertCan(actor, "employees.view");
  return changeRecords(actor, (store, meta) => {
    const e = store.employees.find((x) => x.id === id);
    if (!e) throw new UserError("Die Personalakte gibt es nicht mehr.");
    const from = o.validFrom ?? "";
    const base = { ...masterOnly(asOf(e, from || meta.today!)), note: e.note } as Employee;
    const { next, errors } = applyFields(store, base, values, { typeDefaults: canEditArea(actor, "steuer") && canEditArea(actor, "sv") && canEditArea(actor, "gehalt") });
    reject([...errors, ...records.checkEmployee(store, next, id)]);
    const settled = defaultValidFrom(store, id);
    const noteChanged = (e.note ?? "") !== (next.note ?? "");
    const diffs = records.updateEmployee(store, id, next, meta, { validFrom: from });
    if (noteChanged) records.log(store, meta, { entity: "employee", entityId: id, employeeId: id, label: employeeName(next), field: "note", header: "Notiz", from: "", to: next.note ? "geändert" : "entfernt" });
    const timed = diffs.some((d) => records.hasValidity(d.id));
    return { fields: [...diffs.map((d) => d.header), ...(noteChanged ? ["Notiz"] : [])], validFrom: timed ? from : "", settled: timed && settled && (!from || from < settled) ? settled : "" };
  }, {
    ...(o.version === undefined ? {} : { expect: { employeeId: id, version: o.version } }),
    after: async (tx, { after, result }) => {
      if (result.fields.length) await employeeAudit(actor, ip, "EMPLOYEE_UPDATED", id, `Personalakte ${after.employees.find((x) => x.id === id)!.personnelNumber} geändert: ${result.fields.join(", ")}`, { felder: result.fields, gueltigAb: result.validFrom || null })(tx);
    },
  });
}

/** Eine Angabe bei mehreren Mitarbeitern ändern. Ohne Datum gilt sie nach der letzten abgeschlossenen Abrechnung. */
export async function bulkUpdate(actor: CurrentUser, ids: string[], path: string, value: string, validFrom: string, ip: string | null): Promise<number> {
  const field = FIELD_BY_PATH.get(path);
  if (!field?.bulk) throw new UserError("Diese Angabe lässt sich nicht gesammelt ändern.");
  if (!value.trim() && path !== "exitDate") throw new UserError(`Bitte einen Wert für „${field.label}“ angeben.`, { [path]: "Bitte ausfüllen." });
  return changeRecords(actor, (store, meta) => {
    let changed = 0;
    for (const id of ids) {
      const e = store.employees.find((x) => x.id === id);
      if (!e) continue;
      const from = records.hasValidity(field.column) ? validFrom || defaultValidFrom(store, id) : "";
      const { next, errors } = applyFields(store, masterOnly(asOf(e, from || meta.today!)), { [path]: value }, { typeDefaults: false });
      try {
        reject(errors);
        if (records.updateEmployee(store, id, next, meta, { validFrom: from }).length) changed++;
      } catch (err) {
        throw err instanceof UserError ? new UserError(`${employeeName(e)}: ${err.message}`) : err;
      }
    }
    return changed;
  }, { after: async (tx, { result }) => { if (result) await audit({ userId: actor.id, username: actor.username, action: "EMPLOYEE_BULK", entityType: "Employee", summary: `${field.label} bei ${result} Mitarbeitern geändert`, details: { mitarbeiter: ids }, ipAddress: ip }, tx); } });
}

/** Späteren Stand (Gehalt, Steuer, Sozialversicherung) entfernen */
export async function removePeriod(actor: CurrentUser, id: string, section: string, validFrom: string, ip: string | null): Promise<void> {
  const block = BLOCK_OF_SECTION[section] as BlockName | undefined;
  if (!block) throw new UserError("Unbekannter Bereich.");
  await changeRecords(actor, (store, meta) => {
    const p = blockPeriods(store.employees.find((x) => x.id === id) ?? ({ employment: {}, tax: {}, sv: {} } as Employee), block).find((x) => x.validFrom === validFrom);
    records.deletePeriod(store, id, block, validFrom, p ? periodText(store, section, p.value) : "", meta);
  }, { after: employeeAudit(actor, ip, "EMPLOYEE_PERIOD_DELETED", id, `Stand ab ${validFrom} entfernt`) });
}

export async function setArchived(actor: CurrentUser, ids: string[], archived: boolean, ip: string | null): Promise<number> {
  assertCan(actor, "employees.archive");
  return changeRecords(actor, (store, meta) => records.setArchived(store, ids, archived, meta), {
    after: async (tx, { before, after }) => {
      for (const e of after.employees) {
        if (ids.includes(e.id) && !!before.employees.find((x) => x.id === e.id)?.archived !== !!e.archived) {
          await employeeAudit(actor, ip, archived ? "EMPLOYEE_ARCHIVED" : "EMPLOYEE_RESTORED", e.id, `Mitarbeiter ${e.personnelNumber} ${archived ? "archiviert" : "reaktiviert"}`)(tx);
        }
      }
    },
  });
}

// ---------------------------------------------------------------------------
// Lesen
// ---------------------------------------------------------------------------

/** Fehlende und falsche Angaben, soweit der Benutzer den Bereich sehen darf. */
export function visibleIssues(actor: CurrentUser, store: Store, e: Employee) {
  const area = (path: string): Area => (FIELD_BY_PATH.get(path)?.section ?? (path === "insurer.rates" ? "kasse" : "person")) as Area;
  return {
    gaps: records.employeeGaps(store, e).filter((g) => canViewArea(actor, area(g.field))),
    problems: records.employeeProblems(store, e).filter((p) => canViewArea(actor, area(p.field))),
  };
}

export interface EmployeeListRow {
  id: string; name: string; personnelNumber: string; jobTitle: string; department: string; employmentType: string; insurer: string; pay: string; state: EmployeeState; gaps: number; blocking: boolean; problems: number;
}

/** Alles, was die Personalakte zeigt – ungefiltert geprüft, gefiltert angezeigt. */
export async function getProfile(actor: CurrentUser, id: string) {
  assertCan(actor, "employees.view");
  const full = await readStore({ history: { employeeId: id } });
  const raw = full.employees.find((e) => e.id === id);
  if (!raw) return null;
  const { version, updatedAt } = await prisma.employee.findUniqueOrThrow({ where: { id }, select: { version: true, updatedAt: true } });
  const store = visibleStore(actor, full), employee = store.employees.find((e) => e.id === id)!;
  const payslips = can(actor, "payroll.view")
    ? await prisma.payslip.findMany({ where: { employeeId: id }, orderBy: [{ year: "desc" }, { month: "desc" }, { version: "desc" }], select: { id: true, year: true, month: true, version: true, status: true, grossTotal: true, payout: true, pdfDocumentId: true, finalizedAt: true } })
    : [];
  return { store, employee, version, updatedAt, payslips, defaultValidFrom: defaultValidFrom(full, id), today: todayIso(), ...visibleIssues(actor, full, raw) };
}
export type EmployeeProfile = NonNullable<Awaited<ReturnType<typeof getProfile>>>;

/** Personalakten mit Suchbegriff (für Auswahllisten) */
export async function employeeOptions(where: Prisma.EmployeeWhereInput = {}): Promise<{ id: string; name: string; personnelNumber: string; status: string }[]> {
  const rows = await prisma.employee.findMany({ where, orderBy: [{ lastName: "asc" }, { firstName: "asc" }], select: { id: true, firstName: true, lastName: true, personnelNumber: true, status: true } });
  return rows.map((r) => ({ id: r.id, name: employeeName(r), personnelNumber: r.personnelNumber, status: r.status }));
}
