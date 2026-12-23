/**
 * Felderkennung in ausgelesenen PDFs – unabhängig vom Aufbau des Formulars.
 *
 * Gesucht wird nach Beschriftungen (mit üblichen Schreibweisen). Der Wert steht hinter der
 * Beschriftung, rechts daneben, darunter oder in einem Formularfeld. Jeder Fund wird geprüft und
 * bewertet:
 *   sicher    – Beschriftung eindeutig, Wert gültig → wird vorausgefüllt
 *   pruefen   – unsicher (schwache Texterkennung, mehrere Werte, ohne Beschriftung …) → nur Vorschlag
 *   ungueltig – Wert gefunden, aber nicht gültig → nur Anzeige
 * Nicht Gefundenes bleibt leer. Es wird nichts ergänzt oder geraten.
 */
import type { DocumentContent, DocumentPage, FormValue, Line, Segment } from "./document";
import { toLines } from "./document";
import { EMPLOYEE_CSV_COLUMNS, normalizeKey, parseEmploymentType, parseGermanDate, parseGermanNumber } from "./employee-csv";
import { isValidBic, isValidIban, isValidSvNumber, isValidTaxId } from "@/lib/validation/identifiers";

export type FieldState = "sicher" | "pruefen" | "ungueltig";

export interface Recognized {
  /** Wert in der Schreibweise, die auch der CSV-Import liest; bei „ungueltig“ der Rohtext */
  value: string;
  state: FieldState;
  /** Fundstelle („Beschriftung: Rohtext“) */
  source: string;
  reason?: string;
}

export type RecognizedRecord = Record<string, Recognized>;

export interface Recognition {
  records: RecognizedRecord[];
  notes: string[];
}

// ---------------------------------------------------------------------------
// Beschriftungen
// ---------------------------------------------------------------------------

interface LabelSpec {
  field: string;
  labels: string[];
  /** Nur mit Doppelpunkt, Zeilen-/Zellenende oder Formularfeld erkennen (zu allgemeine Wörter) */
  short?: string[];
}

const EMPLOYEE_LABELS: LabelSpec[] = [
  { field: "personnelNumber", labels: ["Personalnummer", "Personal-Nr", "Pers.-Nr", "Personalnr", "Mitarbeiternummer"] },
  { field: "salutation", labels: ["Anrede"] },
  { field: "firstName", labels: ["Vorname", "Vornamen", "Vorname(n)", "Rufname"] },
  { field: "lastName", labels: ["Nachname", "Familienname", "Zuname"], short: ["Name"] },
  { field: "nameLastFirst", labels: ["Name, Vorname", "Nachname, Vorname", "Familienname, Vorname", "Name / Vorname", "Name Vorname"] },
  { field: "nameFirstLast", labels: ["Vor- und Zuname", "Vor- und Nachname", "Vorname und Nachname", "Vorname Name", "Vorname, Name", "Name des Arbeitnehmers", "Name des Mitarbeiters", "Mitarbeiter/in"] },
  { field: "birthDate", labels: ["Geburtsdatum", "Geburtstag", "Geb.-Datum", "Geb. Datum", "Geboren am", "Geb. am"] },
  { field: "street", labels: ["Straße und Hausnummer", "Straße, Hausnummer", "Straße/Hausnummer", "Straße, Haus-Nr", "Straße und Nr", "Straße"] },
  { field: "zip", labels: ["Postleitzahl", "PLZ"] },
  { field: "city", labels: ["Wohnort", "Stadt"], short: ["Ort"] },
  { field: "zipCity", labels: ["PLZ, Ort", "PLZ / Ort", "PLZ Ort", "PLZ und Ort", "PLZ, Wohnort", "PLZ Wohnort", "Postleitzahl, Ort"] },
  { field: "address", labels: ["Anschrift", "Adresse", "Wohnanschrift", "Privatanschrift"] },
  { field: "email", labels: ["E-Mail-Adresse", "E-Mail", "Email"] },
  { field: "phone", labels: ["Telefonnummer", "Telefon", "Mobilnummer", "Handynummer"] },
  { field: "jobTitle", labels: ["Ausgeübte Tätigkeit", "Berufsbezeichnung", "Tätigkeit", "Position", "Funktion"], short: ["Beruf"] },
  { field: "department", labels: ["Abteilung"] },
  { field: "costCenter", labels: ["Kostenstelle"] },
  { field: "entryDate", labels: ["Eintrittsdatum", "Eintritt am", "Beginn der Beschäftigung", "Beschäftigungsbeginn", "Vertragsbeginn", "Arbeitsbeginn", "Eingestellt ab", "Eintritt"] },
  { field: "exitDate", labels: ["Austrittsdatum", "Ende der Beschäftigung", "Befristet bis", "Vertragsende", "Austritt"] },
  { field: "employmentType", labels: ["Beschäftigungsart", "Art der Beschäftigung", "Art des Beschäftigungsverhältnisses", "Beschäftigungsverhältnis", "Anstellungsart", "Vertragsart"] },
  { field: "payType", labels: ["Vergütungsart", "Entlohnungsart", "Lohnart"] },
  { field: "monthlySalary", labels: ["Monatsgehalt", "Bruttomonatsgehalt", "Bruttogehalt", "Monatliches Bruttogehalt", "Grundgehalt", "Gehalt monatlich", "Monatslohn", "Monatsbrutto"], short: ["Gehalt"] },
  { field: "hourlyWage", labels: ["Stundenlohn", "Stundenlohn brutto", "Bruttostundenlohn", "Stundensatz", "Lohn pro Stunde"] },
  { field: "pay", labels: ["Lohn/Gehalt", "Gehalt/Lohn", "Gehalt / Stundenlohn", "Vergütung", "Arbeitsentgelt", "Entgelt"] },
  { field: "weeklyHours", labels: ["Wöchentliche Arbeitszeit", "Wochenarbeitszeit", "Arbeitszeit pro Woche", "Stunden pro Woche", "Wochenstunden", "Regelmäßige Arbeitszeit", "Arbeitszeit"] },
  { field: "vacationDays", labels: ["Urlaubsanspruch", "Urlaubstage pro Jahr", "Urlaubstage", "Jahresurlaub"] },
  { field: "taxId", labels: ["Steueridentifikationsnummer", "Steuer-Identifikationsnummer", "Steuerliche Identifikationsnummer", "Identifikationsnummer", "Steuer-ID", "Steuer-IdNr", "Steuer ID Nummer", "IdNr", "Persönliche Identifikationsnummer"] },
  { field: "taxClass", labels: ["Lohnsteuerklasse", "Steuerklasse", "St.-Kl.", "StKl"] },
  { field: "factor", labels: ["Faktor"] },
  { field: "childAllowances", labels: ["Kinderfreibeträge", "Kinderfreibetrag", "Zahl der Kinderfreibeträge", "Kinderfreibetragszähler"] },
  { field: "denomination", labels: ["Konfession", "Religionszugehörigkeit", "Religion", "Kirchensteuermerkmal", "Kirchensteuerabzug", "Kirchensteuer"] },
  { field: "federalState", labels: ["Bundesland"] },
  { field: "monthlyAllowance", labels: ["Freibetrag monatlich", "Monatlicher Freibetrag", "Lohnsteuerfreibetrag"] },
  { field: "svNumber", labels: ["Sozialversicherungsnummer", "Rentenversicherungsnummer", "Versicherungsnummer", "SV-Nummer", "SV-Nr", "RV-Nummer"] },
  { field: "insurer", labels: ["Name der Krankenkasse", "Gesetzliche Krankenkasse", "Krankenkasse", "Krankenversicherung bei", "Kranken-/Pflegekasse"] },
  { field: "insurerBnr", labels: ["Betriebsnummer der Krankenkasse", "Betriebsnummer Krankenkasse"] },
  { field: "insuranceStatus", labels: ["Versicherungsstatus", "Art der Krankenversicherung", "Art der Versicherung", "Krankenversicherungsstatus", "Versicherungsart"] },
  { field: "children", labels: ["Anzahl der Kinder", "Anzahl Kinder", "Zahl der Kinder"], short: ["Kinder"] },
  { field: "childrenUnder25", labels: ["davon unter 25 Jahren", "davon unter 25", "Kinder unter 25 Jahren", "Kinder unter 25"] },
  { field: "multipleEmployment", labels: ["Weitere Beschäftigungen", "Weitere Beschäftigung", "Mehrfachbeschäftigung", "Nebenbeschäftigung"] },
  { field: "accountHolder", labels: ["Kontoinhaber/in", "Kontoinhaberin", "Kontoinhaber"] },
  { field: "iban", labels: ["IBAN"] },
  { field: "bic", labels: ["BIC/SWIFT", "SWIFT-Code", "SWIFT", "BIC"] },
  { field: "bankName", labels: ["Name der Bank", "Kreditinstitut", "Name des Kreditinstituts", "Geldinstitut", "Bankinstitut"], short: ["Bank"] },
  // Beschriftungen, deren Werte nicht übernommen werden (verhindern Verwechslungen)
  { field: "-", labels: ["Geburtsname", "Geburtsort", "Geburtsland", "Staatsangehörigkeit", "Name des Arbeitgebers", "Arbeitgeber", "Firma", "Name des Ehegatten", "Name des Ehepartners", "Name des Kindes", "Familienstand", "Geschlecht", "Ort, Datum", "Datum, Unterschrift", "Unterschrift", "Schulabschluss", "Berufsausbildung", "Bankverbindung", "Steuernummer"] },
];

const INSURER_LABELS: LabelSpec[] = [
  { field: "name", labels: ["Name der Krankenkasse", "Krankenkasse", "Name der Kasse", "Einzugsstelle"], short: ["Kasse"] },
  { field: "betriebsnummer", labels: ["Betriebsnummer der Krankenkasse", "Betriebsnummer", "Betriebsnr", "BBNR", "Betr.-Nr"] },
  { field: "ik", labels: ["Institutionskennzeichen", "IK-Nummer", "IK-Nr", "IK"] },
  { field: "additionalRate", labels: ["Kassenindividueller Zusatzbeitragssatz", "Kassenindividueller Zusatzbeitrag", "Zusatzbeitragssatz", "Zusatzbeitrag"] },
  { field: "generalRate", labels: ["Allgemeiner Beitragssatz", "Allgemeiner KV-Beitragssatz"] },
  { field: "insolvencyRate", labels: ["Insolvenzgeldumlage", "Insolvenzgeld-Umlage", "Umlage Insolvenzgeld", "U3"] },
  { field: "u1Rate", labels: ["Umlagesatz U1", "Umlage U1", "U1-Umlagesatz", "U1-Umlage", "U1 Umlagesatz", "U1-Satz", "U1"] },
  { field: "u2Rate", labels: ["Umlagesatz U2", "Umlage U2", "U2-Umlagesatz", "U2-Umlage", "U2 Umlagesatz", "U2-Satz", "U2"] },
  { field: "u1Reimbursement", labels: ["Erstattungssatz U1", "U1-Erstattungssatz", "U1 Erstattungssatz", "Erstattung U1"] },
  { field: "validFrom", labels: ["Gültigkeitsbeginn", "Gültig ab", "Gültig vom", "Wirksam ab", "Gilt ab"] },
  { field: "validTo", labels: ["Gültigkeitsende", "Gültig bis", "Befristet bis"] },
  { field: "note", labels: ["Bemerkung", "Hinweis"] },
  { field: "-", labels: ["Zusatzbeitrag durchschnittlich", "Durchschnittlicher Zusatzbeitragssatz", "Ermäßigter Beitragssatz", "Anschrift", "Telefon", "Internet", "E-Mail", "Datum", "Stand"] },
];

// ---------------------------------------------------------------------------
// Beschriftungen finden
// ---------------------------------------------------------------------------

interface Alias {
  field: string;
  norm: string;
  short: boolean;
  text: string;
}

function aliasList(specs: LabelSpec[]): Alias[] {
  const out: Alias[] = [];
  for (const s of specs) {
    for (const l of s.labels) out.push({ field: s.field, norm: normLabel(l), short: false, text: l });
    for (const l of s.short ?? []) out.push({ field: s.field, norm: normLabel(l), short: true, text: l });
  }
  return out.sort((a, b) => b.norm.length - a.norm.length);
}

/** wie normalizeKey, aber „(n)“ u. Ä. entfallen */
const normLabel = (s: string) => normalizeKey(s.replace(/[*†]/g, ""));

function distance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j]! + 1, cur[j - 1]! + 1, prev[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length]!;
}

interface LabelHit {
  alias: Alias;
  /** Text hinter der Beschriftung in derselben Zelle */
  rest: string;
  colon: boolean;
}

const cleanValue = (s: string) =>
  s.replace(/_{2,}|\.{3,}|…+|-{4,}/g, " ").replace(/^[\s:;=|]+/, "").replace(/[\s|]+$/, "").replace(/\s+/g, " ").trim();

/** Beschriftung am Anfang eines Abschnitts (längste passende zuerst). */
function labelAt(text: string, aliases: Alias[], fuzzy: boolean): LabelHit | null {
  // Umbruchstellen: nach Leerzeichen und Doppelpunkten
  const cuts: number[] = [];
  const re = /\s+|:/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) && cuts.length < 14) cuts.push(m.index);
  cuts.push(text.length);
  // Texterkennung liest „U1“/„U2“ häufig als „Ul“, „UI“ bzw. „UZ“
  const ocrFix = (n: string) => (fuzzy ? n.replace(/(^|satz|umlage|erstattung)u[li](?=$|satz|umlage|erstattung)/, "$1u1").replace(/(^|satz|umlage)uz(?=$|satz|umlage)/, "$1u2") : n);
  const prefixes = [...new Set(cuts)].sort((a, b) => b - a).map((end) => ({ end, norm: ocrFix(normLabel(text.slice(0, end))) }));
  for (const exact of [true, false]) {
    if (!exact && !fuzzy) break;
    for (const p of prefixes) {
      if (!p.norm) continue;
      const alias = exact
        ? aliases.find((a) => a.norm === p.norm)
        : aliases.find((a) => !a.short && a.norm.length >= 8 && distance(a.norm, p.norm, a.norm.length >= 14 ? 2 : 1) <= (a.norm.length >= 14 ? 2 : 1));
      if (!alias) continue;
      let after = text.slice(p.end);
      // Klammerzusätze gehören zur Beschriftung: „Steuerklasse (I–VI):“
      after = after.replace(/^\s*(\([^)]*\)|\*|¹|²)+/, "");
      const colon = /^\s*[:=]/.test(after);
      const rest = cleanValue(after);
      // Allgemeine Wörter nur als eigenständige Beschriftung; „Name des …“ nicht als „Name“ lesen
      if (alias.short && rest && !colon) return null;
      if (!colon && /^(der|des|die|und|oder|\/|,|-)\b/i.test(rest)) return null;
      return { alias, rest, colon };
    }
  }
  return null;
}

// ---------------------------------------------------------------------------
// Kandidaten sammeln
// ---------------------------------------------------------------------------

type How = "inline" | "rechts" | "unten" | "tabelle" | "formular" | "ankreuzen";

interface Candidate {
  field: string;
  raw: string;
  label: string;
  how: How;
  conf: number;
  page: number;
}

const CHECKED_MARK = /[☒☑■✓✔⊠✗✘]|\[\s*[xX✓]\s*\]|\(\s*[xX]\s*\)/;
const ANY_MARK = /([☒☑■✓✔⊠✗✘☐□○◯]|\[\s*[xX✓]?\s*\]|\(\s*[xX]?\s*\))/g;

const overlapsX = (a: { x: number; w: number }, b: { x: number; w: number }) => Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > -8;

function widgetBelongsTo(seg: Segment, fields: FormValue[]): boolean {
  return fields.some((f) => {
    const sameLine = f.y < seg.y + seg.h * 1.2 && f.y + f.h > seg.y - seg.h * 0.2 && f.x + f.w > seg.x && f.x - (seg.x + seg.w) < 260;
    const below = f.y >= seg.y + seg.h * 0.5 && f.y - (seg.y + seg.h) < seg.h * 1.8 && f.x < seg.x + Math.max(seg.w, 60) && f.x + f.w > seg.x - 8;
    return sameLine || below;
  });
}

/** Beschriftung so, wie sie im Dokument steht (für die Anzeige der Fundstelle). */
function documentLabel(text: string, hasValue: boolean, fallback: string): string {
  const head = text.split(":")[0]!.replace(/[\s*†]+$/, "").trim();
  return head && head.length <= 60 && (text.includes(":") || !hasValue) ? head : fallback;
}

const CHOICE_FIELDS = new Set(["employmentType", "payType", "insuranceStatus", "salutation", "denomination", "multipleEmployment"]);

function textCandidates(page: DocumentPage, pageNo: number, lines: Line[], aliases: Alias[]): Candidate[] {
  const out: Candidate[] = [];
  const hits = lines.map((l) => l.segments.map((s) => labelAt(s.text, aliases, page.ocr)));
  for (let li = 0; li < lines.length; li++) {
    const line = lines[li]!;
    for (let si = 0; si < line.segments.length; si++) {
      const hit = hits[li]![si];
      if (!hit || hit.alias.field === "-") continue;
      const seg = line.segments[si]!;
      const field = hit.alias.field;
      if (widgetBelongsTo(seg, page.fields)) continue;
      const label = documentLabel(seg.text, !!hit.rest, hit.alias.text);
      const add = (raw: string, how: How, conf: number) => out.push({ field, raw, label, how, conf: Math.min(conf, seg.conf), page: pageNo });
      const choice = CHOICE_FIELDS.has(field);
      const rest: Segment[] = [];
      for (let k = si + 1; k < line.segments.length && !hits[li]![k]; k++) rest.push(line.segments[k]!);
      if (hit.rest) {
        add(choice ? cleanValue([hit.rest, ...rest.map((r) => r.text)].join("  ")) : hit.rest, "inline", choice ? Math.min(seg.conf, ...rest.map((r) => r.conf)) : seg.conf);
        continue;
      }
      if (rest.length && rest[0]!.x - (seg.x + seg.w) < page.width * 0.6) {
        const raw = cleanValue(choice ? rest.map((r) => r.text).join("  ") : rest[0]!.text);
        if (raw) {
          add(raw, "rechts", choice ? Math.min(...rest.map((r) => r.conf)) : rest[0]!.conf);
          continue;
        }
      }
      // darunter (in Tabellenköpfen mit mehreren Beschriftungen eindeutig)
      const tableHead = hits[li]!.filter((h) => h && !h.rest).length >= 2;
      for (let lj = li + 1; lj < lines.length && lines[lj]!.y - seg.y < seg.h * 3.4; lj++) {
        const below = lines[lj]!;
        if (below.y - seg.y < seg.h * 0.5) continue;
        const idx = below.segments.findIndex((s) => overlapsX(s, { x: seg.x, w: Math.max(seg.w, 70) }));
        if (idx < 0) continue;
        const b = below.segments[idx]!;
        // Gehört der Text zu einer anderen Beschriftung derselben Zeile (davor), nicht übernehmen
        const ownedByOther = idx > 0 && !!hits[lj]![idx - 1] && !hits[lj]![idx - 1]!.rest && b.x - (below.segments[idx - 1]!.x + below.segments[idx - 1]!.w) < 200;
        if (!hits[lj]![idx] && !ownedByOther) {
          const parts = choice ? below.segments.filter((_, k) => k >= idx && !hits[lj]![k]) : [b];
          const raw = cleanValue(parts.map((r) => r.text).join("  "));
          if (raw) add(raw, tableHead ? "tabelle" : "unten", Math.min(...parts.map((r) => r.conf)));
        }
        break;
      }
    }
  }
  return out;
}

/** Ordnet ein Wort (Auswahloption) dem Feld zu, zu dem es gehört. */
function optionField(option: string): { field: string; raw: string } | null {
  const k = normalizeKey(option);
  if (!k) return null;
  if (parseEmploymentType(option).ok && !/^(ja|nein)$/.test(k)) return { field: "employmentType", raw: option };
  if (/^(gesetzlich|privat|freiwillig|familienversichert|pflichtversichert)/.test(k)) return { field: "insuranceStatus", raw: option };
  if (/^(herr|frau|divers)$/.test(k)) return { field: "salutation", raw: option };
  if (/^(stundenlohn|monatsgehalt|gehalt|festgehalt)$/.test(k)) return { field: "payType", raw: option };
  if (/^(evangelisch|katholisch|roemischkatholisch|konfessionslos|keine|ev|rk)$/.test(k)) return { field: "denomination", raw: option };
  return null;
}

function formCandidates(page: DocumentPage, pageNo: number, lines: Line[], aliases: Alias[]): Candidate[] {
  const out: Candidate[] = [];
  const labelSegments = lines.flatMap((l) => l.segments.map((s) => ({ seg: s, hit: labelAt(s.text, aliases, false) }))).filter((x) => x.hit);
  const fieldFromName = (name: string): Alias | undefined => {
    const last = name.split(".").pop() ?? name;
    // Feldnamen der eigenen Fragebogen-Vorlage entsprechen den Feldern des Imports
    const direct = aliases.find((a) => a.field !== "-" && a.field === last);
    if (direct) return direct;
    const n = normLabel(last.replace(/^(txt|tf|feld|text|cb|chk|check)[_\- ]+/i, "").replace(/[_\-]?\d+$/, "").replace(/_/g, " "));
    return n ? aliases.find((a) => a.norm === n) : undefined;
  };
  const nearestLabel = (f: FormValue): { alias: Alias; text: string } | undefined => {
    let best: { alias: Alias; text: string; score: number } | undefined;
    for (const { seg, hit } of labelSegments) {
      const dy = seg.y + seg.h / 2 - (f.y + f.h / 2);
      const left = Math.abs(dy) <= Math.max(f.h, seg.h) * 0.7 && seg.x < f.x && f.x - (seg.x + seg.w) < 260;
      const above = seg.y + seg.h <= f.y + 4 && f.y - (seg.y + seg.h) < seg.h * 2.2 && overlapsX(seg, f) && seg.x < f.x + f.w * 0.6;
      if (!left && !above) continue;
      const score = left ? Math.max(0, f.x - (seg.x + seg.w)) : 40 + (f.y - (seg.y + seg.h)) * 4 + Math.abs(seg.x - f.x);
      if (!best || score < best.score) best = { alias: hit!.alias, text: documentLabel(seg.text, !!hit!.rest, hit!.alias.text), score };
    }
    return best;
  };
  const push = (field: string, raw: string, label: string, how: How) => {
    if (field !== "-" && raw) out.push({ field, raw: cleanValue(raw), label, how, conf: 100, page: pageNo });
  };
  for (const f of page.fields) {
    if (f.kind === "text" || f.kind === "choice") {
      if (!f.value) continue;
      const near = nearestLabel(f);
      const alias = fieldFromName(f.name) ?? (f.title ? fieldFromName(f.title) : undefined) ?? near?.alias;
      if (alias) push(alias.field, f.value, near && near.alias.field === alias.field ? near.text : `Formularfeld „${f.title || f.name}“`, "formular");
    } else if (f.checked) {
      // Beschriftung der Option: Text rechts neben dem Kästchen
      const right = lines
        .flatMap((l) => l.segments)
        .filter((s) => Math.abs(s.y + s.h / 2 - (f.y + f.h / 2)) <= Math.max(s.h, f.h) * 0.7 && s.x >= f.x + f.w - 4 && s.x - (f.x + f.w) < 40)
        .sort((a, b) => a.x - b.x)[0];
      const option = right?.text ?? f.value;
      const byName = fieldFromName(f.name) ?? (f.title ? fieldFromName(f.title) : undefined);
      if (byName && CHOICE_FIELDS.has(byName.field)) push(byName.field, /^(yes|on|ja|1|true)$/i.test(option) && !right ? "ja" : option, byName.text, "ankreuzen");
      else {
        const o = optionField(option);
        if (o) push(o.field, o.raw, f.name, "ankreuzen");
        else if (/^(ja|nein)$/i.test(option)) {
          const g = nearestLabel(f);
          if (g) push(g.alias.field, option, g.text, "ankreuzen");
        }
      }
    }
  }
  // Angekreuzte Optionen ohne eigene Gruppen-Beschriftung („☒ Teilzeit“ in einer Liste)
  for (const line of lines) {
    for (const seg of line.segments) {
      if (!CHECKED_MARK.test(seg.text)) continue;
      const parts = seg.text.split(ANY_MARK).map((p) => p.trim());
      parts.forEach((p, i) => {
        if (i === 0 || !CHECKED_MARK.test(parts[i - 1] ?? "")) return;
        const o = optionField(p.split(/\s{2,}|,|;|\//)[0] ?? p);
        if (o && o.field !== "denomination") out.push({ field: o.field, raw: o.raw, label: "Ankreuzfeld", how: "ankreuzen", conf: seg.conf, page: pageNo });
      });
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Werte prüfen
// ---------------------------------------------------------------------------

type Value = { ok: true; value: string; reason?: string } | { ok: false; reason: string };
const good = (value: string, reason?: string): Value => ({ ok: true, value, reason });
const bad = (reason: string): Value => ({ ok: false, reason });

const column = (id: string) => EMPLOYEE_CSV_COLUMNS.find((c) => c.id === id);

/** Bei Ankreuzlisten: die angekreuzte Option; mehrere Möglichkeiten ohne Kreuz sind unklar. */
function chosenOption(raw: string, classify: (s: string) => string | null): { text: string } | { error: string } {
  const parts = raw.split(ANY_MARK).map((p) => p.trim()).filter((p) => p !== "");
  const marks = parts.some((p) => new RegExp(`^${ANY_MARK.source}$`).test(p));
  if (marks) {
    const chosen: string[] = [];
    parts.forEach((p, i) => {
      if (CHECKED_MARK.test(p) && parts[i + 1] && !new RegExp(`^${ANY_MARK.source}$`).test(parts[i + 1]!)) chosen.push(parts[i + 1]!);
    });
    if (chosen.length === 1) return { text: chosen[0]! };
    return { error: chosen.length ? "mehrere Optionen angekreuzt" : "keine Option erkennbar angekreuzt" };
  }
  const options = new Set(raw.split(/\/|\||,|;|\s{2,}|\boder\b/).map((s) => classify(s.trim())).filter(Boolean));
  if (options.size > 1) return { error: "mehrere Auswahlmöglichkeiten, keine erkennbar gewählt" };
  return { text: raw };
}

function money(raw: string): string {
  return raw.replace(/\b(brutto|netto|euro|eur|monatlich|mtl\.?|pro\s+(monat|stunde|std\.?)|je\s+(stunde|monat)|\/\s*(monat|std\.?|stunde|h)|std\.?|stunde)\b/gi, " ").replace(/€/g, " ").replace(/,-{1,2}|,–/g, ",00").replace(/\s+/g, " ").trim().replace(/[.\s]+$/, "");
}

export function normalizeEmployeeValue(field: string, raw: string): Value {
  const r = raw.trim();
  switch (field) {
    case "firstName":
    case "lastName":
    case "city": {
      if (/\d/.test(r) || r.length > 80 || /[:=]/.test(r)) return bad("sieht nicht wie ein Name aus");
      return good(r);
    }
    case "accountHolder":
    case "bankName":
    case "jobTitle":
    case "department":
    case "costCenter":
    case "street":
    case "insurer": {
      if (r.length > 100 || /[☒☐]/.test(r)) return bad("Text ist nicht eindeutig lesbar");
      if (field === "insurer" && /^(gesetzlich|privat)$/i.test(r)) return bad("Name der Krankenkasse fehlt (nur „gesetzlich/privat“ angegeben)");
      return good(r);
    }
    case "personnelNumber":
      return /^[A-Za-z0-9-]{1,20}$/.test(r) ? good(r) : bad("keine gültige Personalnummer");
    case "email":
      return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(r) ? good(r) : bad("keine gültige E-Mail-Adresse");
    case "phone":
      return /^[+\d][\d\s\-/()]{4,30}$/.test(r) ? good(r) : bad("keine gültige Telefonnummer");
    case "birthDate":
    case "entryDate":
    case "exitDate": {
      if (field === "exitDate" && /^(unbefristet|nein|-+|kein)/i.test(r)) return bad("kein Austrittsdatum (unbefristet)");
      const t = r.replace(/\s*\.\s*/g, ".").replace(/\s+/g, " ").split(" ").find((p) => /\d/.test(p)) ?? r;
      const p = parseGermanDate(t);
      if (!p.ok) return bad("kein gültiges Datum (TT.MM.JJJJ)");
      const [y, m, d] = p.value.split("-");
      return good(`${d}.${m}.${y}`, p.note);
    }
    case "zip": {
      const z = r.replace(/\s+/g, "").replace(/^D-/i, "");
      return /^\d{5}$/.test(z) ? good(z) : bad("PLZ hat nicht 5 Ziffern");
    }
    case "taxId": {
      const t = r.replace(/[\s./-]/g, "");
      return isValidTaxId(t) ? good(t) : bad("Prüfziffer bzw. Format stimmt nicht (11 Ziffern)");
    }
    case "svNumber": {
      const t = r.replace(/[\s./-]/g, "").toUpperCase();
      return isValidSvNumber(t) ? good(t) : bad("Prüfziffer bzw. Format stimmt nicht (12 Stellen)");
    }
    case "iban": {
      const t = r.replace(/\s+/g, "").toUpperCase();
      return isValidIban(t) ? good(t) : bad("Prüfsumme der IBAN stimmt nicht");
    }
    case "bic": {
      const t = r.replace(/\s+/g, "").toUpperCase();
      return isValidBic(t) ? good(t) : bad("keine gültige BIC");
    }
    case "insurerBnr": {
      const t = r.replace(/\s+/g, "");
      return /^\d{8}$/.test(t) ? good(t) : bad("Betriebsnummer hat nicht 8 Ziffern");
    }
    case "salutation": {
      const c = chosenOption(r, (s) => (/^(herr|frau|divers)$/i.test(s) ? s.toLowerCase() : null));
      if ("error" in c) return bad(c.error);
      const p = column("salutation")!.parse(c.text);
      return p.ok ? good(String(p.value)) : bad("unbekannte Anrede");
    }
    case "employmentType": {
      const classify = (s: string) => {
        const p = s ? parseEmploymentType(s) : null;
        return p?.ok ? p.value : null;
      };
      const c = chosenOption(r, classify);
      if ("error" in c) return bad(c.error);
      const p = parseEmploymentType(c.text);
      return p.ok ? good(column("employmentType")!.format({ employment: { employmentType: p.value } } as never, {} as never)) : bad("unbekannte Beschäftigungsart");
    }
    case "payType": {
      const c = chosenOption(r, (s) => (/stunde/i.test(s) ? "h" : /gehalt|monat/i.test(s) ? "m" : null));
      if ("error" in c) return bad(c.error);
      const p = column("payType")!.parse(c.text);
      return p.ok ? good(p.value === "HOURLY" ? "Stundenlohn" : "Monatsgehalt") : bad("unbekannte Vergütungsart");
    }
    case "monthlySalary":
    case "hourlyWage":
    case "monthlyAllowance": {
      if (field === "monthlySalary" && /stunde|std\b|\/\s*h\b/i.test(r)) return bad("Angabe ist ein Stundensatz, kein Monatsgehalt");
      if (field === "hourlyWage" && /monat|jahr/i.test(r)) return bad("Angabe ist kein Stundensatz");
      if (/jahr|p\.?\s?a\./i.test(r)) return bad("Jahresbetrag – bitte den Monatsbetrag eintragen");
      const n = parseGermanNumber(money(r));
      if (n === undefined || !Number.isFinite(n) || n < 0 || n > (field === "hourlyWage" ? 1000 : 1_000_000)) return bad("kein gültiger Betrag");
      return good(n.toFixed(2).replace(".", ","));
    }
    case "weeklyHours": {
      if (/monat|tag\b|täglich/i.test(r)) return bad("keine Wochenarbeitszeit");
      const m = /^\s*(\d{1,2}(?:[.,]\d{1,2})?)\s*(h\b|std\.?|stunden)?/i.exec(r);
      const n = m ? parseGermanNumber(m[1]!) : undefined;
      if (n === undefined || !Number.isFinite(n) || n <= 0 || n > 80 || /^\d{1,2}[.,]?\d*\s*[-–]\s*\d/.test(r)) return bad("keine eindeutige Stundenzahl");
      return good(String(n).replace(".", ","));
    }
    case "vacationDays":
    case "childAllowances":
    case "children":
    case "childrenUnder25":
    case "factor": {
      if (/^(keine?|-+)$/i.test(r) && field !== "factor") return good("0");
      const m = /^\s*(\d{1,3}(?:[.,]\d{1,3})?)\s*(tage?|arbeitstage|werktage|kinder|kind)?\s*$/i.exec(r);
      if (!m) return bad("keine eindeutige Zahl");
      const p = column(field)!.parse(m[1]!);
      return p.ok ? good(String(p.value).replace(".", ",")) : bad("Zahl außerhalb des erlaubten Bereichs");
    }
    case "taxClass": {
      const t = r.replace(/^(steuerklasse|stkl\.?|klasse)\s*/i, "").trim();
      const p = column("taxClass")!.parse(t);
      return p.ok ? good(String(p.value)) : bad("Steuerklasse nicht eindeutig (1–6)");
    }
    case "denomination": {
      const c = chosenOption(r, (s) => {
        const p = s ? column("denomination")!.parse(s) : null;
        return p?.ok ? String(p.value) : null;
      });
      if ("error" in c) return bad(c.error);
      const p = column("denomination")!.parse(c.text);
      return p.ok ? good(p.value === "--" ? "keine" : String(p.value)) : bad("Konfession nicht erkannt");
    }
    case "federalState": {
      const p = column("federalState")!.parse(r);
      return p.ok ? good(String(p.value)) : bad("Bundesland nicht erkannt");
    }
    case "multipleEmployment": {
      const c = chosenOption(r, (s) => (/^(ja|nein)$/i.test(s) ? s.toLowerCase() : null));
      if ("error" in c) return bad(c.error);
      const k = c.text.trim().toLowerCase();
      return /^(ja|j)\b/.test(k) ? good("ja") : /^(nein|keine)\b/.test(k) ? good("nein") : bad("bitte ja oder nein");
    }
    case "insuranceStatus": {
      const c = chosenOption(r, (s) => (/^(gesetzlich|pflicht)/i.test(s) ? "g" : /^privat/i.test(s) ? "p" : /^freiwillig/i.test(s) ? "f" : /^familien/i.test(s) ? "fam" : null));
      if ("error" in c) return bad(c.error);
      const t = c.text.trim();
      if (/^privat/i.test(t)) return good("privat");
      if (/^freiwillig/i.test(t)) return good("freiwillig");
      if (/^familien/i.test(t)) return good("familienversichert");
      if (/^(gesetzlich|pflicht)/i.test(t)) return good("gesetzlich");
      return bad("Versicherungsstatus nicht erkannt");
    }
    default:
      return good(r);
  }
}

const CHECKSUM_FIELDS = new Set(["taxId", "svNumber", "iban"]);
const FREE_TEXT = new Set(["firstName", "lastName", "city", "street", "accountHolder", "bankName", "jobTitle", "department", "insurer", "name", "note"]);

/** Bewertet alle Kandidaten eines Feldes. */
function decide(field: string, list: Candidate[], normalize: (field: string, raw: string) => Value, ocr: boolean): Recognized | null {
  // Formularfelder und Ankreuzfelder sind verlässlicher als Textfunde
  const strong = list.filter((c) => c.how === "formular" || c.how === "ankreuzen");
  const use = strong.length ? strong : list;
  const results = use.map((c) => ({ c, v: normalize(field, c.raw) }));
  // Unbrauchbarer Text unter einer leeren Beschriftung (z. B. nächste Überschrift) ist kein Fund
  if (results.every((x) => !x.v.ok && x.c.how === "unten")) return null;
  const valid = results.filter((x) => x.v.ok) as { c: Candidate; v: Extract<Value, { ok: true }> }[];
  const source = (c: Candidate) => `${c.label}: ${c.raw}`;
  if (!valid.length) {
    const first = results[0]!;
    return { value: first.c.raw, state: "ungueltig", source: source(first.c), reason: (first.v as { reason: string }).reason };
  }
  const distinct = [...new Set(valid.map((x) => x.v.value))];
  const best = valid[0]!;
  if (distinct.length > 1) {
    return { value: best.v.value, state: "pruefen", source: valid.map((x) => source(x.c)).join(" | "), reason: `unterschiedliche Angaben gefunden (${distinct.join(" / ")})` };
  }
  const reasons: string[] = [];
  const conf = Math.max(...valid.map((x) => x.c.conf));
  if (ocr && conf < (CHECKSUM_FIELDS.has(field) ? 65 : 82)) reasons.push("Texterkennung unsicher – bitte mit dem Original vergleichen");
  if (ocr && (field === "multipleEmployment" || best.c.how === "ankreuzen")) reasons.push("Ankreuzfeld in einem Scan – bitte prüfen");
  if (valid.every((x) => x.c.how === "unten") && FREE_TEXT.has(field)) reasons.push("Wert stand unter der Beschriftung");
  if (best.v.reason) reasons.push(best.v.reason);
  return { value: best.v.value, state: reasons.length ? "pruefen" : "sicher", source: source(best.c), reason: reasons.join("; ") || undefined };
}

function group(candidates: Candidate[]): Map<string, Candidate[]> {
  const map = new Map<string, Candidate[]>();
  for (const c of candidates) map.set(c.field, [...(map.get(c.field) ?? []), c]);
  return map;
}

function collect(doc: DocumentContent, specs: LabelSpec[]): { candidates: Candidate[]; text: string } {
  const aliases = aliasList(specs);
  const candidates: Candidate[] = [];
  let text = "";
  doc.pages.forEach((page, i) => {
    const lines = toLines(page.runs);
    candidates.push(...formCandidates(page, i, lines, aliases), ...textCandidates(page, i, lines, aliases));
    text += lines.map((l) => l.segments.map((s) => s.text).join("   ")).join("\n") + "\n";
    text += page.fields.map((f) => f.value).join("\n") + "\n";
  });
  return { candidates, text };
}

// ---------------------------------------------------------------------------
// Mitarbeiter-Fragebogen
// ---------------------------------------------------------------------------

/** Zusammengesetzte Angaben (Name, Anschrift, Vergütung …) auf die Einzelfelder verteilen. */
function expandComposites(c: Candidate): Candidate[] {
  const with_ = (field: string, raw: string, extra: Partial<Candidate> = {}) => ({ ...c, field, raw: raw.trim(), ...extra });
  switch (c.field) {
    case "nameLastFirst": {
      const [last, ...first] = c.raw.split(/\s*,\s*/);
      if (first.length) return [with_("lastName", last!), with_("firstName", first.join(" "))];
      const words = c.raw.split(/\s+/);
      return words.length === 2 ? [with_("lastName", words[0]!, { conf: 50 }), with_("firstName", words[1]!, { conf: 50 })] : [with_("lastName", c.raw, { conf: 50 })];
    }
    case "nameFirstLast": {
      if (c.raw.includes(",")) {
        const [last, ...first] = c.raw.split(/\s*,\s*/);
        return [with_("lastName", last!, { conf: 50 }), with_("firstName", first.join(" "), { conf: 50 })];
      }
      const words = c.raw.split(/\s+/);
      if (words.length < 2) return [];
      const conf = words.length === 2 ? c.conf : 50;
      return [with_("firstName", words.slice(0, -1).join(" "), { conf }), with_("lastName", words[words.length - 1]!, { conf })];
    }
    case "zipCity": {
      const m = /^(?:D[-\s])?(\d{5})[\s,]+(.+)$/i.exec(c.raw);
      return m ? [with_("zip", m[1]!), with_("city", m[2]!)] : [with_("city", c.raw, { conf: 50 })];
    }
    case "address": {
      const m = /^(.*?\d+\s*[a-zA-Z]?)\s*[,;]\s*(?:D[-\s])?(\d{5})\s+(.+)$/.exec(c.raw);
      if (m) return [with_("street", m[1]!), with_("zip", m[2]!), with_("city", m[3]!)];
      const z = /^(?:D[-\s])?(\d{5})\s+(.+)$/.exec(c.raw);
      if (z) return [with_("zip", z[1]!), with_("city", z[2]!)];
      return /\d/.test(c.raw) ? [with_("street", c.raw, { conf: 50 })] : [];
    }
    case "pay": {
      if (/stunde|std\b|\/\s*h\b/i.test(c.raw)) return [with_("hourlyWage", c.raw)];
      if (/monat|mtl|gehalt/i.test(c.raw)) return [with_("monthlySalary", c.raw)];
      const n = parseGermanNumber(money(c.raw));
      if (n !== undefined && Number.isFinite(n)) return [with_(n >= 200 ? "monthlySalary" : "hourlyWage", c.raw, { conf: 50 })];
      return [];
    }
    default:
      return [c];
  }
}

export function recognizeEmployee(doc: DocumentContent): Recognition {
  const { candidates, text } = collect(doc, EMPLOYEE_LABELS);
  const expanded = candidates.flatMap(expandComposites);
  // Niedrige Sicherheit aus zusammengesetzten Angaben gilt auch bei digitalem Text als „prüfen“
  const map = group(expanded);
  const record: RecognizedRecord = {};
  for (const [field, list] of map) {
    const r = decide(field, list, normalizeEmployeeValue, doc.ocrUsed);
    if (!r) continue;
    if (r.state === "sicher" && list.every((c) => c.conf <= 50)) {
      r.state = "pruefen";
      r.reason = "aus zusammengesetzter Angabe abgeleitet";
    }
    record[field] = r;
  }
  // „Name“ ohne Vornamen-Feld, aber mit mehreren Wörtern: könnte der volle Name sein
  if (record.lastName?.state === "sicher" && !record.firstName && /\s/.test(record.lastName.value)) {
    record.lastName = { ...record.lastName, state: "pruefen", reason: "enthält möglicherweise auch den Vornamen" };
  }

  applyInsuranceStatus(record);

  // Kennzeichen ohne Beschriftung: nur als Vorschlag
  const loose = (field: string, pattern: RegExp, valid: (s: string) => boolean, label: string) => {
    if (record[field]) return;
    const hits = [...new Set([...text.matchAll(pattern)].map((m) => m[0].replace(/\s+/g, "").toUpperCase()).filter(valid))];
    if (hits.length === 1) record[field] = { value: hits[0]!, state: "pruefen", source: `${label} im Text gefunden`, reason: "ohne eindeutige Beschriftung – bitte prüfen, ob die Angabe zu diesem Mitarbeiter gehört" };
  };
  loose("iban", /\bDE\d{2}(?: ?\d{4}){4} ?\d{2}\b/g, isValidIban, "IBAN");
  loose("svNumber", /\b\d{2} ?\d{6} ?[A-Z] ?\d{3}\b/g, isValidSvNumber, "Versicherungsnummer");
  loose("taxId", /\b\d{2} ?\d{3} ?\d{3} ?\d{3}\b/g, isValidTaxId, "Steuer-ID");

  const notes = [...doc.notes];
  const several = (pattern: RegExp, valid: (s: string) => boolean) => new Set([...text.matchAll(pattern)].map((m) => m[0].replace(/\s+/g, "").toUpperCase()).filter(valid)).size > 1;
  if (several(/\b\d{2} ?\d{3} ?\d{3} ?\d{3}\b/g, isValidTaxId) || several(/\b\d{2} ?\d{6} ?[A-Z] ?\d{3}\b/g, isValidSvNumber)) {
    notes.push("Das Dokument enthält mehrere Steuer-IDs oder Versicherungsnummern – möglicherweise mehrere Personen. Bitte je Person eine Datei hochladen und die Werte genau prüfen.");
  }
  delete record.nameLastFirst;
  delete record.nameFirstLast;
  return { records: Object.keys(record).length ? [record] : [], notes };
}

/** Versicherungsstatus → Krankenkasse bzw. Beitragsgruppe. */
function applyInsuranceStatus(record: RecognizedRecord): void {
  const status = record.insuranceStatus;
  delete record.insuranceStatus;
  if (!status || status.state === "ungueltig") {
    if (status) record.bgrs = { value: "", state: "ungueltig", source: status.source, reason: `Versicherungsstatus: ${status.reason}` };
    return;
  }
  if (status.value === "privat") {
    record.insurer = { value: "privat", state: status.state, source: status.source, reason: "privat versichert – PKV-Beiträge bitte ergänzen" };
    record.bgrs = { value: "0110", state: status.state, source: status.source, reason: status.reason };
  } else if (status.value === "freiwillig") {
    record.bgrs = { value: "9111", state: "pruefen", source: status.source, reason: "freiwillig versichert – Beitragsgruppe bitte prüfen (Firmen- oder Selbstzahler)" };
  } else if (status.value === "familienversichert") {
    record.bgrs = { value: "", state: "ungueltig", source: status.source, reason: "familienversichert – Beitragsgruppe bitte nach der Beschäftigungsart festlegen" };
  }
}

// ---------------------------------------------------------------------------
// Krankenkassen
// ---------------------------------------------------------------------------

export function normalizeInsurerValue(field: string, raw: string): Value {
  const r = raw.trim();
  switch (field) {
    case "name": {
      if (r.length > 120 || r.length < 2) return bad("kein gültiger Name");
      return good(r);
    }
    case "betriebsnummer": {
      const t = r.replace(/\s+/g, "");
      return /^\d{8}$/.test(t) ? good(t) : bad("Betriebsnummer hat nicht 8 Ziffern");
    }
    case "ik": {
      const t = r.replace(/\s+/g, "");
      return /^\d{9}$/.test(t) ? good(t) : bad("Institutionskennzeichen hat nicht 9 Ziffern");
    }
    case "additionalRate":
    case "u1Rate":
    case "u2Rate":
    case "generalRate":
    case "insolvencyRate":
    case "u1Reimbursement": {
      const m = /^\s*(?:beträgt\s*)?(\d{1,3}(?:[.,]\d{1,3})?)\s*(%|v\.?\s?h\.?|prozent)?\s*$/i.exec(r);
      if (!m) return bad("kein eindeutiger Prozentsatz");
      const n = parseGermanNumber(m[1]!.replace(".", ","))!;
      const max = field === "u1Reimbursement" ? 100 : field === "generalRate" ? 25 : 10;
      if (!Number.isFinite(n) || n < 0 || n > max) return bad(`außerhalb von 0–${max} %`);
      return good(String(n).replace(".", ","));
    }
    case "validFrom":
    case "validTo": {
      if (field === "validTo" && /^(unbefristet|-+|offen)/i.test(r)) return bad("ohne Enddatum");
      const p = parseGermanDate(r.replace(/\s*\.\s*/g, ".").split(" ").find((x) => /\d/.test(x)) ?? r);
      if (!p.ok) return bad("kein gültiges Datum");
      const [y, m, d] = p.value.split("-");
      return good(`${d}.${m}.${y}`, p.note);
    }
    default:
      return good(r.slice(0, 500));
  }
}

const isNameWord = /(kasse\b|\baok\b|\bbkk\b|\bikk\b|\bknappschaft\b)/i;

/** Tabelle mit mehreren Kassen: Kopfzeile mit mindestens drei bekannten Spalten. */
function insurerTable(doc: DocumentContent): RecognizedRecord[] {
  const aliases = aliasList([...INSURER_LABELS, { field: "name", labels: ["Krankenkassenname", "Name"] }]);
  const records: RecognizedRecord[] = [];
  for (const page of doc.pages) {
    const lines = toLines(page.runs);
    for (let h = 0; h < lines.length; h++) {
      const head = lines[h]!.segments.map((s) => ({ s, hit: labelAt(s.text, aliases, page.ocr) })).filter((x) => x.hit && !x.hit.rest && x.hit.alias.field !== "-");
      const fields = new Set(head.map((x) => x.hit!.alias.field));
      if (fields.size < 3 || !fields.has("name")) continue;
      const columns = lines[h]!.segments.map((seg) => {
        const known = head.find((x) => x.s === seg);
        return { field: known?.hit!.alias.field ?? "-", center: seg.x + seg.w / 2, x: seg.x, label: known?.hit!.alias.text ?? seg.text };
      });
      let lastY = lines[h]!.y;
      for (let i = h + 1; i < lines.length; i++) {
        const line = lines[i]!;
        if (line.y - lastY > lines[h]!.h * 5) break;
        const cells = new Map<string, Candidate>();
        for (const s of line.segments) {
          const center = s.x + s.w / 2;
          // linksbündige Texte über den Anfang, Zahlen über die Mitte zuordnen
          const col = columns.reduce((best, c) => (Math.min(Math.abs(c.x - s.x), Math.abs(c.center - center)) < Math.min(Math.abs(best.x - s.x), Math.abs(best.center - center)) ? c : best));
          if (col.field === "-" || Math.min(Math.abs(col.x - s.x), Math.abs(col.center - center)) > 60) continue;
          const prev = cells.get(col.field);
          cells.set(col.field, { field: col.field, raw: prev ? `${prev.raw} ${s.text}` : s.text, label: col.label, how: "rechts", conf: Math.min(s.conf, prev?.conf ?? 100), page: 0 });
        }
        if (!cells.has("name") || cells.size < 2) continue;
        lastY = line.y;
        const record: RecognizedRecord = {};
        for (const [field, c] of cells) {
          const r = decide(field, [c], normalizeInsurerValue, page.ocr);
          if (r) record[field] = r;
        }
        records.push(record);
      }
      if (records.length) break;
    }
  }
  return records;
}

export function recognizeInsurers(doc: DocumentContent): Recognition {
  const notes = [...doc.notes];
  const table = insurerTable(doc);
  if (table.length) return { records: table, notes };

  const { candidates, text } = collect(doc, INSURER_LABELS);
  const record: RecognizedRecord = {};
  for (const [field, list] of group(candidates)) {
    const r = decide(field, list, normalizeInsurerValue, doc.ocrUsed);
    if (r) record[field] = r;
  }

  // Angaben aus Fließtext („Der Zusatzbeitrag beträgt ab dem 01.01.2027 2,9 %“) – nur als Vorschlag
  const fromText = (field: string, pattern: RegExp) => {
    if (record[field] && record[field]!.state !== "ungueltig") return;
    const hits = [...text.matchAll(pattern)];
    const values = [...new Set(hits.map((m) => m[1]!))];
    if (!values.length) return;
    const v = normalizeInsurerValue(field, values[0]!);
    if (v.ok) record[field] = { value: v.value, state: "pruefen", source: hits[0]![0].replace(/\s+/g, " ").slice(0, 120), reason: values.length > 1 ? `mehrere Werte im Text (${values.join(" / ")})` : "aus einem Fließtext gelesen" };
  };
  fromText("additionalRate", /zusatzbeitrag(?:ssatz)?[^\n%]{0,90}?(\d{1,2},\d{1,2})\s*(?:%|prozent)/gi);
  fromText("u1Rate", /\bU\s?1\b[^\n%]{0,60}?(\d{1,2},\d{1,2})\s*(?:%|prozent)/gi);
  fromText("u2Rate", /\bU\s?2\b[^\n%]{0,60}?(\d{1,2},\d{1,2})\s*(?:%|prozent)/gi);
  fromText("insolvencyRate", /insolvenzgeld[^\n%]{0,60}?(\d{1,2},\d{1,2})\s*(?:%|prozent)/gi);
  fromText("validFrom", /(?:\bab(?: dem)?|gültig ab|zum)\s+(\d{1,2}\.\s?\d{1,2}\.\s?\d{4})/gi);

  if (!record.name) {
    const line = text.split("\n").map((l) => l.split("   ")[0]!.trim()).find((l) => isNameWord.test(l) && l.length <= 60 && !/[:%]|\d{5}/.test(l));
    if (line) record.name = { value: line, state: "pruefen", source: `Überschrift: ${line}`, reason: "ohne Beschriftung erkannt" };
  }
  const meaningful = Object.keys(record).filter((k) => k !== "note" && k !== "validFrom");
  return { records: meaningful.length ? [record] : [], notes };
}

/** Errät, ob ein Dokument Mitarbeiter- oder Krankenkassendaten enthält. */
export function detectKind(doc: DocumentContent): "EMPLOYEES" | "INSURERS" | null {
  const insurer = recognizeInsurers(doc).records;
  if (insurer.length > 1) return "INSURERS";
  const employee = recognizeEmployee(doc).records[0] ?? {};
  const e = Object.keys(employee).filter((f) => !["insurer", "insurerBnr", "street", "zip", "city", "bgrs"].includes(f)).length;
  const i = Object.keys(insurer[0] ?? {}).filter((f) => !["validFrom", "validTo", "note", "name"].includes(f)).length;
  if (e === 0 && i === 0) return null;
  return e >= i ? "EMPLOYEES" : "INSURERS";
}
