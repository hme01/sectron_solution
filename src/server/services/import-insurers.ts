import "server-only";
import { prisma, type Tx } from "@/lib/db";
import { sha256Hex } from "@/lib/crypto";
import { assertCan, type CurrentUser } from "@/lib/auth/guard";
import type { Permission } from "@/lib/auth/permissions";
import { audit } from "@/server/audit";
import { ConflictError, UserError } from "@/server/action";
import { INSURER_CSV_COLUMNS, effectiveRates, planInsurerImport, type InsurerImportPlan, type InsurerRatePeriod, type InsurerRecord } from "@/lib/import/insurer-csv";
import { draftAsCsv, type ImportDraft } from "@/lib/import/draft";
import { parseDateInput } from "@/lib/utils";
import { todayIso } from "./periods";
import { activeParameterSet } from "./parameters";
import { loadInsurerRecords } from "./insurers";
import type { AppliedItem } from "./import-employees";

export const INSURER_IMPORT_PERMISSIONS: Permission[] = ["data.import", "settings.manage"];

/** KV-Schlüssel, bei denen der Zusatzbeitrag der Kasse in die Abrechnung eingeht */
const KV_WITH_ADDITIONAL = ["1", "3", "9"];

export interface AffectedInsured { target: string; insurer: string; rate: number; employees: { id: string; label: string; current: number }[] }

async function loadContext() {
  const today = todayIso();
  const [insurers, params] = await Promise.all([loadInsurerRecords(), activeParameterSet(Number(today.slice(0, 4)))]);
  return { today, insurers, legal: params ? { generalRate: params.data.sv.kvGeneralRate, insolvencyRate: params.data.sv.insolvencyRate } : undefined };
}
type Context = Awaited<ReturnType<typeof loadContext>>;

function runPlan(draft: ImportDraft, ctx: Context): InsurerImportPlan {
  return planInsurerImport(draftAsCsv(draft.rows, INSURER_CSV_COLUMNS), { insurers: ctx.insurers, legal: ctx.legal, today: ctx.today });
}

/** Stand jeder Kasse nach Übernahme der gewählten Zeilen (für die Versicherten-Anpassung). */
function resultingInsurers(draft: ImportDraft, plan: InsurerImportPlan, ctx: Context): InsurerRecord[] {
  const include = new Set(draft.rows.filter((r) => r.include).map((r) => r.line));
  const map = new Map(ctx.insurers.map((i) => [i.id, structuredClone(i)]));
  for (const row of plan.rows) {
    if (!row.data || !include.has(row.line) || !row.target) continue;
    const insurer = map.get(row.target) ?? ({ id: row.target, name: row.label, betriebsnummer: null, ik: null, note: null, additionalRate: 0, u1Rate: 0, u2Rate: 0, generalRate: null, insolvencyRate: null, u1Reimbursement: null, rates: [] } satisfies InsurerRecord);
    Object.assign(insurer, row.data.base);
    const period = row.data.period;
    if (period) insurer.rates = [...insurer.rates.filter((r) => r.validFrom !== period.validFrom), period];
    map.set(row.target, insurer);
  }
  return [...map.values()];
}

/** Versicherte, deren hinterlegter Zusatzbeitrag vom künftig gültigen Satz abweicht. */
async function affectedInsured(draft: ImportDraft, plan: InsurerImportPlan, ctx: Context): Promise<AffectedInsured[]> {
  const out: AffectedInsured[] = [];
  const touched = new Set(plan.rows.filter((r) => r.data && r.existingId).map((r) => r.existingId!));
  for (const insurer of resultingInsurers(draft, plan, ctx)) {
    if (!touched.has(insurer.id)) continue;
    const before = ctx.insurers.find((i) => i.id === insurer.id)!;
    const rate = effectiveRates(insurer, ctx.today).additionalRate;
    if (rate === effectiveRates(before, ctx.today).additionalRate) continue;
    const rows = await prisma.employeeSocialInsurance.findMany({
      where: { healthInsurerId: insurer.id, kvKey: { in: KV_WITH_ADDITIONAL }, employee: { status: "ACTIVE" } },
      include: { employee: { select: { id: true, firstName: true, lastName: true, personnelNumber: true } } },
    });
    const employees = rows
      .filter((r) => Number(r.kvAdditionalRate) !== rate)
      .map((r) => ({ id: r.employee.id, label: `${r.employee.lastName}, ${r.employee.firstName} (${r.employee.personnelNumber})`, current: Number(r.kvAdditionalRate) }));
    if (employees.length) out.push({ target: insurer.id, insurer: insurer.name, rate, employees });
  }
  return out;
}

const fingerprint = (draft: ImportDraft, plan: InsurerImportPlan, affected: AffectedInsured[]) =>
  sha256Hex(Buffer.from(JSON.stringify({ rows: plan.rows.map((r) => [r.line, r.action, r.target, r.data, r.changedFields, draft.rows.find((d) => d.line === r.line)?.include]), affected, update: draft.updateInsuredRates })));

export async function previewInsurerImport(actor: CurrentUser, draft: ImportDraft) {
  assertCan(actor, ...INSURER_IMPORT_PERMISSIONS);
  const ctx = await loadContext();
  const plan = runPlan(draft, ctx);
  const affected = await affectedInsured(draft, plan, ctx);
  return { plan, affected, fingerprint: fingerprint(draft, plan, affected) };
}

const periodData = (p: InsurerRatePeriod) => ({
  validFrom: parseDateInput(p.validFrom)!, validTo: p.validTo ? parseDateInput(p.validTo)! : null,
  additionalRate: p.additionalRate, u1Rate: p.u1Rate, u2Rate: p.u2Rate, generalRate: p.generalRate, insolvencyRate: p.insolvencyRate, u1Reimbursement: p.u1Reimbursement,
});

export async function applyInsurerDraft(actor: CurrentUser, draft: ImportDraft, expected: string, ip: string | null, finish: (tx: Tx, items: AppliedItem[]) => Promise<void>) {
  assertCan(actor, ...INSURER_IMPORT_PERMISSIONS);
  const ctx = await loadContext();
  const plan = runPlan(draft, ctx);
  if (plan.fileErrors.length) throw new UserError(plan.fileErrors[0]!);
  const affected = await affectedInsured(draft, plan, ctx);
  if (fingerprint(draft, plan, affected) !== expected) throw new ConflictError("Die Daten haben sich seit der Vorschau geändert. Bitte die Vorschau erneut prüfen und dann freigeben.");
  const include = new Set(draft.rows.filter((r) => r.include).map((r) => r.line));
  const chosen = plan.rows.filter((r) => r.data && include.has(r.line));
  if (!chosen.length) throw new UserError("Es ist keine Zeile zum Übernehmen ausgewählt.");

  await prisma.$transaction(async (tx) => {
    const items: AppliedItem[] = [];
    const created = new Map<string, string>(); // „neu:<Zeile>“ → Kennung
    for (const row of plan.rows) {
      const messages = [...row.errors, ...row.warnings];
      if (!chosen.includes(row)) {
        items.push({ entityType: "HealthInsurer", entityId: row.existingId, line: row.line, label: row.label, action: row.action === "error" ? "ERROR" : "SKIPPED", messages: row.action === "unchanged" ? ["Keine Änderung."] : row.action === "error" ? messages : ["Nicht ausgewählt."] });
        continue;
      }
      const { base, period } = row.data!;
      const { ik, ...fields } = base;
      const data = { ...fields, ...(ik !== undefined ? { ikNumber: ik } : {}) };
      let id = row.existingId ?? created.get(row.target!);
      const changes = row.changedFields.map((c) => ({ feld: c.header, alt: c.from, neu: c.to }));
      if (!id) {
        if (row.action !== "new") throw new UserError(`Zeile ${row.line}: Bitte auch die Zeile auswählen, die die Kasse anlegt.`);
        const insurer = await tx.healthInsurer.create({ data: { ...data, name: base.name!, additionalRate: base.additionalRate!, rates: period ? { create: { ...periodData(period), createdById: actor.id } } : undefined } });
        id = insurer.id;
        created.set(row.target!, id);
        items.push({ entityType: "HealthInsurer", entityId: id, line: row.line, label: row.label, action: "CREATED", messages: row.warnings });
        await audit({ userId: actor.id, username: actor.username, action: "INSURER_CREATED", entityType: "HealthInsurer", entityId: id, summary: `Krankenkasse ${insurer.name} per Datenimport angelegt`, details: { ...data, gueltigAb: period?.validFrom ?? null }, ipAddress: ip }, tx);
      } else {
        if (Object.keys(data).length) await tx.healthInsurer.update({ where: { id }, data });
        if (period) {
          const p = periodData(period);
          await tx.healthInsurerRate.upsert({ where: { healthInsurerId_validFrom: { healthInsurerId: id, validFrom: p.validFrom } }, create: { healthInsurerId: id, ...p, createdById: actor.id }, update: p });
        }
        items.push({ entityType: "HealthInsurer", entityId: id, line: row.line, label: row.label, action: "UPDATED", changes, messages: row.warnings });
        await audit({ userId: actor.id, username: actor.username, action: "INSURER_UPDATED", entityType: "HealthInsurer", entityId: id, summary: `Krankenkasse ${row.label} per Datenimport geändert`, details: { aenderungen: changes }, ipAddress: ip }, tx);
      }
    }

    if (draft.updateInsuredRates) {
      for (const group of affected) {
        for (const employee of group.employees) {
          await tx.employeeSocialInsurance.update({ where: { employeeId: employee.id }, data: { kvAdditionalRate: group.rate } });
          await tx.employee.update({ where: { id: employee.id }, data: { version: { increment: 1 }, updatedById: actor.id } });
          await audit({ userId: actor.id, username: actor.username, action: "EMPLOYEE_SV", entityType: "Employee", entityId: employee.id, summary: `KV-Zusatzbeitrag ${employee.current} → ${group.rate} % (Datenimport ${group.insurer})`, ipAddress: ip }, tx);
          items.push({ entityType: "Employee", entityId: employee.id, line: 0, label: employee.label, action: "UPDATED", changes: [{ feld: "KV-Zusatzbeitrag", alt: employee.current, neu: group.rate }] });
        }
      }
    }
    await finish(tx, items);
  }, { timeout: 60_000, maxWait: 10_000 });
}
