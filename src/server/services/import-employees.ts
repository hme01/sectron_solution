import "server-only";
import { prisma, type Tx } from "@/lib/db";
import { decryptString, encryptString, sha256Hex } from "@/lib/crypto";
import { assertCan, can, type CurrentUser } from "@/lib/auth/guard";
import type { Permission } from "@/lib/auth/permissions";
import { audit } from "@/server/audit";
import { ConflictError, UserError } from "@/server/action";
import { EMPLOYEE_CSV_COLUMNS, planEmployeeImport, type FieldChange, type ImportPlan, type ImportRowPlan } from "@/lib/import/employee-csv";
import type { EmployeeMasterData, InsurerData, StoredEmployee } from "@/lib/import/employee-master";
import { draftAsCsv, type ImportDraft } from "@/lib/import/draft";
import { effectiveRates, type InsurerRecord } from "@/lib/import/insurer-csv";
import { parseDateInput } from "@/lib/utils";
import { todayIso } from "./periods";
import { bankSchema, bumpVersion, employeeCreateData, employmentSchema, personalSchema, statusFor, svSchema, taxSchema } from "./employees";
import { loadInsurerRecords } from "./insurers";
import { defaultEntitlement } from "./vacation";

/** Rechte, die für den Import von Stammdaten (alle Abschnitte) nötig sind. */
export const EMPLOYEE_IMPORT_PERMISSIONS: Permission[] = [
  "data.import", "employees.view", "employees.edit", "employees.salary.view", "employees.salary.edit",
  "employees.tax.view", "employees.tax.edit", "employees.sv.view", "employees.sv.edit", "employees.bank.view", "employees.bank.edit",
];

const iso = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null);
const num = (d: unknown) => (d === null || d === undefined ? null : Number(d));
/** Felder, deren Werte nicht in Protokoll und Historie geschrieben werden */
const SECRET_COLUMNS = new Set(["taxId", "svNumber", "iban"]);

export const maskChanges = (changes: FieldChange[]) =>
  changes.map((c) => ({ feld: c.header, alt: SECRET_COLUMNS.has(c.id) && c.from ? "••••" : c.from, neu: SECRET_COLUMNS.has(c.id) && c.to ? "•••• (geändert)" : c.to }));

interface EmploymentRecord { validFrom: string; employmentType: string; payType: string; hourlyWage: number | null; monthlySalary: number | null; weeklyHours: number | null; vacationDaysPerYear: number | null }

interface Meta { version: number; status: string; employments: EmploymentRecord[] }

/** Stand der Datenbank für die Prüfung; Vergütung zum Gültigkeitsbeginn des Imports. */
async function loadContext(validFrom: string) {
  const year = Number(todayIso().slice(0, 4));
  const [rows, insurerRecords, company] = await Promise.all([
    prisma.employee.findMany({ include: { taxData: true, socialInsurance: true, bankAccount: true, employments: { orderBy: { validFrom: "desc" } }, vacationYears: { where: { year } } } }),
    loadInsurerRecords(),
    prisma.company.findFirst({ select: { federalState: true } }),
  ]);
  const meta = new Map<string, Meta>();
  const employees: StoredEmployee[] = rows.map((r) => {
    const entry = iso(r.entryDate)!;
    const at = validFrom > entry ? validFrom : entry;
    const employments = r.employments.map((e) => ({
      validFrom: iso(e.validFrom)!, employmentType: e.employmentType, payType: e.payType, hourlyWage: num(e.hourlyWage),
      monthlySalary: num(e.monthlySalary), weeklyHours: num(e.weeklyHours), vacationDaysPerYear: num(e.vacationDaysPerYear),
    }));
    meta.set(r.id, { version: r.version, status: r.status, employments });
    const em = employments.find((e) => e.validFrom <= at) ?? employments[employments.length - 1];
    const t = r.taxData;
    const s = r.socialInsurance;
    const b = r.bankAccount;
    return {
      id: r.id, archived: r.status === "ARCHIVED", personnelNumber: r.personnelNumber, salutation: r.salutation ?? "",
      firstName: r.firstName, lastName: r.lastName, birthDate: iso(r.birthDate)!, street: r.street ?? "", zip: r.zip ?? "", city: r.city ?? "",
      country: r.country, email: r.email ?? "", phone: r.phone ?? "", department: r.department ?? "", costCenter: r.costCenter ?? "", jobTitle: r.jobTitle ?? "",
      entryDate: entry, exitDate: iso(r.exitDate),
      employment: {
        employmentType: em?.employmentType ?? "VOLLZEIT", payType: (em?.payType as "HOURLY" | "SALARY") ?? "SALARY", hourlyWage: em?.hourlyWage ?? null,
        monthlySalary: em?.monthlySalary ?? null, weeklyHours: em?.weeklyHours ?? null, vacationDaysPerYear: em?.vacationDaysPerYear ?? null,
      },
      tax: {
        taxId: decryptString(t?.taxIdEnc) ?? "", taxClass: t?.taxClass ?? 1, factor: num(t?.factor), childAllowances: num(t?.childAllowances) ?? 0,
        denomination: t?.denomination ?? "--", federalState: t?.federalState ?? "HE", monthlyAllowance: num(t?.monthlyAllowance) ?? 0,
        monthlyAddition: num(t?.monthlyAddition) ?? 0, minijobFlatTax: t?.minijobFlatTax ?? false, shortTermFlatTax: t?.shortTermFlatTax ?? false,
      },
      sv: {
        svNumber: decryptString(s?.svNumberEnc) ?? "", insurerId: s?.healthInsurerId ?? null, kvKey: s?.kvKey ?? "1", rvKey: s?.rvKey ?? "1",
        avKey: s?.avKey ?? "1", pvKey: s?.pvKey ?? "1", personGroup: s?.personGroup ?? "101", numberOfChildren: s?.numberOfChildren ?? 0,
        childrenUnder25: s?.childrenUnder25 ?? 0, midijob: s?.midijob ?? false, multipleEmployment: s?.multipleEmployment ?? false,
        privateKvPremium: num(s?.privateKvPremium), privatePvPremium: num(s?.privatePvPremium), privateBasisPremium: num(s?.privateBasisPremium),
      },
      bank: { accountHolder: b?.accountHolder ?? "", iban: decryptString(b?.ibanEnc) ?? "", bic: b?.bic ?? "", bankName: b?.bankName ?? "" },
      vacationCarryOver: r.vacationYears[0] ? { [String(year)]: Number(r.vacationYears[0].carryOverDays) } : {},
    };
  });
  const insurers: InsurerData[] = insurerRecords.map((i) => ({ id: i.id, name: i.name, betriebsnummer: i.betriebsnummer ?? undefined, ...rateOf(i, todayIso()) }));
  return { year, employees, meta, insurers, insurerRecords, defaultFederalState: company?.federalState ?? "HE" };
}

const rateOf = (i: InsurerRecord, date: string) => {
  const r = effectiveRates(i, date);
  return { additionalRate: r.additionalRate, u1Rate: r.u1Rate, u2Rate: r.u2Rate };
};

type Context = Awaited<ReturnType<typeof loadContext>>;

// ---------------------------------------------------------------------------
// Welche Felder sich ändern
// ---------------------------------------------------------------------------

const same = (a: unknown, b: unknown) => (a ?? "") === (b ?? "");
const pick = <T extends object>(before: T | null, after: T, keys: (keyof T)[]) => (before ? keys.filter((k) => !same(before[k], after[k])) : keys);

const PERSONAL = ["personnelNumber", "salutation", "firstName", "lastName", "birthDate", "street", "zip", "city", "email", "phone", "department", "costCenter", "jobTitle", "entryDate", "exitDate"] as const;
const TAX = ["taxId", "taxClass", "factor", "childAllowances", "denomination", "federalState", "monthlyAllowance", "monthlyAddition", "minijobFlatTax", "shortTermFlatTax"] as const;
const SV = ["svNumber", "insurerId", "kvKey", "rvKey", "avKey", "pvKey", "personGroup", "numberOfChildren", "childrenUnder25", "midijob", "multipleEmployment", "privateKvPremium", "privatePvPremium", "privateBasisPremium"] as const;
const BANK = ["accountHolder", "iban", "bic", "bankName"] as const;
const EMPLOYMENT = ["employmentType", "payType", "hourlyWage", "monthlySalary", "weeklyHours", "vacationDaysPerYear"] as const;

/** KV-Zusatzbeitrag der Personalakte: aus der gewählten Kasse; ohne gesetzliche Kasse 0. */
function kvRateFor(e: EmployeeMasterData, ctx: Context, newInsurers: InsurerData[], date: string): number {
  if (!e.sv.insurerId) return 0;
  const record = ctx.insurerRecords.find((i) => i.id === e.sv.insurerId);
  if (record) return rateOf(record, date).additionalRate;
  return newInsurers.find((i) => i.id === e.sv.insurerId)?.additionalRate ?? 0;
}

const text = (v: unknown) => (v === null || v === undefined ? undefined : String(v));
const rawOf = <T extends object>(o: T, keys: readonly (keyof T)[]) => Object.fromEntries(keys.map((k) => [k, typeof o[k] === "boolean" ? (o[k] ? "on" : "") : text(o[k])]));

/** Die geänderten Abschnitte mit denselben Regeln wie die Formulare prüfen. */
function sections(before: StoredEmployee | null, after: EmployeeMasterData, kvRate: number, validFrom: string) {
  const changed = {
    personal: pick(before, after as StoredEmployee, [...PERSONAL]).length > 0,
    tax: !before || pick(before.tax, after.tax, [...TAX]).length > 0,
    sv: !before || pick(before.sv, after.sv, [...SV]).length > 0,
    bank: !before || pick(before.bank, after.bank, [...BANK]).length > 0,
    employment: !before || pick(before.employment, after.employment, [...EMPLOYMENT]).length > 0,
  };
  const parsed = {
    personal: changed.personal ? personalSchema.safeParse({ ...rawOf(after, [...PERSONAL]), country: after.country }) : null,
    tax: changed.tax ? taxSchema.safeParse(rawOf(after.tax, [...TAX])) : null,
    sv: changed.sv ? svSchema.safeParse({ ...rawOf(after.sv, [...SV]), healthInsurerId: after.sv.insurerId ?? "", kvAdditionalRate: kvRate }) : null,
    bank: changed.bank ? bankSchema.safeParse(rawOf(after.bank, [...BANK])) : null,
    employment: changed.employment ? employmentSchema.safeParse({ ...rawOf(after.employment, [...EMPLOYMENT]), validFrom }) : null,
  };
  const errors = Object.values(parsed).flatMap((p) => (p && !p.success ? p.error.issues.map((i) => i.message) : []));
  return { changed, parsed, errors };
}

const effectiveFrom = (validFrom: string, entryDate: string) => (validFrom > entryDate ? validFrom : entryDate);

// ---------------------------------------------------------------------------
// Prüfen (Vorschau)
// ---------------------------------------------------------------------------

function runPlan(actor: CurrentUser, draft: ImportDraft, ctx: Context): ImportPlan {
  const plan = planEmployeeImport(draftAsCsv(draft.rows, EMPLOYEE_CSV_COLUMNS), {
    employees: ctx.employees,
    insurers: ctx.insurers,
    defaultFederalState: ctx.defaultFederalState,
    carryOverYear: ctx.year,
    strict: true,
    confirmedLines: new Set(draft.rows.filter((r) => r.confirmed).map((r) => r.line)),
    allowNewInsurers: can(actor, "settings.manage"),
    personnelNumberFormat: { start: 1, pad: 5 },
  });
  const fail = (row: ImportRowPlan, messages: string[]) => {
    plan.counts[row.action]--;
    row.action = "error";
    row.data = null;
    row.errors.push(...messages.filter((m) => !row.errors.includes(m)));
    plan.counts.error++;
  };
  for (const row of plan.rows) {
    if (row.action !== "new" && row.action !== "update") continue;
    if (row.action === "new" && !can(actor, "employees.create")) {
      fail(row, ["Für Neuanlagen fehlt das Recht „Mitarbeiter anlegen“."]);
      continue;
    }
    const data = row.data!;
    const before = row.existingId ? ctx.employees.find((e) => e.id === row.existingId)! : null;
    const at = effectiveFrom(draft.validFrom, data.entryDate);
    const rate = kvRateFor(data, ctx, plan.newInsurers, at);
    // Platzhalter einer noch anzulegenden Kasse ist für die Prüfung gültig
    const s = sections(before, data, rate, before ? at : data.entryDate);
    if (s.errors.length) {
      fail(row, s.errors);
      continue;
    }
    if (!before) continue;
    const meta = ctx.meta.get(before.id)!;
    if (s.changed.employment) {
      row.warnings.push(`Vergütungs-/Beschäftigungsangaben gelten ab ${at.split("-").reverse().join(".")} (bisherige Stände bleiben erhalten).`);
      const later = meta.employments.filter((e) => e.validFrom > at).map((e) => e.validFrom.split("-").reverse().join("."));
      if (later.length) row.warnings.push(`Es gibt spätere Stände (ab ${later.join(", ")}) – diese bleiben unverändert und gelten ab dann.`);
    }
    if (!same(before.sv.insurerId, data.sv.insurerId)) row.warnings.push(`KV-Zusatzbeitrag der Personalakte wird auf ${rate.toLocaleString("de-DE")} % gesetzt (neue Krankenkasse).`);
  }
  return plan;
}

/** Ändert sich die Vorschau (Datei bearbeitet oder Datenbank inzwischen geändert), ändert sich der Wert. */
function fingerprint(draft: ImportDraft, plan: ImportPlan, ctx: Context): string {
  return sha256Hex(Buffer.from(JSON.stringify({
    validFrom: draft.validFrom,
    rows: plan.rows.map((r) => [r.line, r.action, r.existingId, r.data, r.changedFields, r.existingId ? ctx.meta.get(r.existingId)?.version : null, draft.rows.find((d) => d.line === r.line)?.include]),
    insurers: plan.newInsurers,
  })));
}

export async function previewEmployeeImport(actor: CurrentUser, draft: ImportDraft) {
  assertCan(actor, ...EMPLOYEE_IMPORT_PERMISSIONS);
  const ctx = await loadContext(draft.validFrom);
  const plan = runPlan(actor, draft, ctx);
  return { plan, fingerprint: fingerprint(draft, plan, ctx) };
}

// ---------------------------------------------------------------------------
// Übernehmen
// ---------------------------------------------------------------------------

export interface AppliedItem { entityType: "Employee" | "HealthInsurer"; entityId: string | null; line: number; label: string; action: "CREATED" | "UPDATED" | "SKIPPED" | "ERROR"; changes?: object; messages?: string[] }

async function updateEmployee(tx: Tx, actor: CurrentUser, row: ImportRowPlan, ctx: Context, draft: ImportDraft, after: EmployeeMasterData) {
  const id = row.existingId!;
  const before = ctx.employees.find((e) => e.id === id)!;
  const meta = ctx.meta.get(id)!;
  const at = effectiveFrom(draft.validFrom, after.entryDate);
  const rate = kvRateFor(after, ctx, [], at);
  const s = sections(before, after, rate, at);
  if (s.errors.length) throw new UserError(`${row.label}: ${s.errors.join(" ")}`);

  const personalChanged = pick(before, after as StoredEmployee, [...PERSONAL]);
  const personal: Record<string, unknown> = {};
  if (s.parsed.personal?.success) {
    const d = s.parsed.personal.data;
    for (const k of personalChanged) {
      const key = k as (typeof PERSONAL)[number];
      const value = d[key];
      personal[key] = key === "birthDate" || key === "entryDate" || key === "exitDate" ? (value ? parseDateInput(value) : null) : (value ?? null);
    }
  }
  const exit = "exitDate" in personal ? (personal.exitDate as Date | null) : before.exitDate ? parseDateInput(before.exitDate) : null;
  await bumpVersion(tx, id, meta.version, { ...personal, ...("exitDate" in personal ? { status: statusFor(exit, meta.status) } : {}), updatedById: actor.id });

  if (s.parsed.tax?.success) {
    const d = s.parsed.tax.data;
    const all = { taxIdEnc: encryptString(d.taxId), taxClass: d.taxClass, factor: d.factor ?? null, childAllowances: d.childAllowances, denomination: d.denomination, federalState: d.federalState, monthlyAllowance: d.monthlyAllowance, monthlyAddition: d.monthlyAddition, minijobFlatTax: d.minijobFlatTax, shortTermFlatTax: d.shortTermFlatTax };
    const keys = pick(before.tax, after.tax, [...TAX]).map((k) => (k === "taxId" ? "taxIdEnc" : k));
    const update = Object.fromEntries(Object.entries(all).filter(([k]) => keys.includes(k as never)));
    await tx.employeeTaxData.upsert({ where: { employeeId: id }, create: { employeeId: id, ...all }, update });
  }
  if (s.parsed.sv?.success) {
    const d = s.parsed.sv.data;
    const all = { svNumberEnc: encryptString(d.svNumber), healthInsurerId: d.healthInsurerId ?? null, kvAdditionalRate: d.kvAdditionalRate, kvKey: d.kvKey, rvKey: d.rvKey, avKey: d.avKey, pvKey: d.pvKey, personGroup: d.personGroup, numberOfChildren: d.numberOfChildren, childrenUnder25: d.childrenUnder25, midijob: d.midijob, multipleEmployment: d.multipleEmployment, privateKvPremium: d.privateKvPremium ?? null, privatePvPremium: d.privatePvPremium ?? null, privateBasisPremium: d.privateBasisPremium ?? null };
    const changed = pick(before.sv, after.sv, [...SV]);
    const keys: string[] = changed.map((k) => (k === "svNumber" ? "svNumberEnc" : k === "insurerId" ? "healthInsurerId" : k));
    if (changed.includes("insurerId")) keys.push("kvAdditionalRate");
    const update = Object.fromEntries(Object.entries(all).filter(([k]) => keys.includes(k)));
    await tx.employeeSocialInsurance.upsert({ where: { employeeId: id }, create: { employeeId: id, ...all }, update });
  }
  if (s.parsed.bank?.success) {
    const d = s.parsed.bank.data;
    const all = { accountHolder: d.accountHolder ?? null, ibanEnc: encryptString(d.iban), bic: d.bic ?? null, bankName: d.bankName ?? null };
    const keys: string[] = pick(before.bank, after.bank, [...BANK]).map((k) => (k === "iban" ? "ibanEnc" : k));
    const update = Object.fromEntries(Object.entries(all).filter(([k]) => keys.includes(k)));
    await tx.employeeBankAccount.upsert({ where: { employeeId: id }, create: { employeeId: id, ...all }, update });
  }
  if (s.parsed.employment?.success) {
    const d = s.parsed.employment.data;
    const validFrom = parseDateInput(at)!;
    const values = { employmentType: d.employmentType, payType: d.payType, hourlyWage: d.hourlyWage ?? null, monthlySalary: d.monthlySalary ?? null, weeklyHours: d.weeklyHours ?? null, vacationDaysPerYear: d.vacationDaysPerYear ?? null };
    await tx.employment.upsert({
      where: { employeeId_validFrom: { employeeId: id, validFrom } },
      create: { employeeId: id, validFrom, ...values, note: "Datenimport", createdById: actor.id },
      update: values,
    });
  }
}

async function saveCarryOver(tx: Tx, employeeId: string, year: number, days: number) {
  const entitlement = await defaultEntitlement(employeeId, year, tx);
  await tx.vacationEntitlement.upsert({
    where: { employeeId_year: { employeeId, year } },
    create: { employeeId, year, entitlementDays: entitlement, carryOverDays: days },
    update: { carryOverDays: days },
  });
}

/**
 * Übernimmt die gewählten Zeilen in einer Transaktion. `expected` ist der Stand der
 * Vorschau, die der Anwender freigegeben hat.
 */
export async function applyEmployeeDraft(actor: CurrentUser, draft: ImportDraft, expected: string, ip: string | null, finish: (tx: Tx, items: AppliedItem[]) => Promise<void>) {
  assertCan(actor, ...EMPLOYEE_IMPORT_PERMISSIONS);
  const ctx = await loadContext(draft.validFrom);
  const plan = runPlan(actor, draft, ctx);
  if (plan.fileErrors.length) throw new UserError(plan.fileErrors[0]!);
  if (fingerprint(draft, plan, ctx) !== expected) throw new ConflictError("Die Daten haben sich seit der Vorschau geändert. Bitte die Vorschau erneut prüfen und dann freigeben.");
  const include = new Set(draft.rows.filter((r) => r.include).map((r) => r.line));
  const chosen = plan.rows.filter((r) => (r.action === "new" || r.action === "update") && include.has(r.line));
  if (!chosen.length) throw new UserError("Es ist keine Zeile zum Übernehmen ausgewählt.");

  await prisma.$transaction(async (tx) => {
    const items: AppliedItem[] = [];
    const insurerIds = new Map<string, string>();
    for (const draftInsurer of plan.newInsurers) {
      if (!chosen.some((r) => r.data!.sv.insurerId === draftInsurer.id)) continue;
      assertCan(actor, "settings.manage");
      const created = await tx.healthInsurer.create({ data: { name: draftInsurer.name, betriebsnummer: draftInsurer.betriebsnummer ?? null, additionalRate: draftInsurer.additionalRate, u1Rate: draftInsurer.u1Rate, u2Rate: draftInsurer.u2Rate } });
      insurerIds.set(draftInsurer.id, created.id);
      items.push({ entityType: "HealthInsurer", entityId: created.id, line: 0, label: created.name, action: "CREATED" });
      await audit({ userId: actor.id, username: actor.username, action: "INSURER_CREATED", entityType: "HealthInsurer", entityId: created.id, summary: `Krankenkasse ${created.name} per Datenimport angelegt`, ipAddress: ip }, tx);
    }

    for (const row of plan.rows) {
      const messages = [...row.errors, ...row.warnings];
      if (!chosen.includes(row)) {
        items.push({ entityType: "Employee", entityId: row.existingId, line: row.line, label: row.label, action: row.action === "error" ? "ERROR" : "SKIPPED", messages: row.action === "unchanged" ? ["Keine Änderung."] : row.action === "error" ? messages : ["Nicht ausgewählt."] });
        continue;
      }
      const data = structuredClone(row.data!);
      const insurerId = data.sv.insurerId;
      if (insurerId && insurerIds.has(insurerId)) data.sv.insurerId = insurerIds.get(insurerId)!;
      let employeeId = row.existingId;
      if (!row.existingId) {
        const rate = data.sv.insurerId ? (insurerIds.has(insurerId!) ? plan.newInsurers.find((i) => i.id === insurerId)!.additionalRate : kvRateFor(data, ctx, [], data.entryDate > todayIso() ? data.entryDate : todayIso())) : 0;
        const s = sections(null, data, rate, data.entryDate);
        if (s.errors.length) throw new UserError(`${row.label}: ${s.errors.join(" ")}`);
        const p = s.parsed;
        const created = await tx.employee.create({
          data: employeeCreateData({ personal: p.personal!.data!, tax: p.tax!.data!, sv: p.sv!.data!, bank: p.bank!.data!, employment: p.employment!.data! }, actor.id),
        });
        employeeId = created.id;
        await audit({ userId: actor.id, username: actor.username, action: "EMPLOYEE_CREATED", entityType: "Employee", entityId: created.id, summary: `Mitarbeiter ${created.personnelNumber} ${created.firstName} ${created.lastName} per Datenimport angelegt`, ipAddress: ip }, tx);
        items.push({ entityType: "Employee", entityId: created.id, line: row.line, label: row.label, action: "CREATED", messages: row.warnings });
      } else {
        await updateEmployee(tx, actor, row, ctx, draft, data);
        await audit({ userId: actor.id, username: actor.username, action: "EMPLOYEE_IMPORT_UPDATED", entityType: "Employee", entityId: row.existingId, summary: `Stammdaten ${row.label} per Datenimport geändert`, details: { aenderungen: maskChanges(row.changedFields) }, ipAddress: ip }, tx);
        items.push({ entityType: "Employee", entityId: row.existingId, line: row.line, label: row.label, action: "UPDATED", changes: maskChanges(row.changedFields), messages: row.warnings });
      }
      const carryDays = data.vacationCarryOver?.[String(ctx.year)];
      const before = row.existingId ? ctx.employees.find((e) => e.id === row.existingId) : null;
      if (carryDays !== undefined && carryDays !== before?.vacationCarryOver?.[String(ctx.year)]) await saveCarryOver(tx, employeeId!, ctx.year, carryDays);
    }
    await finish(tx, items);
  }, { timeout: 60_000, maxWait: 10_000 });
}
