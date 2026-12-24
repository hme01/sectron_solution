import "server-only";
import { Prisma } from "@/generated/prisma/client";
import { WITH_TRASH, prisma, type Tx } from "@/lib/db";
import { encryptBuffer, encryptString, sha256Hex } from "@/lib/crypto";
import { proRataEntitlement } from "@/lib/records/absences";
import { currentRates, log } from "@/lib/records/changes";
import { emptyStore, type ChangeMeta, type Employee, type ImportRun, type Insurer, type Payslip, type Store, type TrashItem } from "@/lib/records/model";
import { BLOCKS, blockPeriods, canonical } from "@/lib/records/periods";
import type { CurrentUser } from "@/lib/auth/guard";
import { ConflictError, UserError } from "@/server/action";
import { todayIso } from "@/server/services/periods";
import { eraseTraces } from "@/server/services/erase";
import { assertEmployeeChange } from "./access";
import {
  COMPANY_PLACEHOLDER, UNKNOWN_START, absenceFromRow, bankRow, companyData, companyFromRow, documentFromRow, documentIdOf, documentSelect, employeeData, employeeFromRow, employeeInclude, employmentData,
  fullPayslip, historyFromRow, historyRow, insurerData, insurerFromRow, isDocumentKind, iso, lightPayslip, originalVersion, released, runData, runFromRow, svRow, taxRow, toDate, type LightPayslipRow,
} from "./mapping";

/**
 * Verbindung zwischen der Datenbank und der gemeinsamen Fachlogik in `src/lib/records`.
 *
 * `readStore` baut den Bestand aus den Tabellen auf. `changeRecords` führt eine Änderung der
 * Fachlogik in einer Transaktion aus und schreibt genau die Unterschiede zurück – samt
 * Änderungsverlauf, Papierkorb, Rechteprüfung und Schutz vor gleichzeitigem Bearbeiten.
 */

type Db = Tx | typeof prisma;

export interface LoadOptions {
  /** „full“ lädt auch Berechnungsergebnisse und Momentaufnahmen (Export, Sicherungspaket) */
  payslips?: "light" | "full";
  /** Zeilen der Importvorgänge entschlüsseln */
  importRows?: boolean;
  /** Änderungsverlauf laden (sonst leer) */
  history?: Prisma.ChangeRecordWhereInput;
  /** Nur diese Personalakten mit Kassen und Abrechnungen (ausschließlich zum Lesen) */
  onlyEmployees?: string[];
}

interface LoadContext {
  versions: Map<string, number>;
  /** Ursprüngliche Vorgänger der Entwürfe im Papierkorb */
  trashData: Map<string, { supersedes?: Record<string, string> }>;
  importRows: boolean;
}

async function load(db: Db, o: LoadOptions): Promise<{ store: Store; ctx: LoadContext }> {
  const today = todayIso();
  const only = o.onlyEmployees;
  const some = only ? { id: { in: only } } : {};
  // nacheinander: innerhalb einer Transaktion steht nur eine Verbindung zur Verfügung
  const employees = await db.employee.findMany({ where: { ...some, ...WITH_TRASH, erasedAt: null }, include: employeeInclude, orderBy: [{ lastName: "asc" }, { firstName: "asc" }] });
  const insurers = await db.healthInsurer.findMany({ where: { ...WITH_TRASH }, include: { rates: true }, orderBy: { name: "asc" } });
  const company = await db.company.findFirst({ orderBy: { createdAt: "asc" } });
  const payslips = o.payslips === "full"
    ? (await db.payslip.findMany({ where: { ...(only ? { employeeId: { in: only } } : {}), ...WITH_TRASH }, orderBy: [{ year: "asc" }, { month: "asc" }, { version: "asc" }] })).map((p) => ({ p: fullPayslip(p), trashId: p.trashId }))
    : (await db.$queryRaw<LightPayslipRow[]>`
        SELECT "id", "employeeId", "year", "month", "version", "status"::text AS "status", "supersedesId", "correctionReason", "finalizedAt", "calculatedAt", "trashId", "pdfDocumentId",
               ("input"->'time'->>'vacationDays')::float8 AS "vacationDays", "masterDataSnapshot"->'employee' AS "person", ("result" IS NOT NULL) AS "calculated"
        FROM "Payslip" ${only ? Prisma.sql`WHERE "employeeId" IN (${Prisma.join(only.length ? only : [""])})` : Prisma.empty} ORDER BY "year", "month", "version"`)
      .map((p) => ({ p: lightPayslip(p), trashId: p.trashId }));
  const absences = await db.vacationEntry.findMany({ where: { ...(only ? { employeeId: { in: only } } : {}), ...WITH_TRASH }, orderBy: { startDate: "asc" } });
  const allDocuments = only ? [] : await db.document.findMany({ where: { kind: { notIn: ["PAYSLIP_PDF", "COMPANY_LOGO"] }, ...WITH_TRASH }, select: documentSelect, orderBy: { createdAt: "desc" } });
  const runs = only ? [] : await db.importRun.findMany({ where: { ...WITH_TRASH }, include: { items: { orderBy: { line: "asc" } } }, orderBy: { createdAt: "desc" } });
  const trash = only ? [] : await db.trashItem.findMany({ orderBy: { deletedAt: "asc" } });
  const history = o.history ? await db.changeRecord.findMany({ where: o.history, orderBy: [{ at: "asc" }, { id: "asc" }] }) : [];

  const store = emptyStore();
  store.company = companyFromRow(company);
  const items = new Map<string, TrashItem>(trash.map((t) => [t.id, { id: t.id, type: t.type as TrashItem["type"], label: t.label, detail: t.detail, deletedAt: t.deletedAt.toISOString(), user: t.deletedByName, bundle: {} }]));
  const data = new Map(trash.map((t) => [t.id, (t.data ?? {}) as { insurerLinks?: TrashItem["bundle"]["insurerLinks"]; supersedes?: Record<string, string> }]));
  for (const [id, d] of data) if (d.insurerLinks) items.get(id)!.bundle.insurerLinks = d.insurerLinks;
  /** Zeile in den Bestand oder in ihr Papierkorb-Paket einsortieren */
  const place = <T>(trashId: string | null, value: T, live: T[], key: "documents" | "payslips" | "absences" | null, single?: "employee" | "insurer" | "run") => {
    const t = trashId ? items.get(trashId) : null;
    if (trashId && !t) return; // nur bei `onlyEmployees`: Papierkorb nicht geladen
    if (!t) live.push(value);
    else if (single) (t.bundle as Record<string, unknown>)[single] = value;
    else ((t.bundle as Record<string, unknown[]>)[key!] ??= []).push(value);
  };

  for (const r of employees) {
    const e = employeeFromRow(r, today);
    fillEntitlements(e, new Map(r.vacationYears.filter((v) => v.entitlementDays !== null).map((v) => [v.year, Number(v.entitlementDays)])), Number(today.slice(0, 4)));
    place(r.trashId, e, store.employees, null, "employee");
  }
  for (const r of insurers) place(r.trashId, insurerFromRow(r), store.insurers, null, "insurer");
  for (const { p, trashId } of payslips) {
    const before = trashId ? data.get(trashId)?.supersedes?.[p.id] : undefined;
    if (before) p.supersedesId = before;
    place(trashId, p, store.payslips, "payslips");
  }
  for (const a of absences) place(a.trashId, absenceFromRow(a), store.absences, "absences");
  const runOf = new Map(runs.filter((r) => r.documentId).map((r) => [r.documentId!, r.id]));
  for (const d of allDocuments) if (isDocumentKind(d.kind)) place(d.trashId, documentFromRow(d, runOf.get(d.id) ?? null), store.documents, "documents");
  const byId = new Map(allDocuments.map((d) => [d.id, d]));
  for (const r of runs) place(r.trashId, runFromRow(r, r.documentId ? byId.get(r.documentId) ?? null : null, !!o.importRows), store.imports, null, "run");
  store.trash = [...items.values()];
  store.history = history.map(historyFromRow);
  return { store, ctx: { versions: new Map(employees.map((e) => [e.id, e.version])), trashData: data, importRows: !!o.importRows } };
}

/** Festgelegte Ansprüche und anteilige Jahre (Ein-/Austritt); sonst gilt der Anspruch laut Beschäftigung. */
function fillEntitlements(e: Employee, stored: Map<number, number>, year: number): void {
  const out: Record<string, number> = {};
  const from = Math.min(year - 10, ...(e.entryDate ? [Number(e.entryDate.slice(0, 4))] : [])), to = year + 1;
  for (let y = from; y <= to; y++) {
    const days = stored.get(y) ?? proRataEntitlement(e, y);
    if (days !== null) out[String(y)] = days;
  }
  if (Object.keys(out).length) e.vacationEntitlement = out;
}

export async function readStore(o: LoadOptions = {}, db: Db = prisma): Promise<Store> {
  return (await load(db, o)).store;
}

// ---------------------------------------------------------------------------
// Ändern
// ---------------------------------------------------------------------------

export interface ChangeOptions<T = unknown> extends Pick<LoadOptions, "payslips" | "importRows"> {
  /** Vom Anwender geladener Stand der Personalakte (optimistische Sperre) */
  expect?: { employeeId: string; version: number };
  source?: ChangeMeta["source"];
  /** Inhalt neuer Dokumente und Importdateien, nach Dokumentkennung */
  files?: Map<string, { data: Buffer; name: string; mime: string }>;
  /** Rechte an den einzelnen Angaben der Personalakte sind bereits geprüft (z. B. Wiederherstellung) */
  trusted?: boolean;
  /** Läuft nach dem Speichern in derselben Transaktion (Protokoll, abhängige Tabellen) */
  after?: (tx: Tx, change: { before: Store; after: Store; result: T }) => Promise<void>;
}

/** Eine Änderung der Personaldaten nach der anderen – sonst könnten sich Abgleich und Speichern überholen. */
const LOCK = 4_711_001;

/** `fn` ändert den geladenen Bestand mit den Funktionen aus `src/lib/records`; bei einem Fehler wird nichts gespeichert. */
export async function changeRecords<T>(actor: CurrentUser, fn: (store: Store, meta: ChangeMeta) => T, o: ChangeOptions<T> = {}): Promise<T> {
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${LOCK})`;
    const { store, ctx } = await load(tx, { payslips: o.payslips, importRows: o.importRows });
    if (o.expect && ctx.versions.get(o.expect.employeeId) !== o.expect.version) {
      if (!ctx.versions.has(o.expect.employeeId)) throw new UserError("Die Personalakte gibt es nicht mehr.");
      throw new ConflictError();
    }
    const before = structuredClone(store);
    const result = fn(store, { user: actor.displayName || actor.username, source: o.source ?? "MANUELL", today: todayIso() });
    await persist(tx, actor, before, store, ctx, o);
    await o.after?.(tx, { before, after: store, result });
    return result;
  }, { timeout: 120_000, maxWait: 30_000 });
}

/** Verlaufseintrag zu einer Änderung, die nicht über den Bestand gespeichert wird (z. B. Abschluss einer Abrechnung) */
export async function addHistory(tx: Tx, actor: CurrentUser, entry: Parameters<typeof log>[2]): Promise<void> {
  const store = emptyStore();
  log(store, { user: actor.displayName || actor.username, source: "MANUELL" }, entry);
  await tx.changeRecord.createMany({ data: store.history.map(historyRow) });
}

interface Place<T> { value: T; trashId: string | null }
/** Wo liegt jeder Datensatz: im Bestand (trashId null) oder in welchem Papierkorb-Paket? */
function places<T extends { id: string }>(live: T[], trash: TrashItem[], pick: (b: TrashItem["bundle"]) => (T | undefined)[]): Map<string, Place<T>> {
  const out = new Map<string, Place<T>>();
  for (const t of trash) for (const x of pick(t.bundle)) if (x) out.set(x.id, { value: x, trashId: t.id });
  for (const x of live) out.set(x.id, { value: x, trashId: null });
  return out;
}
const differs = <T>(a: Place<T> | undefined, b: Place<T>) => !a || a.trashId !== b.trashId || JSON.stringify(a.value) !== JSON.stringify(b.value);

async function persist(tx: Tx, actor: CurrentUser, before: Store, after: Store, ctx: LoadContext, o: Pick<ChangeOptions, "trusted" | "files">): Promise<void> {
  const name = actor.displayName || actor.username;
  const known = new Set(before.trash.map((t) => t.id));
  for (const t of after.trash) if (!known.has(t.id)) await tx.trashItem.create({ data: { id: t.id, type: t.type, label: t.label, detail: t.detail, deletedAt: new Date(t.deletedAt), deletedByName: t.user } });

  // ------------------------------------------------------------- Krankenkassen
  const insurersBefore = places(before.insurers, before.trash, (b) => [b.insurer]), insurersAfter = places(after.insurers, after.trash, (b) => [b.insurer]);
  for (const [id, x] of insurersAfter) if (differs(insurersBefore.get(id), x)) await writeInsurer(tx, x, !insurersBefore.has(id));

  // ------------------------------------------------------------- Personalakten
  const employeesBefore = places(before.employees, before.trash, (b) => [b.employee]), employeesAfter = places(after.employees, after.trash, (b) => [b.employee]);
  const changed = [...employeesAfter].filter(([id, x]) => differs(employeesBefore.get(id), x));
  if (!o.trusted) for (const [id, x] of changed) if (!x.trashId) assertEmployeeChange(actor, employeesBefore.get(id)?.value ?? null, x.value);
  for (const [id, x] of changed) await writeEmployee(tx, actor, x, employeesBefore.get(id) ?? null, after, ctx);

  // ------------------------------------------------------------- Dokumente (vor den Importen, die darauf verweisen)
  const docsBefore = places(before.documents, before.trash, (b) => b.documents ?? []), docsAfter = places(after.documents, after.trash, (b) => b.documents ?? []);
  for (const [id, x] of docsAfter) {
    const old = docsBefore.get(id);
    if (!differs(old, x)) continue;
    const d = x.value;
    const meta = {
      kind: d.kind, filename: d.name, employeeId: d.employeeId && employeesAfter.has(d.employeeId) ? d.employeeId : null, insurerId: d.insurerId && insurersAfter.has(d.insurerId) ? d.insurerId : null,
      suggestion: d.suggestion ? (d.suggestion as unknown as Prisma.InputJsonValue) : Prisma.DbNull, trashId: x.trashId,
    };
    if (old) { await tx.document.update({ where: { id }, data: meta }); continue; }
    const file = o.files?.get(id);
    if (!file) throw new Error(`Inhalt des Dokuments ${id} fehlt`);
    await createDocument(tx, id, file, { ...meta, ocrUsed: !!d.ocr, createdAt: new Date(d.uploadedAt), createdById: actor.id, createdByName: d.user || name });
  }

  // ------------------------------------------------------------- Importvorgänge
  const runsBefore = places<ImportRun>(before.imports, before.trash, (b) => [b.run]), runsAfter = places<ImportRun>(after.imports, after.trash, (b) => [b.run]);
  for (const [id, x] of runsAfter) {
    const old = runsBefore.get(id);
    if (!differs(old, x)) continue;
    const run = x.value;
    const fileId = documentIdOf(run.file), file = fileId ? o.files?.get(fileId) : undefined;
    if (fileId && file && !(await tx.document.findUnique({ where: { id: fileId, ...WITH_TRASH }, select: { id: true } }))) {
      await createDocument(tx, fileId, file, { kind: "IMPORT_FILE", filename: file.name, createdById: actor.id, createdByName: name });
    }
    const data = { ...runData(run, ctx.importRows || !old), trashId: x.trashId, ...(run.appliedAt && run.appliedAt !== old?.value.appliedAt ? { approvedAt: new Date(run.appliedAt), approvedById: actor.id, approvedByName: name } : {}) };
    if (old) await tx.importRun.update({ where: { id }, data });
    else await tx.importRun.create({ data: { id, createdAt: new Date(run.at), createdById: actor.id, createdByName: run.user || name, ...data } });
  }

  // ------------------------------------------------------------- Abwesenheiten, Abrechnungen
  const absBefore = places(before.absences, before.trash, (b) => b.absences ?? []), absAfter = places(after.absences, after.trash, (b) => b.absences ?? []);
  for (const [id, x] of absAfter) {
    if (!differs(absBefore.get(id), x)) continue;
    const a = x.value;
    const data = { employeeId: a.employeeId, year: Number(a.from.slice(0, 4)), startDate: toDate(a.from)!, endDate: toDate(a.to)!, days: a.days, type: a.type, note: a.note || null, trashId: x.trashId };
    if (absBefore.has(id)) await tx.vacationEntry.update({ where: { id }, data });
    else await tx.vacationEntry.create({ data: { id, ...data, createdById: actor.id } });
  }
  const slipsBefore = places(before.payslips, before.trash, (b) => b.payslips ?? []), slipsAfter = places(after.payslips, after.trash, (b) => b.payslips ?? []);
  const supersedes = new Map<string, Record<string, string>>();
  for (const [id, x] of slipsAfter) {
    const old = slipsBefore.get(id);
    if (!old || old.trashId === x.trashId) continue; // neue Abrechnungen entstehen nur in `payroll.ts` bzw. `package.ts`
    await movePayslip(tx, x, supersedes);
  }

  // ------------------------------------------------------------- endgültig entfernte Datensätze
  const gone = <T>(a: Map<string, Place<T>>, b: Map<string, Place<T>>) => [...a.keys()].filter((id) => !b.has(id));
  await tx.vacationEntry.deleteMany({ where: { id: { in: gone(absBefore, absAfter) }, ...WITH_TRASH } });
  const goneSlips = gone(slipsBefore, slipsAfter).map((id) => slipsBefore.get(id)!.value);
  await removePayslips(tx, goneSlips);
  const goneRuns = gone(runsBefore, runsAfter), goneDocs = gone(docsBefore, docsAfter);
  await tx.importRun.deleteMany({ where: { id: { in: goneRuns }, ...WITH_TRASH } });
  await tx.document.deleteMany({ where: { id: { in: goneDocs }, ...WITH_TRASH } });
  await tx.document.deleteMany({ where: { kind: "IMPORT_FILE", importRuns: { none: {} }, ...WITH_TRASH } });
  const gonePeople = gone(employeesBefore, employeesAfter), goneInsurers = gone(insurersBefore, insurersAfter);
  if (gonePeople.length) await eraseTraces(tx, gonePeople, goneSlips.map((p) => p.id));
  await tx.changeRecord.deleteMany({ where: { OR: [{ entity: "import", entityId: { in: goneRuns } }, { entity: "document", entityId: { in: goneDocs } }, { entity: "insurer", entityId: { in: goneInsurers } }] } });
  if (goneInsurers.length) {
    await tx.auditLog.updateMany({ where: { entityType: "HealthInsurer", entityId: { in: goneInsurers } }, data: { summary: "Eintrag zu gelöschter Krankenkasse (Inhalt entfernt)", details: {} } });
    await tx.healthInsurer.deleteMany({ where: { id: { in: goneInsurers }, ...WITH_TRASH } });
  }

  // ------------------------------------------------------------- Papierkorb, Firma, Verlauf
  for (const t of after.trash) {
    const moved = supersedes.get(t.id);
    if (!moved && known.has(t.id)) continue;
    const data = { ...(t.bundle.insurerLinks ? { insurerLinks: t.bundle.insurerLinks } : {}), ...(moved ? { supersedes: moved } : {}) };
    if (Object.keys(data).length) await tx.trashItem.update({ where: { id: t.id }, data: { data: data as unknown as Prisma.InputJsonValue } });
  }
  const left = new Set(after.trash.map((t) => t.id));
  await tx.trashItem.deleteMany({ where: { id: { in: before.trash.filter((t) => !left.has(t.id)).map((t) => t.id) } } });
  if (after.company && JSON.stringify(after.company) !== JSON.stringify(before.company)) await writeCompany(tx, after);
  const oldHistory = new Set(before.history.map((h) => h.id)), erased = new Set(gonePeople);
  const added = after.history.filter((h) => !oldHistory.has(h.id) && !(h.employeeId && erased.has(h.employeeId)));
  if (added.length) {
    const people = new Set((await tx.employee.findMany({ where: { id: { in: [...new Set(added.map((h) => h.employeeId).filter((x): x is string => !!x))] }, ...WITH_TRASH }, select: { id: true } })).map((e) => e.id));
    await tx.changeRecord.createMany({
      data: added.map((h) => historyRow({ ...h, employeeId: h.employeeId && people.has(h.employeeId) ? h.employeeId : null, importId: h.importId && runsAfter.has(h.importId) ? h.importId : null, documentId: h.documentId && docsAfter.has(h.documentId) ? h.documentId : null })),
      skipDuplicates: true,
    });
  }
}

/** Dokument mit verschlüsseltem Inhalt anlegen */
async function createDocument(tx: Tx, id: string, file: { data: Buffer; mime: string }, data: Omit<Prisma.DocumentUncheckedCreateInput, "data" | "sha256" | "sizeBytes" | "mimeType">): Promise<void> {
  await tx.document.create({ data: { ...data, id, mimeType: file.mime, sizeBytes: file.data.length, sha256: sha256Hex(file.data), encrypted: true, data: new Uint8Array(encryptBuffer(file.data)) } });
}

async function writeInsurer(tx: Tx, { value: i, trashId }: Place<Insurer>, isNew: boolean): Promise<void> {
  // Namen gelöschter Kassen freigeben, bevor er neu vergeben wird
  if (!trashId) for (const r of await tx.healthInsurer.findMany({ where: { name: i.name, id: { not: i.id }, trashId: { not: null } }, select: { id: true, name: true } })) await tx.healthInsurer.update({ where: { id: r.id }, data: { name: released(r.name, r.id) } });
  const clash = trashId ? await tx.healthInsurer.findFirst({ where: { name: i.name, id: { not: i.id }, ...WITH_TRASH }, select: { id: true } }) : null;
  const data = { ...insurerData(i), name: clash ? released(i.name, i.id) : i.name, trashId };
  if (isNew) await tx.healthInsurer.create({ data: { id: i.id, ...data } });
  else await tx.healthInsurer.update({ where: { id: i.id }, data });
  const rates = (i.rates ?? []).map((r) => ({ validFrom: toDate(r.validFrom)!, validTo: toDate(r.validTo), additionalRate: r.additionalRate, u1Rate: r.u1Rate, u2Rate: r.u2Rate, generalRate: r.generalRate ?? null, insolvencyRate: r.insolvencyRate ?? null, u1Reimbursement: r.u1Reimbursement ?? null }));
  await tx.healthInsurerRate.deleteMany({ where: { healthInsurerId: i.id, validFrom: { notIn: rates.map((r) => r.validFrom) } } });
  for (const r of rates) await tx.healthInsurerRate.upsert({ where: { healthInsurerId_validFrom: { healthInsurerId: i.id, validFrom: r.validFrom } }, create: { healthInsurerId: i.id, ...r }, update: r });
}

async function writeEmployee(tx: Tx, actor: CurrentUser, x: Place<Employee>, old: Place<Employee> | null, store: Store, ctx: LoadContext): Promise<void> {
  const e = x.value, id = e.id, was = old?.value ?? null;
  // Personalnummern gelöschter Akten freigeben, bevor sie neu vergeben werden
  const holders = await tx.employee.findMany({ where: { personnelNumber: e.personnelNumber, id: { not: id }, ...WITH_TRASH }, select: { id: true, trashId: true, erasedAt: true } });
  if (!x.trashId) for (const h of holders) await tx.employee.update({ where: { id: h.id }, data: { personnelNumber: released(e.personnelNumber, h.id) } });
  const status = e.archived ? "ARCHIVED" as const : e.exitDate && e.exitDate < todayIso() ? "EXITED" as const : "ACTIVE" as const;
  const data = {
    ...employeeData(e), personnelNumber: x.trashId && holders.length ? released(e.personnelNumber, id) : e.personnelNumber, status, trashId: x.trashId, updatedById: actor.id,
    ...(!!was?.archived !== !!e.archived ? { archivedAt: e.archived ? new Date() : null } : {}),
  };
  // Kassenwechsel im Papierkorb: Verweis auf eine endgültig gelöschte Kasse gibt es nicht mehr
  const insurer = store.insurers.find((i) => i.id === e.sv.insurerId) ?? store.trash.find((t) => t.bundle.insurer?.id === e.sv.insurerId)?.bundle.insurer;
  const sv = { ...svRow(e.sv), healthInsurerId: insurer?.id ?? null, ...(insurer ? { kvAdditionalRate: currentRates(insurer).additionalRate } : {}) };
  const same = (get: (e: Employee) => unknown) => !!was && canonical(get(was)) === canonical(get(e));

  if (!was) {
    // Die Kennung kann zu einer endgültig gelöschten Akte gehören, deren Abrechnungen aufbewahrt sind
    const createdAt = e.createdAt ? new Date(e.createdAt) : new Date();
    const stub = await tx.employee.findUnique({ where: { id, ...WITH_TRASH }, select: { id: true } });
    if (stub) await tx.employee.update({ where: { id }, data: { ...data, erasedAt: null, version: { increment: 1 }, createdAt } });
    else await tx.employee.create({ data: { id, ...data, createdAt, createdById: actor.id } });
  } else {
    const res = await tx.employee.updateMany({ where: { id, version: ctx.versions.get(id), ...WITH_TRASH }, data: { ...data, version: { increment: 1 } } });
    if (res.count !== 1) throw new ConflictError();
  }
  if (!same((v) => v.tax)) { const t = taxRow(e.tax); await tx.employeeTaxData.upsert({ where: { employeeId: id }, create: { employeeId: id, ...t }, update: t }); }
  if (!same((v) => v.sv)) await tx.employeeSocialInsurance.upsert({ where: { employeeId: id }, create: { employeeId: id, ...sv }, update: sv });
  if (!same((v) => v.bank)) { const b = bankRow(e.bank); await tx.employeeBankAccount.upsert({ where: { employeeId: id }, create: { employeeId: id, ...b }, update: b }); }

  // Vergütungsstände: eine Zeile je Gültigkeitsbeginn
  if (!same((v) => blockPeriods(v, "employment"))) {
    const rows = await tx.employment.findMany({ where: { employeeId: id }, orderBy: { validFrom: "asc" } });
    const wanted = blockPeriods(e, "employment").map((p) => ({ validFrom: p.validFrom || e.entryDate || UNKNOWN_START, value: employmentData(p.value as Employee["employment"]) }));
    // Beginn des ersten Stands verschoben (z. B. Eintrittsdatum nachgetragen): Zeile mit ihrer Notiz weiterführen
    const first = rows[0], start = wanted[0]!;
    if (first && iso(first.validFrom) !== start.validFrom && !rows.some((r) => iso(r.validFrom) === start.validFrom) && !wanted.some((w) => w.validFrom === iso(first.validFrom))) {
      await tx.employment.update({ where: { id: first.id }, data: { validFrom: toDate(start.validFrom)! } });
      first.validFrom = toDate(start.validFrom)!;
    }
    await tx.employment.deleteMany({ where: { employeeId: id, validFrom: { notIn: wanted.map((w) => toDate(w.validFrom)!) } } });
    for (const w of wanted) {
      const validFrom = toDate(w.validFrom)!;
      await tx.employment.upsert({ where: { employeeId_validFrom: { employeeId: id, validFrom } }, create: { employeeId: id, validFrom, ...w.value, createdById: actor.id }, update: w.value });
    }
  }
  if (!same((v) => [v.periods?.tax ?? null, v.periods?.sv ?? null])) {
    await tx.employeeDataPeriod.deleteMany({ where: { employeeId: id } });
    await tx.employeeDataPeriod.createMany({
      data: BLOCKS.filter((b) => b !== "employment").flatMap((block) => ((e.periods?.[block] ?? []) as { validFrom: string; value: unknown }[]).map((p) => ({ employeeId: id, block, validFrom: toDate(p.validFrom || e.entryDate || UNKNOWN_START)!, dataEnc: encryptString(JSON.stringify(p.value))! }))),
    });
  }
  // Resturlaub aus dem Vorjahr je Kalenderjahr
  const carry = (v: Employee | null) => Object.fromEntries(Object.entries(v?.vacationCarryOver ?? {}).filter(([, d]) => d));
  const old2 = carry(was), now = carry(e);
  for (const y of new Set([...Object.keys(old2), ...Object.keys(now)])) {
    if ((old2[y] ?? 0) === (now[y] ?? 0)) continue;
    const carryOverDays = now[y] ?? 0;
    await tx.vacationEntitlement.upsert({ where: { employeeId_year: { employeeId: id, year: Number(y) } }, create: { employeeId: id, year: Number(y), carryOverDays }, update: { carryOverDays } });
  }
  // Aus einer Sicherung: ausdrücklich festgelegte Ansprüche (anteilige Jahre werden berechnet)
  if (!was) for (const [y, entitlementDays] of Object.entries(e.vacationEntitlement ?? {})) {
    const year = Number(y);
    if (proRataEntitlement(e, year) !== entitlementDays) await tx.vacationEntitlement.upsert({ where: { employeeId_year: { employeeId: id, year } }, create: { employeeId: id, year, entitlementDays }, update: { entitlementDays } });
  }
}

/** Entwurf in den Papierkorb legen bzw. zurückholen */
async function movePayslip(tx: Tx, { value: p, trashId }: Place<Payslip>, supersedes: Map<string, Record<string, string>>): Promise<void> {
  if (!trashId) {
    await tx.payslip.update({ where: { id: p.id }, data: { trashId: null, version: p.version, supersedesId: p.supersedesId ?? null, lockVersion: { increment: 1 } } });
    return;
  }
  const taken = new Set((await tx.payslip.findMany({ where: { employeeId: p.employeeId, year: p.year, month: p.month, ...WITH_TRASH }, select: { version: true } })).map((r) => r.version));
  let version = -p.version;
  while (taken.has(version)) version -= 100;
  if (originalVersion(version) !== p.version) throw new Error("Version der Abrechnung ist nicht darstellbar");
  if (p.supersedesId) supersedes.set(trashId, { ...supersedes.get(trashId), [p.id]: p.supersedesId });
  await tx.payslip.update({ where: { id: p.id }, data: { trashId, version, supersedesId: null, lockVersion: { increment: 1 } } });
}

/** Abrechnungen samt PDF entfernen (Entwürfe oder nach Ablauf der Aufbewahrungsfrist) */
export async function removePayslips(tx: Tx, list: Pick<Payslip, "id" | "employeeId" | "year">[]): Promise<void> {
  if (!list.length) return;
  const ids = list.map((p) => p.id);
  const rows = await tx.payslip.findMany({ where: { id: { in: ids }, ...WITH_TRASH }, select: { pdfDocumentId: true } });
  await tx.payslip.updateMany({ where: { OR: [{ id: { in: ids } }, { supersedesId: { in: ids } }], ...WITH_TRASH }, data: { supersedesId: null } });
  await tx.payslip.deleteMany({ where: { id: { in: ids }, ...WITH_TRASH } });
  await tx.document.deleteMany({ where: { id: { in: rows.map((r) => r.pdfDocumentId).filter((x): x is string => !!x) }, ...WITH_TRASH } });
}

async function writeCompany(tx: Tx, store: Store): Promise<void> {
  const row = await tx.company.findFirst({ orderBy: { createdAt: "asc" } });
  const data = companyData(store.company!);
  if (row && row.name !== COMPANY_PLACEHOLDER) await tx.company.update({ where: { id: row.id }, data: { ...data, version: { increment: 1 } } });
  else if (row) await tx.company.update({ where: { id: row.id }, data: { ...data, version: { increment: 1 } } });
  else await tx.company.create({ data });
}
