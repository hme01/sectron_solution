/**
 * Import von Krankenkassendaten (CSV oder aus PDF erkannt) – rein funktional.
 *
 * Zuordnung zu vorhandenen Kassen: Betriebsnummer → Institutionskennzeichen → Name (mit
 * Abkürzungen). Vorhandene Kassen werden nur in den gelieferten Feldern geändert. Mit
 * „Gültig ab“ entsteht ein Beitragssatz-Zeitraum, ohne wird der Grundwert geändert.
 */
import { parseCsv, parseCsvText, toCsv, type ParsedCsv } from "./csv";
import { fmtNum, normalizeKey, parseGermanDate, parseGermanNumber } from "./employee-csv";

export interface InsurerRates {
  additionalRate: number;
  u1Rate: number;
  u2Rate: number;
  generalRate: number | null;
  insolvencyRate: number | null;
  u1Reimbursement: number | null;
}

export interface InsurerRatePeriod extends InsurerRates {
  validFrom: string;
  validTo: string | null;
}

export interface InsurerRecord extends InsurerRates {
  id: string;
  name: string;
  betriebsnummer: string | null;
  ik: string | null;
  note: string | null;
  rates: InsurerRatePeriod[];
}

const RATE_KEYS = ["additionalRate", "u1Rate", "u2Rate", "generalRate", "insolvencyRate", "u1Reimbursement"] as const;
type RateKey = (typeof RATE_KEYS)[number];

export interface InsurerColumn {
  id: "name" | "betriebsnummer" | "ik" | RateKey | "validFrom" | "validTo" | "note";
  header: string;
  aliases: string[];
  help: string;
}

export const INSURER_CSV_COLUMNS: InsurerColumn[] = [
  { id: "name", header: "Krankenkasse", aliases: ["Name", "Name der Krankenkasse", "Kasse", "Krankenkassenname", "Einzugsstelle"], help: "Pflicht bei Neuanlage" },
  { id: "betriebsnummer", header: "Betriebsnummer", aliases: ["BBNR", "Betriebsnr", "Betr.-Nr", "Betriebsnummer Krankenkasse"], help: "8 Ziffern – erkennt die Kasse eindeutig" },
  { id: "ik", header: "IK", aliases: ["Institutionskennzeichen", "IK-Nummer", "IK-Nr"], help: "9 Ziffern" },
  { id: "additionalRate", header: "Zusatzbeitrag", aliases: ["Zusatzbeitragssatz", "Zusatzbeitrag %", "KV-Zusatzbeitrag"], help: "Prozent, z. B. 2,9 – Pflicht bei Neuanlage" },
  { id: "u1Rate", header: "Umlage U1", aliases: ["U1", "U1-Satz", "Umlagesatz U1"], help: "Prozent – Pflicht bei Neuanlage" },
  { id: "u2Rate", header: "Umlage U2", aliases: ["U2", "U2-Satz", "Umlagesatz U2"], help: "Prozent – Pflicht bei Neuanlage" },
  { id: "u1Reimbursement", header: "U1-Erstattungssatz", aliases: ["Erstattungssatz U1", "Erstattung U1"], help: "Prozent (nur Information)" },
  { id: "insolvencyRate", header: "Insolvenzgeldumlage", aliases: ["U3", "Insolvenzumlage"], help: "Prozent (nur Information, gerechnet wird mit dem gesetzlichen Satz)" },
  { id: "generalRate", header: "Allgemeiner Beitragssatz", aliases: ["Beitragssatz", "KV-Beitragssatz"], help: "Prozent (nur Information)" },
  { id: "validFrom", header: "Gültig ab", aliases: ["Gültigkeitsbeginn", "Gültig von", "Wirksam ab"], help: "TT.MM.JJJJ – legt einen Beitragssatz-Zeitraum an" },
  { id: "validTo", header: "Gültig bis", aliases: ["Gültigkeitsende"], help: "TT.MM.JJJJ, leer = unbefristet" },
  { id: "note", header: "Bemerkung", aliases: ["Hinweis", "Notiz"], help: "" },
];

const COLUMN_BY_KEY = new Map<string, InsurerColumn>();
for (const c of INSURER_CSV_COLUMNS) for (const n of [c.header, ...c.aliases]) COLUMN_BY_KEY.set(normalizeKey(n), c);
export const matchInsurerColumn = (header: string) => COLUMN_BY_KEY.get(normalizeKey(header));

export const insurerCsvTemplate = () =>
  toCsv([
    INSURER_CSV_COLUMNS.map((c) => c.header),
    ["Muster Betriebskrankenkasse (Beispiel)", "12345678", "101234567", "2,9", "1,9", "0,3", "70", "0,15", "14,6", "01.01.2027", "", "Beispielzeile – bitte ersetzen"],
  ]);

const fmtDate = (iso: string | null | undefined) => (iso ? `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}` : "");

/** Gültige Sätze zum Stichtag: jüngster passender Zeitraum, sonst die Grundwerte der Kasse. */
export function effectiveRates(insurer: InsurerRecord | (InsurerRates & { rates: InsurerRatePeriod[] }), isoDate: string): InsurerRates & { period: InsurerRatePeriod | null; expired: boolean } {
  const started = insurer.rates.filter((r) => r.validFrom <= isoDate).sort((a, b) => b.validFrom.localeCompare(a.validFrom));
  const period = started.find((r) => !r.validTo || r.validTo >= isoDate) ?? null;
  const source = period ?? insurer;
  return {
    additionalRate: source.additionalRate, u1Rate: source.u1Rate, u2Rate: source.u2Rate,
    generalRate: source.generalRate, insolvencyRate: source.insolvencyRate, u1Reimbursement: source.u1Reimbursement,
    period, expired: !period && started.length > 0,
  };
}

export type InsurerAction = "new" | "update" | "unchanged" | "error";

export interface InsurerRowPlan {
  line: number;
  action: InsurerAction;
  label: string;
  existingId: string | null;
  /** Kasse, auf die sich die Zeile bezieht: Kennung oder „neu:<Zeile>“ */
  target: string | null;
  changedFields: { id: string; header: string; from: string; to: string }[];
  errors: string[];
  warnings: string[];
  data: {
    /** Stammfelder der Kasse, die gesetzt werden (bei Neuanlage vollständig) */
    base: Partial<Omit<InsurerRecord, "id" | "rates">>;
    /** Beitragssatz-Zeitraum, der angelegt bzw. ersetzt wird */
    period: InsurerRatePeriod | null;
  } | null;
}

export interface InsurerImportPlan {
  ignoredColumns: string[];
  fileErrors: string[];
  rows: InsurerRowPlan[];
  counts: Record<InsurerAction, number>;
}

export interface InsurerImportContext {
  insurers: InsurerRecord[];
  /** Gesetzlich einheitliche Werte zum Vergleich */
  legal?: { generalRate: number; insolvencyRate: number };
  today: string;
}

const looseName = (s: string) => normalizeKey(s.replace(/[()]/g, " "));
const initials = (s: string) => s.replace(/\(.*?\)/g, " ").split(/[\s\-/]+/).filter((w) => /^[A-Za-zÄÖÜäöü]/.test(w)).map((w) => normalizeKey(w)[0]).join("");

function findExisting(all: InsurerRecord[], name?: string, bnr?: string, ik?: string): { insurer?: InsurerRecord; via?: string; error?: string; warning?: string } {
  const byBnr = bnr ? all.filter((i) => i.betriebsnummer === bnr) : [];
  const byIk = ik ? all.filter((i) => i.ik === ik) : [];
  const k = name ? looseName(name) : "";
  const byName = k ? all.filter((i) => looseName(i.name) === k) : [];
  const strong = byBnr[0] ?? byIk[0];
  if (byBnr.length > 1) return { error: `Die Betriebsnummer ${bnr} ist bei mehreren Kassen gespeichert (${byBnr.map((i) => i.name).join(", ")}). Bitte zuerst bereinigen.` };
  if (strong && byName[0] && byName[0].id !== strong.id) return { error: `Widerspruch: Die Kennung gehört zu »${strong.name}«, der Name zu »${byName[0].name}«.` };
  if (strong) {
    const warning = name && looseName(strong.name) !== k ? `Über die ${byBnr[0] ? "Betriebsnummer" : "IK"} als »${strong.name}« erkannt (Name in der Datei: »${name}«).` : undefined;
    return { insurer: strong, via: byBnr[0] ? "Betriebsnummer" : "IK", warning };
  }
  if (byName[0]) return { insurer: byName[0], via: "Name" };
  if (k.length >= 2) {
    const partial = all.filter((i) => {
      const n = looseName(i.name);
      return n.includes(k) || k.includes(n) || initials(i.name) === k;
    });
    if (partial.length === 1) return { insurer: partial[0], via: "Ähnlichkeit", warning: `»${name}« als vorhandene Kasse »${partial[0]!.name}« erkannt – bitte prüfen.` };
    if (partial.length > 1) return { error: `»${name}« ist nicht eindeutig (${partial.map((i) => i.name).join(", ")}). Bitte den vollständigen Namen oder die Betriebsnummer angeben.` };
  }
  return {};
}

const RATE_LIMITS: Record<RateKey, number> = { additionalRate: 10, u1Rate: 10, u2Rate: 5, generalRate: 25, insolvencyRate: 5, u1Reimbursement: 100 };

export function planInsurerImport(input: Uint8Array | string | ParsedCsv, ctx: InsurerImportContext): InsurerImportPlan {
  const csv = typeof input === "string" ? parseCsvText(input) : input instanceof Uint8Array ? parseCsv(input) : input;
  const plan: InsurerImportPlan = { ignoredColumns: [], fileErrors: [], rows: [], counts: { new: 0, update: 0, unchanged: 0, error: 0 } };
  const indexOf = new Map<InsurerColumn["id"], number>();
  csv.header.forEach((h, i) => {
    if (!h) return;
    const c = matchInsurerColumn(h);
    if (!c) plan.ignoredColumns.push(h);
    else if (indexOf.has(c.id)) plan.fileErrors.push(`Die Spalte »${c.header}« kommt doppelt vor.`);
    else indexOf.set(c.id, i);
  });
  if (!indexOf.has("name") && !indexOf.has("betriebsnummer")) plan.fileErrors.push("Keine Spalte „Krankenkasse“ oder „Betriebsnummer“ gefunden – die erste Zeile muss die Überschriften enthalten.");
  if (!csv.rows.length) plan.fileErrors.push("Die Datei enthält keine Kassen.");
  if (plan.fileErrors.length) return plan;

  // Stand während des Imports (damit mehrere Zeilen zur selben Kasse zusammenpassen)
  const state = ctx.insurers.map((i) => ({ ...i, rates: i.rates.map((r) => ({ ...r })) }));
  const seen = new Map<string, number>(); // Kasse + Gültig ab → Zeile

  for (const row of csv.rows) {
    const errors: string[] = [];
    const warnings: string[] = [];
    const text: Partial<Record<InsurerColumn["id"], string>> = {};
    const rates: Partial<Record<RateKey, number>> = {};
    let validFrom: string | null = null;
    let validTo: string | null = null;
    for (const [id, idx] of indexOf) {
      const raw = (row.cells[idx] ?? "").trim();
      if (!raw) continue;
      const header = INSURER_CSV_COLUMNS.find((c) => c.id === id)!.header;
      if (id === "name") text.name = raw.slice(0, 120);
      else if (id === "note") text.note = raw.slice(0, 500);
      else if (id === "betriebsnummer" || id === "ik") {
        const t = raw.replace(/\s+/g, "");
        const length = id === "ik" ? 9 : 8;
        if (!new RegExp(`^\\d{${length}}$`).test(t)) errors.push(`${header}: »${raw}« – ${length} Ziffern erwartet.`);
        else text[id] = t;
      } else if (id === "validFrom" || id === "validTo") {
        if (id === "validTo" && /^(unbefristet|-+)$/i.test(raw)) continue;
        const d = parseGermanDate(raw);
        if (!d.ok) errors.push(`${header}: ${d.error}`);
        else if (id === "validFrom") validFrom = d.value;
        else validTo = d.value;
      } else {
        const n = parseGermanNumber(raw.replace(".", ","));
        if (n === undefined || !Number.isFinite(n) || n < 0 || n > RATE_LIMITS[id]) errors.push(`${header}: »${raw}« – Prozentsatz zwischen 0 und ${RATE_LIMITS[id]}.`);
        else rates[id] = Math.round(n * 100) / 100;
        if (n !== undefined && Number.isFinite(n) && Math.round(n * 100) !== n * 100 && Math.abs(Math.round(n * 100) - n * 100) > 1e-6) errors.push(`${header}: höchstens zwei Nachkommastellen.`);
      }
    }
    if (validFrom && validTo && validTo < validFrom) errors.push("„Gültig bis“ liegt vor „Gültig ab“.");
    if (validTo && !validFrom) errors.push("„Gültig bis“ ohne „Gültig ab“.");
    if (text.name && /\(beispiel\)/i.test(text.name)) errors.push("Beispielzeile aus der Vorlage – bitte ersetzen oder löschen.");

    const found = findExisting(state, text.name, text.betriebsnummer, text.ik);
    if (found.error) errors.push(found.error);
    if (found.warning) warnings.push(found.warning);
    const existing = found.insurer;
    if (existing && found.via !== "Betriebsnummer" && text.betriebsnummer && existing.betriebsnummer && existing.betriebsnummer !== text.betriebsnummer) {
      errors.push(`Betriebsnummer weicht ab (Datei ${text.betriebsnummer}, gespeichert ${existing.betriebsnummer} bei »${existing.name}«). Falls die Datei stimmt, bitte zuerst unter „Krankenkassen“ ändern.`);
    }
    if (existing && found.via !== "IK" && text.ik && existing.ik && existing.ik !== text.ik) {
      errors.push(`IK weicht ab (Datei ${text.ik}, gespeichert ${existing.ik}).`);
    }

    if (ctx.legal) {
      if (rates.generalRate !== undefined && rates.generalRate !== ctx.legal.generalRate) warnings.push(`Allgemeiner Beitragssatz ${fmtNum(rates.generalRate)} % weicht vom gesetzlichen Wert ${fmtNum(ctx.legal.generalRate)} % ab. Gerechnet wird mit dem gesetzlichen Wert.`);
      if (rates.insolvencyRate !== undefined && rates.insolvencyRate !== ctx.legal.insolvencyRate) warnings.push(`Insolvenzgeldumlage ${fmtNum(rates.insolvencyRate)} % weicht vom gesetzlichen Wert ${fmtNum(ctx.legal.insolvencyRate)} % ab. Gerechnet wird mit dem gesetzlichen Wert.`);
    }
    if ((rates.additionalRate ?? 0) > 5) warnings.push("Zusatzbeitrag über 5 % – bitte prüfen.");

    const name = existing?.name ?? text.name ?? "";
    const label = name || text.betriebsnummer || "(ohne Name)";
    const changedFields: InsurerRowPlan["changedFields"] = [];
    let data: InsurerRowPlan["data"] = null;

    if (!existing && !errors.length) {
      if (!text.name) errors.push("Name der Krankenkasse fehlt.");
      for (const [k, h] of [["additionalRate", "Zusatzbeitrag"], ["u1Rate", "Umlage U1"], ["u2Rate", "Umlage U2"]] as const) {
        if (rates[k] === undefined) errors.push(`${h} fehlt (Pflicht bei Neuanlage).`);
      }
    }

    if (!errors.length) {
      const key = `${existing?.id ?? `neu:${text.betriebsnummer ?? looseName(text.name!)}`}|${validFrom ?? ""}`;
      const firstLine = seen.get(key);
      const full: InsurerRates = {
        ...(existing ? effectiveRates(existing, validFrom ?? ctx.today) : { additionalRate: 0, u1Rate: 0, u2Rate: 0, generalRate: null, insolvencyRate: null, u1Reimbursement: null }),
        ...rates,
      };
      const newRates: InsurerRates = { additionalRate: full.additionalRate, u1Rate: full.u1Rate, u2Rate: full.u2Rate, generalRate: full.generalRate, insolvencyRate: full.insolvencyRate, u1Reimbursement: full.u1Reimbursement };
      const base: NonNullable<InsurerRowPlan["data"]>["base"] = {};
      let period: InsurerRatePeriod | null = null;
      const header = (id: string) => INSURER_CSV_COLUMNS.find((c) => c.id === id)!.header;
      const change = (id: string, from: string, to: string, h = header(id)) => {
        if (from !== to) changedFields.push({ id, header: h, from, to });
      };
      if (!existing) {
        Object.assign(base, { name: text.name!, betriebsnummer: text.betriebsnummer ?? null, ik: text.ik ?? null, note: text.note ?? null }, newRates);
        if (validFrom) period = { validFrom, validTo, ...newRates };
      } else {
        for (const id of ["betriebsnummer", "ik", "note"] as const) {
          if (text[id] !== undefined && text[id] !== existing[id]) {
            base[id] = text[id]!;
            change(id, existing[id] ?? "", text[id]!);
          }
        }
        const hasRates = Object.keys(rates).length > 0;
        if (validFrom) {
          const prior = existing.rates.find((r) => r.validFrom === validFrom);
          const before = prior ?? effectiveRates(existing, validFrom);
          for (const id of RATE_KEYS) change(id, fmtNum(before[id]), fmtNum(newRates[id]), `${header(id)} ab ${fmtDate(validFrom)}`);
          change("validTo", fmtDate(prior?.validTo), fmtDate(validTo), `Gültig bis (Zeitraum ab ${fmtDate(validFrom)})`);
          if (!prior) changedFields.unshift({ id: "validFrom", header: "Neuer Beitragszeitraum", from: "", to: `ab ${fmtDate(validFrom)}${validTo ? ` bis ${fmtDate(validTo)}` : ""}` });
          if (!prior || changedFields.some((c) => c.id !== "betriebsnummer" && c.id !== "ik" && c.id !== "note")) period = { validFrom, validTo, ...newRates };
        } else if (hasRates) {
          const changed = RATE_KEYS.filter((id) => rates[id] !== undefined && rates[id] !== effectiveRates(existing, ctx.today)[id]);
          if (changed.length && existing.rates.length) errors.push("Für diese Kasse sind Beitragssätze mit Gültigkeitszeitraum gespeichert – bitte „Gültig ab“ angeben.");
          else {
            for (const id of changed) {
              base[id] = rates[id]!;
              change(id, fmtNum(existing[id]), fmtNum(rates[id]));
            }
          }
        }
      }
      if (firstLine !== undefined) {
        if (changedFields.length || !existing) errors.push(`Dieselbe Kasse${validFrom ? " und derselbe Gültigkeitsbeginn" : ""} kommt bereits in Zeile ${firstLine} vor (mit abweichenden Werten).`);
      } else seen.set(key, row.line);
      if (!errors.length) {
        data = { base, period };
        // Zwischenstand fortschreiben
        if (!existing) state.push({ id: `neu:${row.line}`, name: text.name!, betriebsnummer: text.betriebsnummer ?? null, ik: text.ik ?? null, note: text.note ?? null, ...newRates, rates: period ? [period] : [] });
        else {
          Object.assign(existing, base);
          if (period) existing.rates = [...existing.rates.filter((r) => r.validFrom !== period.validFrom), period];
        }
      }
    }

    const existingId = existing && !existing.id.startsWith("neu:") ? existing.id : null;
    const action: InsurerAction = errors.length ? "error" : !existing ? "new" : changedFields.length ? "update" : "unchanged";
    const target = existing?.id ?? (action === "new" ? `neu:${row.line}` : null);
    plan.rows.push({ line: row.line, action, label, existingId, target, changedFields: errors.length ? [] : changedFields, errors, warnings, data: action === "new" || action === "update" ? data : null });
    plan.counts[action]++;
  }
  return plan;
}
