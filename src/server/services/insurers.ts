import "server-only";
import { z } from "zod";
import { assertCan, can, type CurrentUser } from "@/lib/auth/guard";
import { audit } from "@/server/audit";
import { UserError } from "@/server/action";
import { checkbox, optionalDecimal, optionalText, requiredText } from "@/lib/validation/schemas";
import { effectiveRates } from "@/lib/import/insurer-csv";
import { currentRates, log, saveInsurer as saveRecord } from "@/lib/records/changes";
import { employeeName, formatDate, toInsurerRecord, type Insurer, type SvData } from "@/lib/records/model";
import { changeRecords, readStore } from "@/server/records/store";
import { todayIso } from "./periods";

/** Krankenkassen: anlegen, ändern, Beitragszeiträume, Versicherte umstellen. */

const emptyToUndefined = (v: unknown) => (typeof v === "string" && v.trim() === "" ? undefined : v);

export const insurerSchema = z.object({
  name: requiredText("Name", 120),
  betriebsnummer: optionalText(8),
  ikNumber: z.preprocess(emptyToUndefined, z.string().trim().regex(/^\d{9}$/, "IK: 9 Ziffern.").optional()),
  additionalRate: optionalDecimal("Zusatzbeitrag", { min: 0, max: 10 }),
  u1Rate: optionalDecimal("U1", { min: 0, max: 10 }),
  u2Rate: optionalDecimal("U2", { min: 0, max: 5 }),
  generalRate: optionalDecimal("Allgemeiner Beitragssatz", { min: 0, max: 30 }),
  insolvencyRate: optionalDecimal("Insolvenzgeldumlage", { min: 0, max: 5 }),
  u1Reimbursement: optionalDecimal("U1-Erstattungssatz", { min: 0, max: 100 }),
  note: optionalText(500),
  active: checkbox,
  /** Beginn eines neuen Beitragszeitraums (leer = heute geltende Sätze berichtigen) */
  validFrom: z.preprocess(emptyToUndefined, z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Ungültiges Datum.").optional()),
});

const auditInsurer = (actor: CurrentUser, ip: string | null, action: string, id: string, summary: string, details?: unknown) => ({ userId: actor.id, username: actor.username, action, entityType: "HealthInsurer", entityId: id, summary, details, ipAddress: ip });

export async function saveInsurer(actor: CurrentUser, id: string | null, raw: unknown, ip: string | null): Promise<string> {
  assertCan(actor, "settings.manage");
  const d = insurerSchema.parse(raw);
  const known = d.additionalRate !== undefined && d.u1Rate !== undefined && d.u2Rate !== undefined;
  const rates = { additionalRate: d.additionalRate ?? 0, u1Rate: d.u1Rate ?? 0, u2Rate: d.u2Rate ?? 0, generalRate: d.generalRate ?? null, insolvencyRate: d.insolvencyRate ?? null, u1Reimbursement: d.u1Reimbursement ?? null };
  return (await changeRecords(actor, (store, meta) => {
    const before = id ? store.insurers.find((i) => i.id === id) : undefined;
    if (id && !before) throw new UserError("Die Krankenkasse gibt es nicht mehr.");
    const next: Insurer = { ...(before ?? { id: "" }), name: d.name, betriebsnummer: d.betriebsnummer, ik: d.ikNumber ?? null, note: d.note ?? null, ...rates, incomplete: !known, inactive: !d.active };
    const today = todayIso();
    // Das Formular zeigt die heute geltenden Sätze: Ein laufender Zeitraum wird mitgeändert, mit Datum entsteht ein neuer
    const period = before ? effectiveRates(toInsurerRecord(before), today).period : null;
    if (d.validFrom && known) {
      const list = before?.rates?.length ? before.rates : before && !before.incomplete ? [{ validFrom: "2000-01-01", validTo: null, additionalRate: before.additionalRate, u1Rate: before.u1Rate, u2Rate: before.u2Rate, generalRate: before.generalRate ?? null, insolvencyRate: before.insolvencyRate ?? null, u1Reimbursement: before.u1Reimbursement ?? null }] : [];
      next.rates = [...list.filter((p) => p.validFrom !== d.validFrom), { validFrom: d.validFrom, validTo: null, ...rates }].sort((a, b) => a.validFrom.localeCompare(b.validFrom));
    } else if (period) next.rates = before!.rates!.map((p) => (p.validFrom === period.validFrom ? { ...p, ...rates } : p));
    return saveRecord(store, next, meta);
  }, { after: (tx, { result }) => audit(auditInsurer(actor, ip, id ? "INSURER_UPDATED" : "INSURER_CREATED", result.id, `Krankenkasse ${result.name} gespeichert`, d), tx) })).id;
}

export async function deleteRatePeriod(actor: CurrentUser, insurerId: string, validFrom: string, ip: string | null): Promise<void> {
  assertCan(actor, "settings.manage");
  await changeRecords(actor, (store, meta) => {
    const i = store.insurers.find((x) => x.id === insurerId);
    if (!i?.rates?.some((p) => p.validFrom === validFrom)) throw new UserError("Zeitraum nicht gefunden.");
    return saveRecord(store, { ...i, rates: i.rates.filter((p) => p.validFrom !== validFrom) }, meta);
  }, { after: (tx, { result }) => audit(auditInsurer(actor, ip, "INSURER_RATE_DELETED", insurerId, `Beitragssatz-Zeitraum ab ${formatDate(validFrom)} der ${result.name} gelöscht`), tx) });
}

/** Alle Versicherten einer Kasse auf eine andere umstellen (z. B. nach einer Fusion oder vor dem Löschen) */
export async function moveInsured(actor: CurrentUser, fromId: string, toId: string, ip: string | null): Promise<number> {
  assertCan(actor, "settings.manage", "employees.sv.edit");
  return changeRecords(actor, (store, meta) => {
    const from = store.insurers.find((i) => i.id === fromId), to = store.insurers.find((i) => i.id === toId);
    if (!from || !to || from.id === to.id) throw new UserError("Bitte eine andere Krankenkasse wählen.");
    let moved = 0;
    for (const e of store.employees) {
      const list: SvData[] = [e.sv, ...(e.periods?.sv ?? []).map((p) => p.value)].filter((v) => v.insurerId === fromId);
      if (!list.length) continue;
      for (const v of list) v.insurerId = toId;
      moved++;
      log(store, meta, { entity: "employee", entityId: e.id, employeeId: e.id, label: employeeName(e), field: "insurer", header: "Krankenkasse", from: from.name, to: to.name });
    }
    return moved;
  }, { after: (tx, { result }) => audit(auditInsurer(actor, ip, "INSURER_MOVED", fromId, `${result} Mitarbeiter auf eine andere Krankenkasse umgestellt`), tx) });
}

export interface InsurerRow { id: string; name: string; betriebsnummer: string; additionalRate: number; u1Rate: number; u2Rate: number; incomplete: boolean; inactive: boolean; expired: boolean; members: number }
const byName = <T extends { name: string }>(a: T, b: T) => a.name.localeCompare(b.name, "de");

export async function listInsurers(actor: CurrentUser): Promise<InsurerRow[]> {
  assertCan(actor, "settings.manage");
  const store = await readStore(), today = todayIso();
  return store.insurers.map((i) => {
    const r = currentRates(i, today);
    return {
      id: i.id, name: i.name, betriebsnummer: i.betriebsnummer ?? "", additionalRate: r.additionalRate, u1Rate: r.u1Rate, u2Rate: r.u2Rate, incomplete: !!i.incomplete, inactive: !!i.inactive, expired: r.expired,
      members: store.employees.filter((e) => !e.archived && e.sv.insurerId === i.id).length,
    };
  }).sort(byName);
}

/** Eine Krankenkasse mit heutigen Sätzen, Versicherten und Dokumenten */
export async function getInsurer(actor: CurrentUser, id: string) {
  assertCan(actor, "settings.manage");
  const store = await readStore(), insurer = store.insurers.find((i) => i.id === id);
  if (!insurer) return null;
  const { period, expired, ...rates } = currentRates(insurer, todayIso());
  return {
    insurer, now: { ...rates, validFrom: period?.validFrom ?? null }, expired,
    members: store.employees.filter((e) => !e.archived && e.sv.insurerId === id).map((e) => ({ id: e.id, name: employeeName(e) })).sort(byName),
    others: store.insurers.filter((i) => i.id !== id && !i.inactive).map((i) => ({ id: i.id, name: i.name })).sort(byName),
    documents: can(actor, "documents.view") ? store.documents.filter((d) => d.insurerId === id).map((d) => ({ id: d.id, name: d.name, kind: d.kind })) : [],
  };
}
