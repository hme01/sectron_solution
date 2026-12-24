/**
 * Dokumente einordnen: Art erkennen, passende Personalakte bzw. Krankenkasse finden und die
 * verwertbaren Angaben auslesen. Regelbasiert und vollständig lokal – kein KI-Dienst.
 */
import { toLines, type DocumentContent } from "@/lib/import/document";
import { EMPLOYEE_CSV_COLUMNS, normalizeKey, parseGermanDate, parseGermanNumber } from "@/lib/import/employee-csv";
import { detectKind, normalizeEmployeeValue, recognizeEmployee, recognizeInsurers, type RecognizedRecord } from "@/lib/import/recognize";
import { isValidSvNumber, isValidTaxId } from "@/lib/validation/identifiers";
import { employeeName, formatDate, type DocumentKind, type RunKind, type Store } from "./model";

export function documentText(doc: DocumentContent): string {
  return doc.pages.map((p) => [...toLines(p.runs).map((l) => l.segments.map((s) => s.text).join("   ")), ...p.fields.map((f) => f.value).filter(Boolean)].join("\n")).join("\n");
}

const KIND_WORDS: [DocumentKind, RegExp, number][] = [
  ["FRAGEBOGEN", /(stammdaten|personal|einstellungs|mitarbeiter)\s*-?\s*(frage)?bogen|stammdatenblatt|personalbogen|personalstammblatt/i, 10],
  ["GEHALT", /(gehalts|lohn|entgelt|vergütungs)\s*-?\s*(erhöhung|anpassung|änderung)|(änderung|anpassung|erhöhung) (ihres|des|der|ihrer)\s+(brutto|monats)*(gehalts?|lohn(es)?|vergütung|entgelts?|arbeitszeit)/i, 9],
  ["ARBEITSVERTRAG", /(arbeits|anstellungs|dienst|ausbildungs)\s*-?\s*vertrag/i, 8],
  ["STEUER", /lohnsteuerabzugsmerkmale|elstam|lohnsteuerbescheinigung|bescheinigung für den lohnsteuerabzug|steuerbescheinigung|mitteilung (der|ihrer|über die) (persönlichen )?(steuerlichen )?identifikationsnummer/i, 9],
  ["SV", /sozialversicherungsausweis|versicherungsnummern?\s*-?\s*nachweis|sozialversicherungsnachweis|meldebescheinigung zur sozialversicherung|(deutsche )?rentenversicherung.{0,40}versicherungsnummer/i, 9],
  ["KRANKENKASSE", /mitgliedsbescheinigung|mitgliedschaftsbescheinigung|versicherungsbescheinigung|krankenkassenbescheinigung|zusatzbeitrags?(satz)?\b.{0,60}(änder|erhöh|ab )|umlagesätze|beitragssätze/i, 7],
];

/** Art eines Dokuments nach Überschrift, Inhalt und Dateiname */
export function classifyDocument(text: string, fileName: string, doc?: DocumentContent): DocumentKind {
  const head = text.slice(0, 600), name = fileName.replace(/[_\-.]+/g, " ");
  let best: DocumentKind = "SONSTIGES", score = 0;
  for (const [kind, re, weight] of KIND_WORDS) {
    const s = (re.test(head) ? weight * 2 : re.test(text) ? weight : 0) + (re.test(name) ? weight : 0);
    if (s > score) { best = kind; score = s; }
  }
  if (score < 14 && doc) {
    // Formular mit den Feldern eines Fragebogens
    const known = doc.pages.flatMap((p) => p.fields).filter((f) => EMPLOYEE_CSV_COLUMNS.some((c) => c.id === f.name.split(".").pop()));
    if (known.length >= 6) return "FRAGEBOGEN";
  }
  return best;
}

const IDENTITY = ["firstName", "lastName", "birthDate", "personnelNumber", "taxId", "svNumber"];
const PERSON = [...IDENTITY, "salutation", "street", "zip", "city", "email", "phone"];
const PAY = ["payType", "monthlySalary", "hourlyWage", "weeklyHours", "vacationDays"];
/** Angaben, die üblicherweise aus dieser Dokumentart stammen – andere Funde werden nur vorgeschlagen */
const FIELDS_OF_KIND: Record<DocumentKind, string[] | null> = {
  FRAGEBOGEN: null, SONSTIGES: null,
  ARBEITSVERTRAG: [...PERSON, ...PAY, "jobTitle", "department", "entryDate", "exitDate", "employmentType"],
  GEHALT: [...IDENTITY, ...PAY, "jobTitle"],
  STEUER: [...IDENTITY, "taxClass", "factor", "childAllowances", "denomination", "monthlyAllowance", "monthlyAddition"],
  SV: IDENTITY,
  KRANKENKASSE: [...IDENTITY, "insurer", "insurerBnr", "street", "zip", "city"],
};

const NUMBER = String.raw`(\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?|\d+(?:,\d{1,2})?)`;
const DATE = String.raw`(\d{1,2}\.\s?(?:\d{1,2}\.|[A-Za-zä]+)\s?\d{4})`;
const MONTH_NAMES = ["januar", "februar", "märz", "april", "mai", "juni", "juli", "august", "september", "oktober", "november", "dezember"];
function textDate(raw: string): string | null {
  const m = /^(\d{1,2})\.\s?([A-Za-zä]+)\s?(\d{4})$/.exec(raw);
  const r = parseGermanDate(m ? `${m[1]}.${MONTH_NAMES.indexOf(m[2]!.toLowerCase()) + 1}.${m[3]}` : raw.replace(/\s/g, ""));
  return r.ok ? r.value : null;
}

/** Angaben aus Fließtext (Verträge, Schreiben) – immer nur als Vorschlag zum Prüfen */
function fromProse(text: string, kind: DocumentKind, record: RecognizedRecord): void {
  const flat = text.replace(/\s+/g, " ");
  const put = (field: string, raw: string | undefined, source: string) => {
    if (!raw || (record[field] && record[field]!.state !== "ungueltig")) return;
    const v = normalizeEmployeeValue(field, raw.trim());
    if (v.ok) record[field] = { value: v.value, state: "pruefen", source: source.trim().slice(0, 140), reason: "aus einem Fließtext gelesen" };
  };
  const find = (re: RegExp) => re.exec(flat);
  if (kind === "ARBEITSVERTRAG" || kind === "GEHALT") {
    const pay = find(new RegExp(String.raw`(?:gehalt|vergütung|entgelt|lohn)[^;€]{0,110}?(?:auf|von|beträgt|in Höhe von|künftig|neu)\s*:?\s*(?:[^;€]{0,40}\b\d{4}\s+)??(?:brutto\s*)?(?:EUR|€)?\s*${NUMBER}\s*(?:EUR|€|Euro)`, "i"));
    const hourly = find(new RegExp(String.raw`(?:stundenlohn|je stunde|pro stunde)[^.;]{0,60}?${NUMBER}\s*(?:EUR|€|Euro)|${NUMBER}\s*(?:EUR|€|Euro)[^.;]{0,20}(?:je|pro)\s+stunde`, "i"));
    if (hourly) put("hourlyWage", hourly[1] ?? hourly[2], hourly[0]);
    else if (pay) {
      const n = parseGermanNumber(pay[1]!);
      put(n !== undefined && n < 200 ? "hourlyWage" : "monthlySalary", pay[1], pay[0]);
    }
    const hours = find(/(\d{1,2}(?:,\d{1,2})?)\s*(?:Stunden|Std\.?)\s*(?:pro|in der|je|\/)?\s*(?:Woche|wöchentlich)/i) ?? find(/wöchentliche[^.;]{0,40}?(\d{1,2}(?:,\d{1,2})?)\s*(?:Stunden|Std)/i);
    if (hours) put("weeklyHours", hours[1], hours[0]);
    if (kind === "ARBEITSVERTRAG") {
      const vac = find(/urlaub[^.;]{0,80}?(\d{1,2})\s*(?:Arbeitstage|Werktage|Urlaubstage|Tage)/i) ?? find(/(\d{1,2})\s*(?:Arbeitstage|Werktage|Urlaubstage|Tage)[^.;]{0,30}urlaub/i);
      if (vac) put("vacationDays", vac[1], vac[0]);
      const start = find(new RegExp(String.raw`(?:beginnt|beginn|tritt|eingestellt|ab dem|mit wirkung (?:zum|vom|ab))[^.;\d]{0,50}${DATE}`, "i"));
      const iso = start ? textDate(start[1]!) : null;
      if (iso) put("entryDate", formatDate(iso), start![0]);
      const job = find(/\bals\s+((?:[A-ZÄÖÜ][\wäöüß/-]+\s?){1,3})(?:\s+(?:eingestellt|beschäftigt|tätig|angestellt)|[,.])/);
      if (job) put("jobTitle", job[1], job[0]);
    }
  }
  if (kind === "ARBEITSVERTRAG" || kind === "GEHALT" || kind === "KRANKENKASSE" || kind === "SV" || kind === "STEUER") {
    const person = find(/(?:Herrn?|Frau)\s+((?:[A-ZÄÖÜ][a-zäöüß]+(?:-[A-ZÄÖÜ][a-zäöüß]+)?\s+){1,3})(?:geb|wohnhaft|,|und|–|-|\(|mit|hat|ist|wird)/) ?? find(/(?:Herrn?|Frau)\s+([A-ZÄÖÜ][a-zäöüß-]+\s+[A-ZÄÖÜ][a-zäöüß-]+)/);
    const words = person?.[1]?.trim().split(/\s+/) ?? [];
    if (words.length >= 2) {
      put("firstName", words.slice(0, -1).join(" "), person![0]);
      put("lastName", words[words.length - 1], person![0]);
    }
    const born = find(new RegExp(String.raw`(?:geb\.?|geboren)(?:\s*am)?\s*:?\s*${DATE}`, "i"));
    const iso = born ? textDate(born[1]!) : null;
    if (iso) put("birthDate", formatDate(iso), born![0]);
  }
}

/** Beginn der Gültigkeit („ab dem 01.05.2026“, „mit Wirkung zum 1. Mai 2026“) */
export function findValidFrom(text: string): string | null {
  const flat = text.replace(/\s+/g, " ");
  for (const re of [String.raw`mit wirkung (?:zum|vom|ab(?: dem)?)\s+${DATE}`, String.raw`(?:gültig(?:keit)?|wirksam|gilt|änderung|erhöh\w*|angepasst|anpassung)[^.;\d]{0,60}?\b(?:ab(?: dem)?|zum|vom|seit)\s*:?\s*${DATE}`, String.raw`\bab(?: dem| sofort,)?\s+${DATE}`]) {
    const m = new RegExp(re, "i").exec(flat);
    const iso = m ? textDate(m[1]!) : null;
    if (iso) return iso;
  }
  return null;
}

export interface PersonMatch { employeeId: string; reason: string; sure: boolean ; /** im Dokument sicher erkannte andere Person */ named?: string }
/** Gehört das Dokument eindeutig zu einer Personalakte? (Kennzeichen oder Name mit Geburtsdatum) */
export function matchPerson(store: Store, text: string, record: RecognizedRecord): PersonMatch | null {
  const compact = text.replace(/[\s./-]/g, "").toUpperCase();
  const strong = store.employees.filter((e) => (e.tax.taxId && compact.includes(e.tax.taxId)) || (e.sv.svNumber && compact.includes(e.sv.svNumber.toUpperCase())));
  if (strong.length === 1) return { employeeId: strong[0]!.id, reason: strong[0]!.tax.taxId && compact.includes(strong[0]!.tax.taxId) ? "Steuer-ID im Dokument" : "SV-Nummer im Dokument", sure: true };
  if (strong.length > 1) return null;
  // Enthält das Dokument eine andere, gültige Kennung, ist es nicht „sicher“ dieselbe Person
  const foreign = [...text.matchAll(/\b\d{2} ?\d{3} ?\d{3} ?\d{3}\b/g)].some((m) => isValidTaxId(m[0].replace(/\s/g, ""))) || [...text.matchAll(/\b\d{2} ?\d{6} ?[A-Z] ?\d{3}\b/g)].some((m) => isValidSvNumber(m[0].replace(/\s/g, "")));
  const plain = ` ${text.toLowerCase().replace(/[^a-zäöüß0-9]+/g, " ")} `;
  const key = (s: string) => s.toLowerCase().replace(/[^a-zäöüß0-9]+/g, " ").trim();
  const recorded = normalizeKey(`${record.lastName?.value ?? ""}${record.firstName?.value ?? ""}`);
  const named = store.employees.filter((e) => {
    const f = key(e.firstName), l = key(e.lastName);
    return (f && l && (plain.includes(` ${f} ${l} `) || plain.includes(` ${l} ${f} `))) || (!!recorded && normalizeKey(e.lastName + e.firstName) === recorded);
  });
  const born = (iso: string) => !!iso && (text.replace(/\s/g, "").includes(formatDate(iso)) || record.birthDate?.value === formatDate(iso));
  const both = named.filter((e) => born(e.birthDate));
  const known = (e: (typeof named)[number]) => foreign && !!(e.tax.taxId || e.sv.svNumber);
  if (both.length === 1) return { employeeId: both[0]!.id, reason: "Name und Geburtsdatum im Dokument", sure: !known(both[0]!) };
  if (named.length === 1) return { employeeId: named[0]!.id, reason: `Name im Dokument: ${employeeName(named[0]!)}`, sure: false };
  return null;
}

export interface DocumentReading {
  kind: DocumentKind;
  runKind: RunKind;
  records: RecognizedRecord[];
  notes: string[];
  validFrom: string | null;
  person: PersonMatch | null;
  insurerId: string | null;
}

export function readDocument(store: Store, doc: DocumentContent, fileName: string): DocumentReading {
  const text = documentText(doc);
  const kind = classifyDocument(text, fileName, doc);
  // Krankenkassenschreiben mit Beitragssätzen betreffen die Kasse, Mitgliedsbescheinigungen die Person
  const insurers = kind === "KRANKENKASSE" || kind === "SONSTIGES" ? detectKind(doc) === "INSURERS" : false;
  const insurerId = kind === "KRANKENKASSE" || insurers ? findInsurerIn(store, text) : null;
  if (insurers) {
    const r = recognizeInsurers(doc);
    return { kind: "KRANKENKASSE", runKind: "INSURERS", records: r.records, notes: r.notes, validFrom: null, person: matchPerson(store, text, {}), insurerId };
  }
  const r = recognizeEmployee(doc);
  const record: RecognizedRecord = { ...(r.records[0] ?? {}) };
  if (kind !== "FRAGEBOGEN") fromProse(text, kind, record);
  const allowed = FIELDS_OF_KIND[kind];
  if (allowed) for (const [field, x] of Object.entries(record)) {
    if (allowed.includes(field)) continue;
    if (x.state === "sicher") record[field] = { ...x, state: "pruefen", reason: "stammt üblicherweise nicht aus dieser Dokumentart – bitte prüfen" };
    else delete record[field];
  }
  const person = matchPerson(store, text, record);
  const useful = Object.keys(record).filter((f) => !IDENTITY.includes(f)).length;
  // Einzelne Zufallsfunde in einem unbekannten Schriftstück ergeben noch keinen Importvorschlag
  const records = Object.keys(record).length && (kind !== "SONSTIGES" || useful >= 3 || Object.keys(record).length >= 5) ? [record] : [];
  return { kind, runKind: "EMPLOYEES", records, notes: r.notes, validFrom: kind === "GEHALT" || kind === "STEUER" || kind === "KRANKENKASSE" ? findValidFrom(text) : null, person, insurerId };
}

function findInsurerIn(store: Store, text: string): string | null {
  const plain = normalizeKey(text), digits = text.replace(/\s/g, "");
  const hits = store.insurers.filter((i) => (i.betriebsnummer && digits.includes(i.betriebsnummer)) || (i.ik && digits.includes(i.ik)) || (normalizeKey(i.name).length >= 5 && plain.includes(normalizeKey(i.name))));
  return hits.length === 1 ? hits[0]!.id : null;
}
