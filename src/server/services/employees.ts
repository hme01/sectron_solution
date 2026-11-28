import "server-only";
import { z } from "zod";
import { prisma, type Tx } from "@/lib/db";
import { decryptString, encryptString, maskValue } from "@/lib/crypto";
import { can, assertCan, type CurrentUser } from "@/lib/auth/guard";
import { audit, diff } from "@/server/audit";
import { ConflictError, UserError } from "@/server/action";
import {
  bicSchema, checkbox, dateString, decimal, federalStateSchema, ibanSchema, optionalDateString, optionalDecimal, optionalText,
  requiredText, svNumberSchema, taxIdSchema, zipSchema,
} from "@/lib/validation/schemas";
import { AV_KEYS, DENOMINATIONS, EMPLOYMENT_TYPES, KV_KEYS, PAY_TYPES, PERSON_GROUPS, PV_KEYS, RV_KEYS } from "@/lib/payroll/sv-keys";
import { parseDateInput } from "@/lib/utils";
import { todayIso } from "./periods";
import type { Prisma } from "@/generated/prisma/client";

// ---------------------------------------------------------------------------
// Schemas (zentrale Validierung)
// ---------------------------------------------------------------------------

const keyEnum = (obj: Record<string, string>, label: string) => z.enum(Object.keys(obj) as [string, ...string[]], { error: `${label}: ungültige Auswahl.` });

export const personalSchema = z
  .object({
    personnelNumber: requiredText("Personalnummer", 20).regex(/^[A-Za-z0-9-]+$/, "Nur Buchstaben, Ziffern und Bindestrich."),
    salutation: optionalText(20),
    firstName: requiredText("Vorname", 100),
    lastName: requiredText("Nachname", 100),
    birthDate: dateString("Geburtsdatum"),
    street: optionalText(),
    zip: zipSchema,
    city: optionalText(),
    country: z.preprocess((v) => (v === "" || v === undefined ? "DE" : v), z.string().length(2)),
    email: z.preprocess((v) => (v === "" ? undefined : v), z.string().email("Ungültige E-Mail-Adresse.").optional()),
    phone: optionalText(40),
    department: optionalText(100),
    costCenter: optionalText(30),
    jobTitle: optionalText(100),
    entryDate: dateString("Eintrittsdatum"),
    exitDate: optionalDateString,
    notes: optionalText(2000),
  })
  .refine((d) => !d.exitDate || d.exitDate >= d.entryDate, { message: "Austritt vor Eintritt.", path: ["exitDate"] })
  .refine((d) => d.birthDate < d.entryDate, { message: "Geburtsdatum muss vor dem Eintritt liegen.", path: ["birthDate"] });

export const taxSchema = z
  .object({
    taxId: taxIdSchema,
    taxClass: z.coerce.number().int().min(1, "Steuerklasse 1–6.").max(6, "Steuerklasse 1–6."),
    factor: optionalDecimal("Faktor", { min: 0.001, max: 0.999 }),
    childAllowances: decimal("Kinderfreibeträge", { min: 0, max: 20 }).refine((v) => Math.round(v * 2) === v * 2, "In 0,5er-Schritten."),
    denomination: keyEnum(DENOMINATIONS, "Konfession"),
    federalState: federalStateSchema,
    monthlyAllowance: decimal("Freibetrag", { min: 0, max: 100000 }),
    monthlyAddition: decimal("Hinzurechnungsbetrag", { min: 0, max: 100000 }),
    minijobFlatTax: checkbox,
    shortTermFlatTax: checkbox,
  })
  .refine((d) => !d.factor || d.taxClass === 4, { message: "Faktor nur bei Steuerklasse IV.", path: ["factor"] });

export const svSchema = z
  .object({
    svNumber: svNumberSchema,
    healthInsurerId: z.preprocess((v) => (v === "" ? undefined : v), z.string().optional()),
    kvAdditionalRate: decimal("KV-Zusatzbeitrag", { min: 0, max: 10 }),
    kvKey: keyEnum(KV_KEYS, "KV"),
    rvKey: keyEnum(RV_KEYS, "RV"),
    avKey: keyEnum(AV_KEYS, "AV"),
    pvKey: keyEnum(PV_KEYS, "PV"),
    personGroup: keyEnum(PERSON_GROUPS, "Personengruppe"),
    numberOfChildren: z.coerce.number().int().min(0).max(30),
    childrenUnder25: z.coerce.number().int().min(0).max(30),
    midijob: checkbox,
    multipleEmployment: checkbox,
    privateKvPremium: optionalDecimal("PKV-Beitrag", { min: 0, max: 5000 }),
    privatePvPremium: optionalDecimal("PPV-Beitrag", { min: 0, max: 1000 }),
    privateBasisPremium: optionalDecimal("Basisbeitrag", { min: 0, max: 6000 }),
  })
  .refine((d) => d.childrenUnder25 <= d.numberOfChildren, { message: "Darf die Kinderanzahl nicht übersteigen.", path: ["childrenUnder25"] });

export const employmentSchema = z
  .object({
    validFrom: dateString("Gültig ab"),
    employmentType: keyEnum(EMPLOYMENT_TYPES, "Beschäftigungsart"),
    payType: keyEnum(PAY_TYPES, "Vergütungsart"),
    hourlyWage: optionalDecimal("Stundenlohn", { min: 0, max: 1000 }),
    monthlySalary: optionalDecimal("Monatsgehalt", { min: 0, max: 1000000 }),
    weeklyHours: optionalDecimal("Wochenstunden", { min: 0, max: 80 }),
    vacationDaysPerYear: optionalDecimal("Urlaubstage", { min: 0, max: 60 }),
    note: optionalText(500),
  })
  .refine((d) => d.payType !== "HOURLY" || (d.hourlyWage ?? 0) > 0, { message: "Stundenlohn erforderlich.", path: ["hourlyWage"] })
  .refine((d) => d.payType !== "SALARY" || (d.monthlySalary ?? 0) > 0, { message: "Monatsgehalt erforderlich.", path: ["monthlySalary"] });

/** Beschäftigungsdaten ohne Vergütung (für Personalverwaltung ohne Gehaltsrecht). */
export const employmentBasicSchema = z.object({
  validFrom: dateString("Gültig ab"),
  employmentType: keyEnum(EMPLOYMENT_TYPES, "Beschäftigungsart"),
  weeklyHours: optionalDecimal("Wochenstunden", { min: 0, max: 80 }),
  vacationDaysPerYear: optionalDecimal("Urlaubstage", { min: 0, max: 60 }),
  note: optionalText(500),
});

export const bankSchema = z.object({
  accountHolder: optionalText(),
  iban: ibanSchema,
  bic: bicSchema,
  bankName: optionalText(),
});

// ---------------------------------------------------------------------------
// Hilfen
// ---------------------------------------------------------------------------

const toDate = (s: string | undefined | null) => (s ? parseDateInput(s) : null);
const nul = <T,>(v: T | undefined) => (v === undefined ? null : v);

function statusFor(exitDate: Date | null, current: string): "ACTIVE" | "EXITED" | "ARCHIVED" {
  if (current === "ARCHIVED") return "ARCHIVED";
  if (exitDate && exitDate.toISOString().slice(0, 10) < todayIso()) return "EXITED";
  return "ACTIVE";
}

/** Erhöht die Versionsnummer nur, wenn sie unverändert ist (optimistische Sperre). */
async function bumpVersion(tx: Tx, id: string, expectedVersion: number, data: Prisma.EmployeeUpdateManyMutationInput = {}) {
  const res = await tx.employee.updateMany({ where: { id, version: expectedVersion }, data: { ...data, version: { increment: 1 } } });
  if (res.count !== 1) throw new ConflictError();
}

export async function suggestPersonnelNumber(): Promise<string> {
  const rows = await prisma.employee.findMany({ select: { personnelNumber: true } });
  const max = rows.map((r) => Number(r.personnelNumber)).filter((n) => Number.isFinite(n)).reduce((a, b) => Math.max(a, b), 0);
  return String(max + 1).padStart(5, "0");
}

// ---------------------------------------------------------------------------
// Anlegen
// ---------------------------------------------------------------------------

export async function createEmployee(actor: CurrentUser, raw: Record<string, string | undefined>, ip: string | null): Promise<string> {
  assertCan(actor, "employees.create");
  const personal = personalSchema.parse(raw);
  if (await prisma.employee.findUnique({ where: { personnelNumber: personal.personnelNumber } })) {
    throw new UserError("Personalnummer bereits vergeben.", { personnelNumber: "Bereits vergeben." });
  }
  const canSalary = can(actor, "employees.salary.edit");
  const employment = canSalary
    ? employmentSchema.parse({ ...raw, validFrom: raw.validFrom ?? personal.entryDate })
    : { ...employmentBasicSchema.parse({ ...raw, validFrom: raw.validFrom ?? personal.entryDate }), payType: "HOURLY", hourlyWage: undefined, monthlySalary: undefined };
  const tax = can(actor, "employees.tax.edit") ? taxSchema.parse(raw) : null;
  const sv = can(actor, "employees.sv.edit") ? svSchema.parse(raw) : null;
  const bank = can(actor, "employees.bank.edit") ? bankSchema.parse(raw) : null;

  const isMini = employment.employmentType === "MINIJOB";
  const isShort = employment.employmentType === "KURZFRISTIG";
  const employee = await prisma.$transaction(async (tx) => {
    const e = await tx.employee.create({
      data: {
        personnelNumber: personal.personnelNumber,
        salutation: nul(personal.salutation),
        firstName: personal.firstName,
        lastName: personal.lastName,
        birthDate: toDate(personal.birthDate)!,
        street: nul(personal.street),
        zip: nul(personal.zip),
        city: nul(personal.city),
        country: personal.country,
        email: nul(personal.email),
        phone: nul(personal.phone),
        department: nul(personal.department),
        costCenter: nul(personal.costCenter),
        jobTitle: nul(personal.jobTitle),
        entryDate: toDate(personal.entryDate)!,
        exitDate: toDate(personal.exitDate),
        status: statusFor(toDate(personal.exitDate), "ACTIVE"),
        notes: nul(personal.notes),
        createdById: actor.id,
        updatedById: actor.id,
        taxData: {
          create: tax
            ? { taxIdEnc: encryptString(tax.taxId), taxClass: tax.taxClass, factor: nul(tax.factor), childAllowances: tax.childAllowances, denomination: tax.denomination, federalState: tax.federalState, monthlyAllowance: tax.monthlyAllowance, monthlyAddition: tax.monthlyAddition, minijobFlatTax: tax.minijobFlatTax, shortTermFlatTax: tax.shortTermFlatTax }
            : { minijobFlatTax: isMini },
        },
        socialInsurance: {
          create: sv
            ? { svNumberEnc: encryptString(sv.svNumber), healthInsurerId: nul(sv.healthInsurerId), kvAdditionalRate: sv.kvAdditionalRate, kvKey: sv.kvKey, rvKey: sv.rvKey, avKey: sv.avKey, pvKey: sv.pvKey, personGroup: sv.personGroup, numberOfChildren: sv.numberOfChildren, childrenUnder25: sv.childrenUnder25, midijob: sv.midijob, multipleEmployment: sv.multipleEmployment, privateKvPremium: nul(sv.privateKvPremium), privatePvPremium: nul(sv.privatePvPremium), privateBasisPremium: nul(sv.privateBasisPremium) }
            : isMini
              ? { kvKey: "6", rvKey: "1", avKey: "0", pvKey: "0", personGroup: "109" }
              : isShort
                ? { kvKey: "0", rvKey: "0", avKey: "0", pvKey: "0", personGroup: "110" }
                : {},
        },
        bankAccount: { create: bank ? { accountHolder: nul(bank.accountHolder), ibanEnc: encryptString(bank.iban), bic: nul(bank.bic), bankName: nul(bank.bankName) } : {} },
        employments: {
          create: {
            validFrom: toDate(employment.validFrom)!,
            employmentType: employment.employmentType,
            payType: employment.payType,
            hourlyWage: nul(employment.hourlyWage),
            monthlySalary: nul(employment.monthlySalary),
            weeklyHours: nul(employment.weeklyHours),
            vacationDaysPerYear: nul(employment.vacationDaysPerYear),
            note: nul(employment.note),
            createdById: actor.id,
          },
        },
      },
    });
    await audit({ userId: actor.id, username: actor.username, action: "EMPLOYEE_CREATED", entityType: "Employee", entityId: e.id, summary: `Mitarbeiter ${e.personnelNumber} ${e.firstName} ${e.lastName} angelegt`, ipAddress: ip }, tx);
    return e;
  });
  return employee.id;
}

// ---------------------------------------------------------------------------
// Bearbeiten (je Abschnitt eigene Berechtigung)
// ---------------------------------------------------------------------------

export async function updatePersonal(actor: CurrentUser, id: string, raw: Record<string, string | undefined>, version: number, ip: string | null) {
  assertCan(actor, "employees.edit");
  const d = personalSchema.parse(raw);
  const before = await prisma.employee.findUniqueOrThrow({ where: { id } });
  const clash = await prisma.employee.findFirst({ where: { personnelNumber: d.personnelNumber, NOT: { id } } });
  if (clash) throw new UserError("Personalnummer bereits vergeben.", { personnelNumber: "Bereits vergeben." });
  const data = {
    personnelNumber: d.personnelNumber, salutation: nul(d.salutation), firstName: d.firstName, lastName: d.lastName,
    birthDate: toDate(d.birthDate)!, street: nul(d.street), zip: nul(d.zip), city: nul(d.city), country: d.country,
    email: nul(d.email), phone: nul(d.phone), department: nul(d.department), costCenter: nul(d.costCenter), jobTitle: nul(d.jobTitle),
    entryDate: toDate(d.entryDate)!, exitDate: toDate(d.exitDate), notes: nul(d.notes),
  };
  await prisma.$transaction(async (tx) => {
    await bumpVersion(tx, id, version, { ...data, status: statusFor(data.exitDate, before.status), updatedById: actor.id });
    await audit({ userId: actor.id, username: actor.username, action: "EMPLOYEE_PERSONAL", entityType: "Employee", entityId: id, summary: `Persönliche Daten ${d.personnelNumber} geändert`, details: diff(before as unknown as Record<string, unknown>, data), ipAddress: ip }, tx);
  });
}

export async function updateTax(actor: CurrentUser, id: string, raw: Record<string, string | undefined>, version: number, ip: string | null) {
  assertCan(actor, "employees.tax.edit");
  const d = taxSchema.parse(raw);
  const before = await prisma.employeeTaxData.findUnique({ where: { employeeId: id } });
  const data = { taxIdEnc: encryptString(d.taxId), taxClass: d.taxClass, factor: nul(d.factor), childAllowances: d.childAllowances, denomination: d.denomination, federalState: d.federalState, monthlyAllowance: d.monthlyAllowance, monthlyAddition: d.monthlyAddition, minijobFlatTax: d.minijobFlatTax, shortTermFlatTax: d.shortTermFlatTax };
  await prisma.$transaction(async (tx) => {
    await bumpVersion(tx, id, version, { updatedById: actor.id });
    await tx.employeeTaxData.upsert({ where: { employeeId: id }, create: { employeeId: id, ...data }, update: data });
    const { taxIdEnc: _a, ...cmp } = data;
    void _a;
    await audit({ userId: actor.id, username: actor.username, action: "EMPLOYEE_TAX", entityType: "Employee", entityId: id, summary: "Steuerdaten geändert", details: { ...diff((before ?? {}) as unknown as Record<string, unknown>, cmp), ...(before && decryptString(before.taxIdEnc) !== (d.taxId ?? null) ? { taxId: "geändert" } : {}) }, ipAddress: ip }, tx);
  });
}

export async function updateSv(actor: CurrentUser, id: string, raw: Record<string, string | undefined>, version: number, ip: string | null) {
  assertCan(actor, "employees.sv.edit");
  const d = svSchema.parse(raw);
  if (d.healthInsurerId && !(await prisma.healthInsurer.findUnique({ where: { id: d.healthInsurerId } }))) throw new UserError("Krankenkasse nicht gefunden.");
  const before = await prisma.employeeSocialInsurance.findUnique({ where: { employeeId: id } });
  const data = { svNumberEnc: encryptString(d.svNumber), healthInsurerId: nul(d.healthInsurerId), kvAdditionalRate: d.kvAdditionalRate, kvKey: d.kvKey, rvKey: d.rvKey, avKey: d.avKey, pvKey: d.pvKey, personGroup: d.personGroup, numberOfChildren: d.numberOfChildren, childrenUnder25: d.childrenUnder25, midijob: d.midijob, multipleEmployment: d.multipleEmployment, privateKvPremium: nul(d.privateKvPremium), privatePvPremium: nul(d.privatePvPremium), privateBasisPremium: nul(d.privateBasisPremium) };
  await prisma.$transaction(async (tx) => {
    await bumpVersion(tx, id, version, { updatedById: actor.id });
    await tx.employeeSocialInsurance.upsert({ where: { employeeId: id }, create: { employeeId: id, ...data }, update: data });
    const { svNumberEnc: _s, ...cmp } = data;
    void _s;
    await audit({ userId: actor.id, username: actor.username, action: "EMPLOYEE_SV", entityType: "Employee", entityId: id, summary: "Sozialversicherungsdaten geändert", details: { ...diff((before ?? {}) as unknown as Record<string, unknown>, cmp), ...(before && decryptString(before.svNumberEnc) !== (d.svNumber ?? null) ? { svNumber: "geändert" } : {}) }, ipAddress: ip }, tx);
  });
}

export async function updateBank(actor: CurrentUser, id: string, raw: Record<string, string | undefined>, version: number, ip: string | null) {
  assertCan(actor, "employees.bank.edit");
  const d = bankSchema.parse(raw);
  const data = { accountHolder: nul(d.accountHolder), ibanEnc: encryptString(d.iban), bic: nul(d.bic), bankName: nul(d.bankName) };
  await prisma.$transaction(async (tx) => {
    await bumpVersion(tx, id, version, { updatedById: actor.id });
    await tx.employeeBankAccount.upsert({ where: { employeeId: id }, create: { employeeId: id, ...data }, update: data });
    await audit({ userId: actor.id, username: actor.username, action: "EMPLOYEE_BANK", entityType: "Employee", entityId: id, summary: "Bankverbindung geändert", details: { iban: "geändert", bankName: d.bankName ?? null }, ipAddress: ip }, tx);
  });
}

/**
 * Speichert einen Beschäftigungs-/Vergütungsstand. Gleiches „Gültig ab“ wie ein
 * bestehender Stand → Korrektur, sonst neuer Stand (Historie bleibt erhalten).
 * Ohne Gehaltsrecht werden Vergütungsfelder aus dem vorherigen Stand übernommen.
 */
export async function saveEmployment(actor: CurrentUser, id: string, raw: Record<string, string | undefined>, version: number, ip: string | null) {
  const canSalary = can(actor, "employees.salary.edit");
  if (!canSalary) assertCan(actor, "employees.edit");
  const validFrom = toDate(raw.validFrom ?? "");
  if (!validFrom) throw new UserError("Bitte „Gültig ab“ angeben.", { validFrom: "Pflichtfeld." });
  const previous = await prisma.employment.findFirst({ where: { employeeId: id, validFrom: { lte: validFrom } }, orderBy: { validFrom: "desc" } });
  const d = canSalary
    ? employmentSchema.parse(raw)
    : { ...employmentBasicSchema.parse(raw), payType: previous?.payType ?? "HOURLY", hourlyWage: previous?.hourlyWage ? Number(previous.hourlyWage) : undefined, monthlySalary: previous?.monthlySalary ? Number(previous.monthlySalary) : undefined };
  const employee = await prisma.employee.findUniqueOrThrow({ where: { id } });
  if (validFrom < employee.entryDate) throw new UserError("„Gültig ab“ liegt vor dem Eintritt.", { validFrom: "Vor Eintritt." });
  const data = {
    employmentType: d.employmentType, payType: d.payType, hourlyWage: nul(d.hourlyWage), monthlySalary: nul(d.monthlySalary),
    weeklyHours: nul(d.weeklyHours), vacationDaysPerYear: nul(d.vacationDaysPerYear), note: nul(d.note),
  };
  await prisma.$transaction(async (tx) => {
    await bumpVersion(tx, id, version, { updatedById: actor.id });
    await tx.employment.upsert({
      where: { employeeId_validFrom: { employeeId: id, validFrom } },
      create: { employeeId: id, validFrom, ...data, createdById: actor.id },
      update: data,
    });
    await audit({
      userId: actor.id, username: actor.username, action: "EMPLOYEE_EMPLOYMENT", entityType: "Employee", entityId: id,
      summary: `Beschäftigung/Vergütung ab ${raw.validFrom} gespeichert`,
      details: canSalary ? { ...data, hourlyWage: data.hourlyWage, monthlySalary: data.monthlySalary } : { employmentType: data.employmentType, weeklyHours: data.weeklyHours },
      ipAddress: ip,
    }, tx);
  });
}

export async function deleteEmploymentRecord(actor: CurrentUser, employeeId: string, employmentId: string, ip: string | null) {
  assertCan(actor, "employees.salary.edit");
  const count = await prisma.employment.count({ where: { employeeId } });
  if (count <= 1) throw new UserError("Der einzige Beschäftigungsstand kann nicht gelöscht werden.");
  const rec = await prisma.employment.findFirstOrThrow({ where: { id: employmentId, employeeId } });
  await prisma.employment.delete({ where: { id: rec.id } });
  await audit({ userId: actor.id, username: actor.username, action: "EMPLOYEE_EMPLOYMENT_DELETED", entityType: "Employee", entityId: employeeId, summary: `Beschäftigungsstand ab ${rec.validFrom.toISOString().slice(0, 10)} gelöscht`, ipAddress: ip });
}

export async function setArchived(actor: CurrentUser, id: string, archived: boolean, ip: string | null) {
  assertCan(actor, "employees.archive");
  const e = await prisma.employee.findUniqueOrThrow({ where: { id } });
  await prisma.employee.update({
    where: { id },
    data: { status: archived ? "ARCHIVED" : statusFor(e.exitDate, "ACTIVE"), archivedAt: archived ? new Date() : null, version: { increment: 1 } },
  });
  await audit({ userId: actor.id, username: actor.username, action: archived ? "EMPLOYEE_ARCHIVED" : "EMPLOYEE_RESTORED", entityType: "Employee", entityId: id, summary: `Mitarbeiter ${e.personnelNumber} ${archived ? "archiviert" : "reaktiviert"}`, ipAddress: ip });
}

/** Endgültiges Löschen nur ohne Abrechnungen (z. B. versehentlich angelegt). */
export async function deleteEmployee(actor: CurrentUser, id: string, ip: string | null) {
  assertCan(actor, "employees.archive");
  if (actor.roleKey !== "ADMIN") throw new UserError("Nur Administratoren dürfen Mitarbeiter endgültig löschen.");
  const e = await prisma.employee.findUniqueOrThrow({ where: { id }, include: { _count: { select: { payslips: true } } } });
  if (e._count.payslips > 0) throw new UserError("Für diesen Mitarbeiter existieren Abrechnungen (Aufbewahrungspflicht). Bitte archivieren statt löschen.");
  await prisma.$transaction(async (tx) => {
    await tx.document.deleteMany({ where: { employeeId: id } });
    await tx.employee.delete({ where: { id } });
    await audit({ userId: actor.id, username: actor.username, action: "EMPLOYEE_DELETED", entityType: "Employee", entityId: id, summary: `Mitarbeiter ${e.personnelNumber} gelöscht (ohne Abrechnungen)`, ipAddress: ip }, tx);
  });
}

// ---------------------------------------------------------------------------
// Lesen (nur freigegebene Abschnitte, sensible Felder nur mit Recht entschlüsselt)
// ---------------------------------------------------------------------------

export async function listEmployees(actor: CurrentUser, filter: { q?: string; status?: string; department?: string }) {
  assertCan(actor, "employees.view");
  const where: Prisma.EmployeeWhereInput = {};
  if (filter.status === "ACTIVE" || filter.status === "EXITED" || filter.status === "ARCHIVED") where.status = filter.status;
  else where.status = { not: "ARCHIVED" };
  if (filter.department) where.department = filter.department;
  if (filter.q) {
    const q = filter.q.trim().slice(0, 100);
    where.OR = [
      { personnelNumber: { contains: q, mode: "insensitive" } },
      { firstName: { contains: q, mode: "insensitive" } },
      { lastName: { contains: q, mode: "insensitive" } },
      { department: { contains: q, mode: "insensitive" } },
    ];
  }
  const rows = await prisma.employee.findMany({
    where,
    orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
    include: { employments: { orderBy: { validFrom: "desc" }, take: 1, select: { employmentType: true } } },
  });
  return rows.map((r) => ({
    id: r.id, personnelNumber: r.personnelNumber, firstName: r.firstName, lastName: r.lastName, department: r.department, jobTitle: r.jobTitle,
    entryDate: r.entryDate, exitDate: r.exitDate, status: r.status, employmentType: r.employments[0]?.employmentType ?? null,
  }));
}

export async function getEmployeeView(actor: CurrentUser, id: string) {
  assertCan(actor, "employees.view");
  const e = await prisma.employee.findUnique({
    where: { id },
    include: { taxData: true, socialInsurance: { include: { healthInsurer: true } }, bankAccount: true, employments: { orderBy: { validFrom: "desc" } } },
  });
  if (!e) return null;
  const canSalary = can(actor, "employees.salary.view");
  const today = todayIso();
  const current = e.employments.find((x) => x.validFrom.toISOString().slice(0, 10) <= today) ?? e.employments[e.employments.length - 1] ?? null;
  const employmentView = (x: (typeof e.employments)[number]) => ({
    id: x.id, validFrom: x.validFrom, employmentType: x.employmentType, weeklyHours: x.weeklyHours ? Number(x.weeklyHours) : null,
    vacationDaysPerYear: x.vacationDaysPerYear ? Number(x.vacationDaysPerYear) : null, note: x.note,
    payType: canSalary ? x.payType : null,
    hourlyWage: canSalary && x.hourlyWage ? Number(x.hourlyWage) : null,
    monthlySalary: canSalary && x.monthlySalary ? Number(x.monthlySalary) : null,
  });
  return {
    id: e.id, version: e.version, status: e.status,
    personal: {
      personnelNumber: e.personnelNumber, salutation: e.salutation, firstName: e.firstName, lastName: e.lastName, birthDate: e.birthDate,
      street: e.street, zip: e.zip, city: e.city, country: e.country, email: e.email, phone: e.phone, department: e.department, costCenter: e.costCenter,
      jobTitle: e.jobTitle, entryDate: e.entryDate, exitDate: e.exitDate, notes: e.notes, archivedAt: e.archivedAt,
    },
    tax: can(actor, "employees.tax.view") && e.taxData
      ? { taxId: decryptString(e.taxData.taxIdEnc), taxClass: e.taxData.taxClass, factor: e.taxData.factor ? Number(e.taxData.factor) : null, childAllowances: Number(e.taxData.childAllowances), denomination: e.taxData.denomination, federalState: e.taxData.federalState, monthlyAllowance: Number(e.taxData.monthlyAllowance), monthlyAddition: Number(e.taxData.monthlyAddition), minijobFlatTax: e.taxData.minijobFlatTax, shortTermFlatTax: e.taxData.shortTermFlatTax }
      : null,
    sv: can(actor, "employees.sv.view") && e.socialInsurance
      ? { svNumber: decryptString(e.socialInsurance.svNumberEnc), healthInsurerId: e.socialInsurance.healthInsurerId, healthInsurerName: e.socialInsurance.healthInsurer?.name ?? null, kvAdditionalRate: Number(e.socialInsurance.kvAdditionalRate), kvKey: e.socialInsurance.kvKey, rvKey: e.socialInsurance.rvKey, avKey: e.socialInsurance.avKey, pvKey: e.socialInsurance.pvKey, personGroup: e.socialInsurance.personGroup, numberOfChildren: e.socialInsurance.numberOfChildren, childrenUnder25: e.socialInsurance.childrenUnder25, midijob: e.socialInsurance.midijob, multipleEmployment: e.socialInsurance.multipleEmployment, privateKvPremium: e.socialInsurance.privateKvPremium ? Number(e.socialInsurance.privateKvPremium) : null, privatePvPremium: e.socialInsurance.privatePvPremium ? Number(e.socialInsurance.privatePvPremium) : null, privateBasisPremium: e.socialInsurance.privateBasisPremium ? Number(e.socialInsurance.privateBasisPremium) : null }
      : null,
    bank: can(actor, "employees.bank.view") && e.bankAccount
      ? { accountHolder: e.bankAccount.accountHolder, iban: decryptString(e.bankAccount.ibanEnc), bic: e.bankAccount.bic, bankName: e.bankAccount.bankName }
      : null,
    bankMasked: e.bankAccount?.ibanEnc && !can(actor, "employees.bank.view") ? "vorhanden" : null,
    employment: current ? employmentView(current) : null,
    employmentHistory: e.employments.map(employmentView),
    canSalary,
  };
}
export type EmployeeView = NonNullable<Awaited<ReturnType<typeof getEmployeeView>>>;

export function maskedIban(iban: string | null) {
  return maskValue(iban);
}
