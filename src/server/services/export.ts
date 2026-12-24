import "server-only";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { ForbiddenError, assertCan, can, type CurrentUser } from "@/lib/auth/guard";
import type { Permission } from "@/lib/auth/permissions";
import { DATASETS, buildTable, cellText, importTemplate, systemTables, tableToCsv, tablesToXlsx, type ExportOptions, type Table } from "@/lib/records/datasets";
import { formatDate, type Store } from "@/lib/records/model";
import { zipFiles } from "@/lib/records/package";
import { renderTablesPdf } from "@/lib/records/report-pdf";
import { audit } from "@/server/audit";
import { UserError } from "@/server/action";
import { areaOfColumn, canViewArea, visibleStore } from "@/server/records/access";
import { readStore } from "@/server/records/store";
import { readDocument } from "./documents";
import { todayIso } from "./periods";
import { renderPayslipFromSnapshots } from "./payroll";

/** Datenexport: Tabellen aus `src/lib/records/datasets.ts` als Excel, CSV oder PDF – nur, was der Benutzer sehen darf. */

const PERMISSION: Record<string, Permission> = {
  employees: "employees.view", payHistory: "employees.salary.view", payslips: "payroll.view", yearly: "payroll.view", wageLines: "payroll.view", wageTypes: "payroll.view", vacation: "vacation.view", absences: "vacation.view",
  insurers: "employees.sv.view", contributions: "payroll.view", company: "company.view", documents: "documents.view", imports: "data.import", history: "employees.view",
};
/** Datensätze, die Berechnungsergebnisse brauchen */
const FULL = new Set(["payslips", "yearly", "wageLines", "wageTypes", "contributions"]);
export const availableDatasets = (actor: CurrentUser) => DATASETS.filter((d) => can(actor, PERMISSION[d.key]!)).map(({ build, ...d }) => { void build; return d; });
export type DatasetInfo = ReturnType<typeof availableDatasets>[number];

const month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Bitte einen Monat wählen.");
export const exportSchema = z.object({
  sets: z.array(z.string().max(40)).min(1, "Bitte mindestens eine Datenart auswählen.").max(20),
  scope: z.enum(["alle", "aktiv", "ausgeschieden", "archiviert", "auswahl"]).default("alle"),
  employeeIds: z.array(z.string().max(100)).max(5000).default([]),
  from: month, to: month,
  drafts: z.boolean().default(false),
  columns: z.record(z.string(), z.array(z.string().max(60)).max(200)).default({}),
  format: z.enum(["XLSX", "CSV", "PDF"]).default("XLSX"),
});
export type ExportRequest = z.input<typeof exportSchema>;
type Parsed = z.output<typeof exportSchema>;

async function load(actor: CurrentUser, sets: string[]): Promise<Store> {
  assertCan(actor, "data.export");
  for (const key of sets) if (!PERMISSION[key] || !can(actor, PERMISSION[key])) throw new ForbiddenError("Für diese Daten fehlt die Berechtigung.");
  const store = await readStore({ payslips: sets.some((k) => FULL.has(k)) ? "full" : "light", ...(sets.includes("history") ? { history: {} } : {}) });
  return visibleStore(actor, store);
}
const options = (r: Parsed): ExportOptions => ({
  employeeIds: r.scope === "auswahl" ? r.employeeIds : null, scope: r.scope === "auswahl" ? "alle" : r.scope, from: r.from <= r.to ? r.from : r.to, to: r.from <= r.to ? r.to : r.from, drafts: r.drafts,
});
/** Tabelle ohne Spalten, die der Benutzer nicht sehen darf */
function table(actor: CurrentUser, store: Store, key: string, o: ExportOptions, picked?: string[]): Table {
  const t = buildTable(store, key, o);
  const keep = t.columns.map((c) => (key !== "employees" || canViewArea(actor, areaOfColumn(c.id))) && (!picked || picked.includes(c.id)));
  return { ...t, columns: t.columns.filter((_, i) => keep[i]), rows: t.rows.map((r) => r.filter((_, i) => keep[i])) };
}

export interface ExportPreview { key: string; title: string; columns: { id: string; header: string; group: string; numeric: boolean }[]; picked: string[]; rows: string[][]; total: number }
/** Vorschau eines Datensatzes: alle Spalten zur Auswahl, die ersten Zeilen als Text */
export async function previewExport(actor: CurrentUser, raw: unknown, key: string): Promise<ExportPreview> {
  const r = exportSchema.parse(raw), store = await load(actor, [key]);
  const all = table(actor, store, key, options(r)), picked = r.columns[key] ?? all.columns.map((c) => c.id), t = table(actor, store, key, options(r), picked);
  return {
    key, title: t.title, columns: all.columns.map((c) => ({ id: c.id, header: c.header, group: c.group, numeric: ["eur", "num", "int"].includes(c.type) })), picked: t.columns.map((c) => c.id),
    rows: t.rows.slice(0, 25).map((row) => t.columns.map((c, i) => cellText(row[i], c.type))), total: t.rows.length,
  };
}

export interface FileResult { data: Uint8Array; filename: string; mime: string }
const XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const cleanName = (s: string) => s.replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim();
const utf8 = (s: string) => new Uint8Array(Buffer.from(s, "utf8"));
const auditExport = (actor: CurrentUser, ip: string | null, summary: string, details?: unknown) => audit({ userId: actor.id, username: actor.username, action: "DATA_EXPORT", entityType: "Export", summary, details, ipAddress: ip });

export async function runExport(actor: CurrentUser, raw: unknown, ip: string | null): Promise<FileResult> {
  const r = exportSchema.parse(raw), store = await load(actor, r.sets), o = options(r);
  const sets = DATASETS.filter((d) => r.sets.includes(d.key)), tables = sets.map((d) => table(actor, store, d.key, o, r.columns[d.key]));
  const none = tables.find((t) => !t.columns.length);
  if (none) throw new UserError(`Bitte für „${none.title}“ mindestens eine Spalte auswählen.`);
  const base = cleanName(`${tables.length === 1 ? tables[0]!.title : "Export"} ${todayIso()}`);
  await auditExport(actor, ip, `Export: ${tables.map((t) => t.title).join(", ")} (${r.format})`, { zeilen: Object.fromEntries(tables.map((t) => [t.title, t.rows.length])), auswahl: r.scope });
  if (r.format === "XLSX") return { data: tablesToXlsx(tables), filename: `${base}.xlsx`, mime: XLSX };
  if (r.format === "PDF") {
    const label = (v: string) => `${v.slice(5)}/${v.slice(0, 4)}`;
    return { data: await renderTablesPdf(tables, { company: store.company?.name ?? "", subtitle: sets.some((d) => d.usesPeriod) ? `Zeitraum ${label(o.from)} bis ${label(o.to)}` : `Stand ${formatDate(todayIso())}` }), filename: `${base}.pdf`, mime: "application/pdf" };
  }
  if (tables.length === 1) return { data: utf8(tableToCsv(tables[0]!)), filename: `${base}.csv`, mime: "text/csv; charset=utf-8" };
  return { data: zipFiles(Object.fromEntries(tables.map((t) => [`${cleanName(t.title)}.csv`, tableToCsv(t)]))), filename: `${base} CSV.zip`, mime: "application/zip" };
}

/** Vollständiger Systemexport: eine Arbeitsmappe mit allen Daten (Spalten wie beim Import) */
export async function systemExport(actor: CurrentUser, ip: string | null): Promise<FileResult> {
  const sets = availableDatasets(actor).map((d) => d.key), store = await load(actor, sets);
  const tables = systemTables(store).filter((t) => sets.includes(t.key)).map((t) => {
    if (t.key !== "employees") return t;
    const keep = t.columns.map((c) => canViewArea(actor, areaOfColumn(c.id)));
    return { ...t, columns: t.columns.filter((_, i) => keep[i]), rows: t.rows.map((r) => r.filter((_, i) => keep[i])) };
  });
  await auditExport(actor, ip, "Vollständiger Systemexport (Excel)");
  return { data: tablesToXlsx(tables), filename: `Systemexport ${todayIso()}.xlsx`, mime: XLSX };
}

/** Abgeschlossene Lohnabrechnungen als PDF in einer ZIP-Datei */
export async function payslipArchive(actor: CurrentUser, o: { year?: number; employeeId?: string }, ip: string | null): Promise<FileResult> {
  assertCan(actor, "data.export", "payroll.view", "payroll.pdf");
  const list = await prisma.payslip.findMany({ where: { status: { in: ["FINALIZED", "CORRECTED"] }, ...(o.year ? { year: o.year } : {}), ...(o.employeeId ? { employeeId: o.employeeId } : {}) }, orderBy: [{ year: "asc" }, { month: "asc" }] });
  if (!list.length) throw new UserError("Es gibt noch keine abgeschlossenen Abrechnungen.");
  const files: Record<string, Uint8Array> = {};
  for (const p of list) {
    const doc = p.pdfDocumentId ? await readDocument(p.pdfDocumentId) : null, who = (p.masterDataSnapshot as { employee?: { lastName?: string; personnelNumber?: string } } | null)?.employee;
    const name = `${p.year}/Lohnabrechnung ${p.year}-${String(p.month).padStart(2, "0")} ${cleanName(`${who?.lastName ?? ""} ${who?.personnelNumber ?? ""}`)}${p.version > 1 ? ` v${p.version}` : ""}`;
    files[`${name}${files[`${name}.pdf`] ? ` ${p.id.slice(-4)}` : ""}.pdf`] = doc ? new Uint8Array(doc.data) : new Uint8Array(await renderPayslipFromSnapshots(p, { finalizedAt: p.finalizedAt }));
  }
  await auditExport(actor, ip, `${list.length} Lohnabrechnungen als PDF exportiert`);
  return { data: zipFiles(files), filename: `Lohnabrechnungen ${o.year ?? todayIso()}.zip`, mime: "application/zip" };
}

/** Leere Importvorlage mit denselben Spalten wie der Export */
export function templateFile(kind: "EMPLOYEES" | "INSURERS", format: "CSV" | "XLSX"): FileResult {
  const t = importTemplate(kind, format), name = kind === "EMPLOYEES" ? "Importvorlage Mitarbeiter" : "Importvorlage Krankenkassen";
  return { data: typeof t === "string" ? utf8(t) : t, filename: `${name}.${format.toLowerCase()}`, mime: format === "XLSX" ? XLSX : "text/csv; charset=utf-8" };
}
