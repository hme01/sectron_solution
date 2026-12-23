/**
 * Datenexport: Datensätze (Tabellen) aus dem zentralen Bestand und ihre Ausgabe als Excel, CSV
 * oder PDF. Mitarbeiter- und Krankenkassen-Tabellen verwenden dieselben Spaltennamen wie der
 * Import; mit der Spalte „Mitarbeiter-ID“ lassen sie sich ohne Dubletten wieder einlesen.
 */
import { EMPLOYEE_CSV_COLUMNS, employeeCsvTemplate, parseGermanDate, parseGermanNumber } from "@/lib/import/employee-csv";
import { INSURER_CSV_COLUMNS, insurerCsvTemplate } from "@/lib/import/insurer-csv";
import { parseCsvText, toCsv } from "@/lib/import/csv";
import { DEFAULT_WAGE_TYPES } from "@/lib/payroll/wage-types";
import { summarizeContributions } from "@/lib/payroll/summaries";
import {
  ABSENCE_TYPES, DOCUMENT_KINDS, RUN_STATUS, employeeName, employeeState, formatDate, localToday, monthEnd, payslipNumber, payslipPerson,
  type Employee, type Payslip, type Store,
} from "./model";
import { fieldText } from "./changes";
import { absenceDaysInMonth, vacationAccount } from "./absences";
import { blockPeriods } from "./periods";
import { runLabel } from "./overview";
import { writeXlsx, type CellType, type CellValue, type SheetInput } from "./xlsx";

export interface Column { id: string; header: string; group: string; type: CellType }
export interface Table { key: string; title: string; columns: Column[]; rows: CellValue[][] }

export interface ExportOptions {
  /** Auswahl bestimmter Mitarbeiter (sonst nach `scope`) */
  employeeIds?: string[] | null;
  scope?: "alle" | "aktiv" | "ausgeschieden" | "archiviert";
  /** Zeitraum JJJJ-MM (einschließlich) */
  from: string;
  to: string;
  /** Auch nicht abgeschlossene Abrechnungen */
  drafts?: boolean;
  /** Nur diese Spalten (Kennungen) */
  columns?: string[] | null;
}

interface Dataset { key: string; title: string; group: string; hint: string; usesPeriod: boolean; usesEmployees: boolean; build: (store: Store, o: ExportOptions) => { columns: Column[]; rows: CellValue[][] } }

export const EMPLOYEE_ID_HEADER = "Mitarbeiter-ID";
export const STATUS_HEADER = "Status";
export const PAY_FROM_HEADER = "Vergütung gültig ab";

const col = (id: string, header: string, type: CellType = "text", group = ""): Column => ({ id, header, type, group });
const ym = (y: number, m: number) => `${y}-${String(m).padStart(2, "0")}`;
const MONTHS = ["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Dezember"];

export function selectEmployees(store: Store, o: ExportOptions): Employee[] {
  const today = localToday();
  return store.employees
    .filter((e) => (o.employeeIds ? o.employeeIds.includes(e.id) : !o.scope || o.scope === "alle" || employeeState(e, today) === o.scope))
    .sort((a, b) => a.lastName.localeCompare(b.lastName, "de") || a.firstName.localeCompare(b.firstName, "de"));
}

function selectPayslips(store: Store, o: ExportOptions): Payslip[] {
  const all = !o.employeeIds && (!o.scope || o.scope === "alle");
  const ids = all ? null : new Set(selectEmployees(store, o).map((e) => e.id));
  // Bei Auswahl „ausgeschieden“ gehören auch Abrechnungen gelöschter Personalakten dazu
  const orphan = (p: Payslip) => o.scope === "ausgeschieden" && !o.employeeIds && !store.employees.some((e) => e.id === p.employeeId);
  return store.payslips
    .filter((p) => p.result && (p.status === "ABGESCHLOSSEN" || (o.drafts && p.status === "ENTWURF")) && ym(p.year, p.month) >= o.from && ym(p.year, p.month) <= o.to && (!ids || ids.has(p.employeeId) || orphan(p)))
    .sort((a, b) => a.year - b.year || a.month - b.month || payslipPerson(store, a).name.localeCompare(payslipPerson(store, b).name, "de") || a.version - b.version);
}
const years = (o: ExportOptions) => {
  const a = Number(o.from.slice(0, 4)), b = Number(o.to.slice(0, 4));
  return Array.from({ length: Math.max(0, Math.min(b - a, 50)) + 1 }, (_, i) => a + i);
};

const TYPE_OF: Record<string, CellType> = {
  birthDate: "date", entryDate: "date", exitDate: "date", monthlySalary: "eur", hourlyWage: "eur", weeklyHours: "num", vacationDays: "num", carryOver: "num", taxClass: "int", factor: "num",
  childAllowances: "num", monthlyAllowance: "eur", monthlyAddition: "eur", children: "int", childrenUnder25: "int", privateKv: "eur", privatePv: "eur", privateBasis: "eur",
  insurerRate: "num", insurerU1: "num", insurerU2: "num", additionalRate: "num", u1Rate: "num", u2Rate: "num", u1Reimbursement: "num", insolvencyRate: "num", generalRate: "num", validFrom: "date", validTo: "date",
};
function typed(raw: string, type: CellType): CellValue {
  if (raw === "") return null;
  if (type === "date") {
    const d = parseGermanDate(raw);
    return d.ok ? d.value : raw;
  }
  if (type === "text") return raw;
  const n = parseGermanNumber(raw);
  return n === undefined || Number.isNaN(n) ? raw : n;
}

// ---------------------------------------------------------------------------
// Datensätze
// ---------------------------------------------------------------------------

const PAYSLIP_COLUMNS: (Column & { get: (p: Payslip, store: Store) => CellValue })[] = [
  { ...col("number", "Abrechnungsnummer"), get: (p, s) => payslipNumber(s, p) },
  { ...col("year", "Jahr", "int"), get: (p) => p.year },
  { ...col("month", "Monat"), get: (p) => MONTHS[p.month - 1] },
  { ...col("employeeId", EMPLOYEE_ID_HEADER), get: (p) => p.employeeId },
  { ...col("personnelNumber", "Personalnummer"), get: (p, s) => payslipPerson(s, p).personnelNumber },
  { ...col("name", "Mitarbeiter"), get: (p, s) => payslipPerson(s, p).name },
  { ...col("status", "Status"), get: (p) => (p.status === "ENTWURF" ? "Entwurf" : "abgeschlossen") },
  { ...col("version", "Version", "int"), get: (p) => p.version },
  { ...col("gross", "Gesamtbrutto", "eur"), get: (p) => p.result!.totals.grossTotal },
  { ...col("taxGross", "Steuerbrutto", "eur"), get: (p) => p.result!.totals.taxGross },
  { ...col("incomeTax", "Lohnsteuer", "eur"), get: (p) => p.result!.tax.incomeTax + p.result!.tax.incomeTaxOther },
  { ...col("solidarity", "Solidaritätszuschlag", "eur"), get: (p) => p.result!.tax.solidarity + p.result!.tax.solidarityOther },
  { ...col("churchTax", "Kirchensteuer", "eur"), get: (p) => p.result!.tax.churchTax + p.result!.tax.churchTaxOther },
  { ...col("svGross", "SV-Brutto (RV)", "eur"), get: (p) => p.result!.sv.rv.gross },
  { ...col("kv", "KV Arbeitnehmer", "eur"), get: (p) => p.result!.sv.kv.employee },
  { ...col("rv", "RV Arbeitnehmer", "eur"), get: (p) => p.result!.sv.rv.employee },
  { ...col("av", "AV Arbeitnehmer", "eur"), get: (p) => p.result!.sv.av.employee },
  { ...col("pv", "PV Arbeitnehmer", "eur"), get: (p) => p.result!.sv.pv.employee },
  { ...col("svEmployee", "SV Arbeitnehmer gesamt", "eur"), get: (p) => p.result!.sv.employeeTotal },
  { ...col("net", "Nettoentgelt", "eur"), get: (p) => p.result!.net.netEarnings },
  { ...col("payout", "Auszahlung", "eur"), get: (p) => p.result!.net.payout },
  { ...col("svEmployer", "SV Arbeitgeber", "eur"), get: (p) => p.result!.sv.employerTotal },
  { ...col("levies", "Umlagen und Pauschsteuer", "eur"), get: (p) => p.result!.employer.additionalCosts },
  { ...col("cost", "Gesamtkosten Arbeitgeber", "eur"), get: (p) => p.result!.employer.totalCost },
  { ...col("finalizedAt", "Abgeschlossen am", "date"), get: (p) => p.finalizedAt?.slice(0, 10) ?? null },
];
const SUM_IDS = ["gross", "taxGross", "incomeTax", "solidarity", "churchTax", "svEmployee", "net", "payout", "svEmployer", "levies", "cost"];

export const DATASETS: Dataset[] = [
  {
    key: "employees", title: "Mitarbeiter", group: "Mitarbeiter", hint: "Stamm-, Beschäftigungs-, Steuer-, SV- und Bankdaten – wieder einlesbar", usesPeriod: false, usesEmployees: true,
    build: (store, o) => {
      const year = Number(o.to.slice(0, 4));
      const columns = [
        col("employeeId", EMPLOYEE_ID_HEADER, "text", "Person"), col("status", STATUS_HEADER, "text", "Person"),
        ...EMPLOYEE_CSV_COLUMNS.map((c) => col(c.id, c.id === "carryOver" ? c.header : c.header, TYPE_OF[c.id] ?? "text", c.group)), col("payFrom", PAY_FROM_HEADER, "date", "Beschäftigung"),
      ];
      return {
        columns,
        rows: selectEmployees(store, o).map((e) => {
          const insurer = store.insurers.find((i) => i.id === e.sv.insurerId);
          return columns.map((c) => {
            if (c.id === "employeeId") return e.id;
            if (c.id === "status") return employeeState(e);
            if (c.id === "payFrom") {
              const today = localToday();
              return [...blockPeriods(e, "employment")].reverse().find((p) => p.validFrom <= today)?.validFrom || null;
            }
            if (insurer?.incomplete && ["insurerRate", "insurerU1", "insurerU2"].includes(c.id)) return null;
            return typed(fieldText(store, e, c.id, year), c.type);
          });
        }),
      };
    },
  },
  {
    key: "payHistory", title: "Vergütungshistorie", group: "Mitarbeiter", hint: "Alle Gehaltsstände mit Gültigkeitsdatum", usesPeriod: false, usesEmployees: true,
    build: (store, o) => ({
      columns: [col("employeeId", EMPLOYEE_ID_HEADER), col("personnelNumber", "Personalnummer"), col("name", "Mitarbeiter"), col("validFrom", "Gültig ab", "date"), col("payType", "Vergütungsart"), col("monthlySalary", "Monatsgehalt", "eur"), col("hourlyWage", "Stundenlohn", "eur"), col("weeklyHours", "Wochenstunden", "num"), col("vacationDays", "Urlaubstage", "num")],
      rows: selectEmployees(store, o).flatMap((e) => blockPeriods(e, "employment").map((p) => {
        const v = p.value as Employee["employment"];
        return [e.id, e.personnelNumber, employeeName(e), p.validFrom || null, v.payType === "HOURLY" ? "Stundenlohn" : "Monatsgehalt", v.monthlySalary ?? null, v.hourlyWage ?? null, v.weeklyHours ?? null, v.vacationDaysPerYear ?? null];
      })),
    }),
  },
  {
    key: "payslips", title: "Brutto-Netto-Übersicht", group: "Lohnabrechnung", hint: "Eine Zeile je Abrechnung mit allen Summen", usesPeriod: true, usesEmployees: true,
    build: (store, o) => ({ columns: PAYSLIP_COLUMNS.map((c) => ({ id: c.id, header: c.header, type: c.type, group: c.group })), rows: selectPayslips(store, o).map((p) => PAYSLIP_COLUMNS.map((c) => c.get(p, store))) }),
  },
  {
    key: "yearly", title: "Jahresübersicht je Mitarbeiter", group: "Lohnabrechnung", hint: "Jahressummen aus den Abrechnungen", usesPeriod: true, usesEmployees: true,
    build: (store, o) => {
      const sums = PAYSLIP_COLUMNS.filter((c) => SUM_IDS.includes(c.id));
      const map = new Map<string, { head: CellValue[]; months: Set<number>; total: number[] }>();
      for (const p of selectPayslips(store, o)) {
        const key = `${p.year}|${p.employeeId}`, who = payslipPerson(store, p);
        const row = map.get(key) ?? { head: [p.year, p.employeeId, who.personnelNumber, who.name], months: new Set<number>(), total: sums.map(() => 0) };
        row.months.add(p.month);
        sums.forEach((c, i) => { row.total[i]! += Math.round(Number(c.get(p, store) ?? 0) * 100); });
        map.set(key, row);
      }
      return {
        columns: [col("year", "Jahr", "int"), col("employeeId", EMPLOYEE_ID_HEADER), col("personnelNumber", "Personalnummer"), col("name", "Mitarbeiter"), col("months", "Abgerechnete Monate", "int"), ...sums.map((c) => col(c.id, c.header, "eur"))],
        rows: [...map.values()].map((r) => [...r.head, r.months.size, ...r.total.map((n) => n / 100)]),
      };
    },
  },
  {
    key: "wageLines", title: "Lohnarten – Einzelpositionen", group: "Lohnabrechnung", hint: "Alle Zeilen der Abrechnungen", usesPeriod: true, usesEmployees: true,
    build: (store, o) => ({
      columns: [col("number", "Abrechnungsnummer"), col("year", "Jahr", "int"), col("month", "Monat"), col("personnelNumber", "Personalnummer"), col("name", "Mitarbeiter"), col("code", "Lohnart"), col("text", "Bezeichnung"), col("quantity", "Menge", "num"), col("rate", "Satz", "eur"), col("percent", "Prozent", "num"), col("amount", "Betrag", "eur"), col("taxFlag", "Steuer"), col("svFlag", "SV")],
      rows: selectPayslips(store, o).flatMap((p) => { const who = payslipPerson(store, p); return p.result!.lines.map((l) => [payslipNumber(store, p), p.year, MONTHS[p.month - 1], who.personnelNumber, who.name, l.code, l.name, l.quantity ?? null, l.rate ?? null, l.percent ?? null, l.amount, l.taxFlag, l.svFlag]); }),
    }),
  },
  {
    key: "wageTypes", title: "Lohnarten – Summen", group: "Lohnabrechnung", hint: "Summe je Lohnart im Zeitraum", usesPeriod: true, usesEmployees: true,
    build: (store, o) => {
      const map = new Map<string, { name: string; count: number; amount: number }>();
      for (const p of selectPayslips(store, o)) for (const l of p.result!.lines) {
        const x = map.get(l.code) ?? { name: DEFAULT_WAGE_TYPES.find((w) => w.code === l.code)?.name ?? l.name, count: 0, amount: 0 };
        x.count++;
        x.amount += Math.round(l.amount * 100);
        map.set(l.code, x);
      }
      return { columns: [col("code", "Lohnart"), col("name", "Bezeichnung"), col("count", "Anzahl", "int"), col("amount", "Summe", "eur")], rows: [...map].sort((a, b) => a[0].localeCompare(b[0])).map(([code, x]) => [code, x.name, x.count, x.amount / 100]) };
    },
  },
  {
    key: "vacation", title: "Urlaubskonten", group: "Urlaub", hint: "Anspruch, Übertrag, genommen und Rest je Jahr", usesPeriod: true, usesEmployees: true,
    build: (store, o) => ({
      columns: [col("year", "Jahr", "int"), col("employeeId", EMPLOYEE_ID_HEADER), col("personnelNumber", "Personalnummer"), col("name", "Mitarbeiter"), col("entitlement", "Urlaubsanspruch", "num"), col("carryOver", "Resturlaub Vorjahr", "num"), col("taken", "Genommen und eingetragen", "num"), col("planned", "davon noch nicht abgerechnet", "num"), col("remaining", "Resturlaub", "num")],
      rows: years(o).flatMap((y) => selectEmployees(store, o).map((e) => { const a = vacationAccount(store, e, y); return [y, e.id, e.personnelNumber, employeeName(e), a.entitlement, a.carryOver, a.taken, a.planned, a.remaining]; })),
    }),
  },
  {
    key: "absences", title: "Abwesenheiten", group: "Urlaub", hint: "Urlaub, Krankheit und sonstige Fehlzeiten", usesPeriod: true, usesEmployees: true,
    build: (store, o) => {
      const start = `${o.from}-01`, end = monthEnd(Number(o.to.slice(0, 4)), Number(o.to.slice(5, 7)));
      const people = new Map(selectEmployees(store, o).map((e) => [e.id, e]));
      return {
        columns: [col("employeeId", EMPLOYEE_ID_HEADER), col("personnelNumber", "Personalnummer"), col("name", "Mitarbeiter"), col("type", "Art"), col("from", "Von", "date"), col("to", "Bis", "date"), col("days", "Tage", "num"), col("note", "Bemerkung")],
        rows: store.absences.filter((a) => people.has(a.employeeId) && a.to >= start && a.from <= end).sort((a, b) => a.from.localeCompare(b.from)).map((a) => { const e = people.get(a.employeeId)!; return [e.id, e.personnelNumber, employeeName(e), ABSENCE_TYPES[a.type], a.from, a.to, a.days, a.note ?? ""]; }),
      };
    },
  },
  {
    key: "insurers", title: "Krankenkassen", group: "Krankenkassen", hint: "Kassendaten und Beitragssätze – wieder einlesbar", usesPeriod: false, usesEmployees: false,
    build: (store) => {
      const columns = [...INSURER_CSV_COLUMNS.map((c) => col(c.id, c.header, TYPE_OF[c.id] ?? "text")), col("members", "Zugeordnete Mitarbeiter", "int")];
      return {
        columns,
        rows: [...store.insurers].sort((a, b) => a.name.localeCompare(b.name, "de")).flatMap((i) => {
          const members = store.employees.filter((e) => e.sv.insurerId === i.id && !e.archived).length;
          const base = (r: Record<string, unknown>) => columns.map((c) => {
            if (c.id === "members") return members;
            if (i.incomplete && ["additionalRate", "u1Rate", "u2Rate"].includes(c.id)) return null;
            return ((r[c.id] ?? (i as unknown as Record<string, unknown>)[c.id]) as CellValue) ?? null;
          });
          return i.rates?.length ? [...i.rates].sort((a, b) => a.validFrom.localeCompare(b.validFrom)).map((r) => base({ ...r })) : [base({})];
        }),
      };
    },
  },
  {
    key: "contributions", title: "Beiträge je Krankenkasse", group: "Krankenkassen", hint: "Grundlage für Beitragsnachweise, je Monat", usesPeriod: true, usesEmployees: false,
    build: (store, o) => {
      const groups = new Map<string, Payslip[]>();
      for (const p of selectPayslips(store, { ...o, employeeIds: null, scope: "alle", drafts: false })) groups.set(ym(p.year, p.month), [...(groups.get(ym(p.year, p.month)) ?? []), p]);
      return {
        columns: [col("year", "Jahr", "int"), col("month", "Monat"), col("insurer", "Krankenkasse"), col("count", "Mitarbeiter", "int"), col("kv", "KV", "eur"), col("rv", "RV", "eur"), col("av", "AV", "eur"), col("pv", "PV", "eur"), col("u1", "U1", "eur"), col("u2", "U2", "eur"), col("insolvency", "Insolvenzgeldumlage", "eur"), col("flatTax", "Pauschsteuer", "eur"), col("total", "Gesamt", "eur")],
        rows: [...groups].flatMap(([key, list]) => summarizeContributions(list.map((p) => ({ result: p.result!, insurerName: p.master?.sv.healthInsurerName ?? null }))).map((c) => [Number(key.slice(0, 4)), MONTHS[Number(key.slice(5)) - 1], c.insurer, c.count, c.kv, c.rv, c.av, c.pv, c.u1, c.u2, c.insolvency, c.flatTax, c.total])),
      };
    },
  },
  {
    key: "company", title: "Firmenstammdaten", group: "Verwaltung", hint: "Angaben zum Unternehmen", usesPeriod: false, usesEmployees: false,
    build: (store) => {
      const c = store.company;
      const rows: [string, string | undefined][] = c ? [["Firmenname", c.name], ["Rechtsform", c.legalForm], ["Geschäftsführung", c.managingDirector], ["Straße", c.street], ["PLZ", c.zip], ["Ort", c.city], ["Bundesland", c.federalState], ["Telefon", c.phone], ["E-Mail", c.email], ["Betriebsnummer", c.betriebsnummer], ["Steuernummer", c.taxNumber], ["Finanzamt", c.taxOffice], ["IBAN", c.iban], ["BIC", c.bic], ["Bank", c.bankName], ["Umlage U1", c.u1Participation ? "ja" : "nein"]] : [];
      return { columns: [col("field", "Angabe"), col("value", "Wert")], rows: rows.map(([k, v]) => [k, v ?? ""]) };
    },
  },
  {
    key: "documents", title: "Dokumentenverzeichnis", group: "Verwaltung", hint: "Abgelegte Dokumente und ihre Zuordnung", usesPeriod: false, usesEmployees: true,
    build: (store, o) => {
      const all = !o.employeeIds && (!o.scope || o.scope === "alle");
      const ids = new Set(selectEmployees(store, o).map((e) => e.id));
      return {
        columns: [col("name", "Dokument"), col("kind", "Art"), col("employeeId", EMPLOYEE_ID_HEADER), col("employee", "Mitarbeiter"), col("insurer", "Krankenkasse"), col("uploadedAt", "Abgelegt am", "date"), col("size", "Größe (KB)", "int"), col("file", "Datei")],
        rows: store.documents.filter((d) => all || (d.employeeId && ids.has(d.employeeId))).map((d) => { const e = store.employees.find((x) => x.id === d.employeeId); return [d.name, DOCUMENT_KINDS[d.kind], d.employeeId ?? "", e ? employeeName(e) : "", store.insurers.find((i) => i.id === d.insurerId)?.name ?? "", d.uploadedAt.slice(0, 10), Math.max(1, Math.round(d.size / 1024)), d.file]; }),
      };
    },
  },
  {
    key: "imports", title: "Importhistorie", group: "Verwaltung", hint: "Alle Importvorgänge mit Ergebnis", usesPeriod: false, usesEmployees: false,
    build: (store) => ({
      columns: [col("at", "Importdatum", "date"), col("file", "Datei"), col("format", "Format"), col("kind", "Inhalt"), col("status", "Status"), col("recognized", "Erkannt", "int"), col("created", "Neu", "int"), col("updated", "Aktualisiert", "int"), col("skipped", "Übersprungen", "int"), col("failed", "Fehlerhaft", "int"), col("user", "Benutzer")],
      rows: [...store.imports].sort((a, b) => b.at.localeCompare(a.at)).map((r) => [r.at.slice(0, 10), runLabel(r), r.format, r.kind === "EMPLOYEES" ? "Mitarbeiter" : "Krankenkassen", RUN_STATUS[r.status], r.counts.recognized, r.counts.created, r.counts.updated, r.counts.skipped, r.counts.failed, r.user]),
    }),
  },
  {
    key: "history", title: "Änderungsverlauf", group: "Verwaltung", hint: "Wer hat wann was geändert", usesPeriod: true, usesEmployees: true,
    build: (store, o) => {
      const all = !o.employeeIds && (!o.scope || o.scope === "alle");
      const ids = new Set(selectEmployees(store, o).map((e) => e.id));
      return {
        columns: [col("at", "Zeitpunkt"), col("label", "Datensatz"), col("header", "Angabe"), col("from", "Alter Wert"), col("to", "Neuer Wert"), col("validFrom", "Gültig ab", "date"), col("source", "Herkunft"), col("origin", "Ursprungsdatei"), col("user", "Benutzer")],
        rows: store.history.filter((h) => h.at.slice(0, 7) >= o.from && h.at.slice(0, 7) <= o.to && (all || (h.employeeId && ids.has(h.employeeId)))).sort((a, b) => b.at.localeCompare(a.at))
          .map((h) => [dateTime(h.at), h.label, h.header, h.from, h.to, h.validFrom ?? null, SOURCE_LABEL[h.source], originName(store, h), h.user]),
      };
    },
  },
];

export const SOURCE_LABEL = { MANUELL: "manuell", IMPORT: "Import", SYSTEM: "System" } as const;
export const dateTime = (iso: string) => new Date(iso).toLocaleString("de-DE", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
/** Datei, aus der eine Änderung stammt */
export function originName(store: Store, h: { importId?: string | null; documentId?: string | null }): string {
  const run = h.importId ? [...store.imports, ...store.trash.map((t) => t.bundle.run)].find((r) => r?.id === h.importId) : null;
  if (run) return runLabel(run);
  const doc = h.documentId ? [...store.documents, ...store.trash.flatMap((t) => t.bundle.documents ?? [])].find((d) => d.id === h.documentId) : null;
  return doc?.name ?? "";
}

export function buildTable(store: Store, key: string, o: ExportOptions): Table {
  const d = DATASETS.find((x) => x.key === key);
  if (!d) throw new Error(`Unbekannter Datensatz ${key}`);
  const t = d.build(store, o);
  if (!o.columns?.length) return { key, title: d.title, ...t };
  const idx = t.columns.map((c, i) => (o.columns!.includes(c.id) ? i : -1)).filter((i) => i >= 0);
  return { key, title: d.title, columns: idx.map((i) => t.columns[i]!), rows: t.rows.map((r) => idx.map((i) => r[i])) };
}

// ---------------------------------------------------------------------------
// Ausgabe
// ---------------------------------------------------------------------------

const euro = new Intl.NumberFormat("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: false });
const euroText = new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR" });
/** Wert als Text: `machine` = zum Wiedereinlesen (ohne Tausenderpunkt und Währung) */
export function cellText(v: CellValue, type: CellType, machine = false): string {
  if (v === null || v === undefined || v === "") return "";
  if (typeof v === "number") {
    if (type === "eur") return machine ? euro.format(v) : euroText.format(v);
    return v.toLocaleString("de-DE", { useGrouping: false, maximumFractionDigits: 4 });
  }
  return type === "date" && /^\d{4}-\d{2}-\d{2}/.test(v) ? formatDate(v) : v;
}

export function tableToCsv(t: Table): string {
  return toCsv([t.columns.map((c) => c.header), ...t.rows.map((r) => t.columns.map((c, i) => safeCsv(cellText(r[i], c.type, true), c.type)))]);
}
/** Verhindert, dass Excel Texte wie „=…“ als Formel ausführt. */
const safeCsv = (s: string, type: CellType) => (type === "text" && /^[=+@\t]/.test(s) && !/^\+?[\d\s()/-]+$/.test(s) ? `'${s}` : s);

const toSheet = (t: Table): SheetInput => ({ name: t.title, columns: t.columns.map((c) => ({ header: c.header, type: c.type })), rows: t.rows });
export const tablesToXlsx = (tables: Table[]): Uint8Array => writeXlsx(tables.map(toSheet));

/** Vollständiger Datenbestand als Excel-Arbeitsmappe (ein Blatt je Datensatz). */
export function systemTables(store: Store): Table[] {
  const months = store.payslips.map((p) => ym(p.year, p.month)).sort();
  const now = localToday().slice(0, 7);
  const from = [months[0] ?? now, ...store.absences.map((a) => a.from.slice(0, 7)), ...store.history.map((h) => h.at.slice(0, 7))].sort()[0]!;
  const to = [months[months.length - 1] ?? now, now, ...store.absences.map((a) => a.to.slice(0, 7))].sort().pop()!;
  return DATASETS.map((d) => buildTable(store, d.key, { scope: "alle", from, to }));
}

/** Importvorlage (gleiche Spalten wie der Export) als CSV-Text und als Excel-Datei. */
export function importTemplate(kind: "EMPLOYEES" | "INSURERS", format: "CSV" | "XLSX"): string | Uint8Array {
  const csv = kind === "EMPLOYEES" ? employeeCsvTemplate() : insurerCsvTemplate();
  if (format === "CSV") return csv;
  const t = parseCsvText(csv);
  return writeXlsx([{ name: kind === "EMPLOYEES" ? "Mitarbeiter" : "Krankenkassen", columns: t.header.map((h) => ({ header: h, type: "text" as const })), rows: t.rows.map((r) => r.cells) }]);
}

/** Tage je Art und Monat (Auswertung der Fehlzeiten) */
export function absenceMatrix(store: Store, employeeId: string, year: number) {
  return Array.from({ length: 12 }, (_, i) => store.absences.filter((a) => a.employeeId === employeeId).reduce((s, a) => s + absenceDaysInMonth(a, year, i + 1), 0));
}
