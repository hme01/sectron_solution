/**
 * PDF-Lohnabrechnung „Abrechnung der Brutto-Netto-Bezüge“ (DIN A4, eine Seite, schwarz/weiß).
 *
 * Aufbau (von oben nach unten):
 *   Titel + Abrechnungsmonat · Kopfraster (Stamm-, SV- und Steuerdaten) · SV-/Steuertage mit
 *   Beitragsgruppen · Urlaub · Absender + Anschrift (Fensterkuvert DIN 5008 Form B) · Lohnarten ·
 *   Gesamtbrutto · Steuer/Sozialversicherung mit Jahressummen (Σ) · Nettoentgelt ·
 *   Aufgelaufene Jahreswerte · Netto-Be-/Abzüge · Bankverbindung · Auszahlungsbetrag · Fußnoten.
 *
 * Erzeugt ausschließlich aus den gespeicherten Momentaufnahmen der Abrechnung (Ergebnis,
 * Stamm- und Firmendaten) – dadurch reproduzierbar. Koordinaten in pt, Ursprung oben links.
 * Bewusst ohne Markenfarben: die Abrechnung bleibt neutral schwarz/weiß.
 */
import PDFDocument from "pdfkit";
import { decryptString } from "@/lib/crypto";
import type { PayrollResult, ResultLine } from "@/lib/payroll/engine/types";
import { payslipCumulative, type PayslipCumulative } from "@/lib/payroll/cumulative";
import { readDocumentForPdf } from "./logo";

export interface PayslipPdfInput {
  payslip: { id: string; year: number; month: number; version: number; correctionReason?: string | null; finalizedAt: Date | null };
  result: PayrollResult;
  master: {
    employee: {
      personnelNumber: string; salutation?: string | null; firstName: string; lastName: string; birthDate: string;
      street: string | null; zip: string | null; city: string | null; entryDate: string; exitDate: string | null;
      department?: string | null; costCenter?: string | null;
    };
    employment: { employmentType: string; payType: string; hourlyWage: number | null; monthlySalary: number | null; weeklyHours: number | null };
    tax: { taxIdEnc: string | null; taxClass: number; factor: number | null; childAllowances: number; denomination: string; monthlyAllowance: number; monthlyAddition?: number; minijobFlatTax: boolean };
    sv: { svNumberEnc: string | null; healthInsurerName: string | null; kvAdditionalRate: number; personGroup: string; kvKey: string; rvKey: string; avKey: string; pvKey: string; multipleEmployment?: boolean };
    bank: { accountHolder: string | null; ibanEnc: string | null; bic: string | null; bankName: string | null };
  };
  company: { name: string; legalForm?: string | null; street: string | null; zip: string | null; city: string | null; betriebsnummer?: string | null; logoDocumentId?: string | null };
  /** Urlaubsstand zum Monatsende (aus der Urlaubsverwaltung) */
  vacation?: { carryOver: number; entitlement: number; takenInMonth: number; remaining: number } | null;
  /** Kumulierte SV-/Steuertage und AN-Beiträge je Zweig (inkl. Abrechnungsmonat) */
  cumulative?: PayslipCumulative | null;
  draft?: boolean;
}

/** Name der Software in der Fußzeile */
export const PAYSLIP_SOFTWARE = "Sectron Lohn";

const MONTHS = ["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Dezember"];

const de = (v: number, digits = 2) => v.toLocaleString("de-DE", { minimumFractionDigits: digits, maximumFractionDigits: digits });
const eur = (v: number | null | undefined) => `${de(v ?? 0)} EUR`;
const qty = (v: number | null | undefined) =>
  v === null || v === undefined ? "" : v.toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 4 });
const pct = (v: number) => `${de(v)}%`;
const dmy = (iso: string | null | undefined) => (iso ? `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}` : "");
const yesNo = (b: boolean | undefined) => (b ? "ja" : "nein");

// ------------------------------------------------------------------ Layout (pt)
const RULE = "#8c8c8c";
const INK = "#000000";
const XL = 35.1;
const XR = 565.2;
/** Kopfraster */
const HEAD_X = [35.1, 123.9, 212.6, 301.4, 437.5, 565.2] as const;
const HEAD_Y = 48.8;
const RH = 14.15;
const hy = (row: number) => HEAD_Y + row * RH;
/** SV-Tage-Tabelle: Beschriftung | KV | RV | AV | PV | St.-Tage */
const DAYS_X = [301.4, 352.6, 380.9, 409.2, 437.5, 465.8, 515.5] as const;
/** Lohnarten-Tabelle */
const LA_X = [35.1, 60.5, 301.4, 352.6, 389.7, 429.2, 446.3, 463.3, 480.4, 565.2] as const;
const LA_TOP = 269.7;
const LA_HEAD = 280.9;
const LA_BOTTOM = 405.8;
/** rechte Summenspalte */
const SX = 480.4;
/** Steuer/SV-Raster */
const TX = [35.1, 105.8, 179.75, 253.6, 327.3, 398.0, 480.4, 565.2] as const;
const TY = [434.1, 445.5, 468.2, 485.0, 496.5, 519.2, 536.2] as const;
/** Jahreswerte / Netto-Be-/Abzüge */
const JW_X = [35.1, 128.75, 222.4] as const;
const JW_TOP = 558.9;
const JW_RH = 11.335;
const NB_X = [227.8, 253.6, 480.4] as const;
const NB_BOTTOM = 695.0;
const BOX_BOTTOM = 763.3;

type Align = "left" | "right" | "center";

/** Fügt die PDF-Datenblöcke zusammen – in Node als Buffer, im Browser (Artefakt-Version) als Uint8Array. */
function concatChunks(chunks: Uint8Array[]): Buffer {
  if (typeof Buffer !== "undefined") return Buffer.concat(chunks);
  const out = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0));
  let pos = 0;
  for (const c of chunks) {
    out.set(c, pos);
    pos += c.length;
  }
  return out as unknown as Buffer;
}

export async function renderPayslipPdf(input: PayslipPdfInput): Promise<Buffer> {
  const { result: r, master: m, company: c, payslip: p } = input;
  const cum = input.cumulative ?? payslipCumulative([], r);
  const created = p.finalizedAt ?? new Date();
  const doc = new PDFDocument({
    size: "A4",
    margin: 0,
    pdfVersion: "1.7",
    compress: true,
    info: {
      Title: `Abrechnung der Brutto-Netto-Bezüge ${MONTHS[p.month - 1]} ${p.year} – ${m.employee.lastName}, ${m.employee.firstName}`,
      Author: c.name,
      Subject: `Entgeltbescheinigung nach § 108 GewO, Dokument ${p.id}${p.version > 1 ? `, Version ${p.version}` : ""}`,
      Keywords: [r.tax.papName ? `PAP ${r.tax.papName} ${r.tax.papVersion ?? ""}`.trim() : "Pauschsteuer", `Engine ${r.engineVersion}`].join("; "),
      Creator: PAYSLIP_SOFTWARE,
      CreationDate: created,
      ModDate: created,
    },
  });
  const chunks: Uint8Array[] = [];
  doc.on("data", (b: Uint8Array) => chunks.push(b));
  const done = new Promise<Buffer>((resolve) => doc.on("end", () => resolve(concatChunks(chunks))));

  // ---------------------------------------------------------------- Zeichenhilfen
  const font = (size: number, bold = false) => doc.font(bold ? "Helvetica-Bold" : "Helvetica").fontSize(size);
  const width = (s: string, size: number, bold = false) => font(size, bold).widthOfString(s);
  /** Text mit Ausrichtung an x (links), x2 (rechts) bzw. Mitte; verkleinert/kürzt bei Platzmangel. */
  const text = (s: string, x: number, y: number, o: { size: number; bold?: boolean; align?: Align; x2?: number; max?: number } = { size: 8 }) => {
    if (!s) return x;
    let size = o.size;
    let str = s;
    const max = o.max ?? (o.x2 !== undefined ? o.x2 - x : Infinity);
    while (width(str, size, o.bold) > max && size > o.size * 0.8) size -= 0.2;
    if (width(str, size, o.bold) > max) {
      while (str.length > 1 && width(`${str}…`, size, o.bold) > max) str = str.slice(0, -1);
      str = `${str}…`;
    }
    const w = width(str, size, o.bold);
    const xx = o.align === "right" ? (o.x2 ?? x) - w : o.align === "center" ? x + ((o.x2 ?? x) - x - w) / 2 : x;
    // verkleinerte Schrift auf derselben Grundlinie halten (Versalhöhe Helvetica 0,718 em)
    font(size, o.bold).fillColor(INK).text(str, xx, y + (o.size - size) * 0.718, { lineBreak: false });
    return xx;
  };
  const hline = (y: number, x1: number, x2: number) => doc.moveTo(x1, y).lineTo(x2, y).lineWidth(0.5).strokeColor(RULE).stroke();
  const vline = (x: number, y1: number, y2: number) => doc.moveTo(x, y1).lineTo(x, y2).lineWidth(0.5).strokeColor(RULE).stroke();
  /** Summenzeichen Σ als Vektorgrafik (unabhängig von Schriftarten im PDF-Betrachter) */
  const sigma = (x: number, capTop: number, h = 5.6) => {
    const w = h * 0.78;
    doc
      .moveTo(x + w, capTop + h * 0.2).lineTo(x + w, capTop).lineTo(x, capTop).lineTo(x + w * 0.48, capTop + h / 2)
      .lineTo(x, capTop + h).lineTo(x + w, capTop + h).lineTo(x + w, capTop + h * 0.8)
      .lineWidth(h * 0.09).lineJoin("miter").strokeColor(INK).stroke();
  };
  /** Kopfzelle: Beschriftung fett links, Wert rechtsbündig */
  const headCell = (label: string, value: string, x1: number, x2: number, row: number) => {
    const y = hy(row) + 5.6;
    text(label, x1 + 3, y, { size: 6.8, bold: true });
    const lw = width(label, 6.8, true);
    text(value, x1 + 3 + lw + 4, y, { size: 6.8, align: "right", x2: x2 - 3 });
  };

  // ---------------------------------------------------------------- Entwurf-Wasserzeichen
  if (input.draft) {
    doc.save().rotate(-30, { origin: [300, 420] }).font("Helvetica-Bold").fontSize(70).fillColor("#e6e6e6").text("ENTWURF", 90, 380, { lineBreak: false }).restore();
  }

  // ---------------------------------------------------------------- Titel
  text("Abrechnung der Brutto-Netto-Bezüge", 38.5, 31.7, { size: 12.5, bold: true });
  text(`${MONTHS[p.month - 1]} ${p.year}`, 300, 31.7, { size: 12.5, bold: true, align: "right", x2: 556.5 });

  // ---------------------------------------------------------------- Kopfraster
  const flat = r.taxMethod !== "INDIVIDUAL";
  const svNumber = decryptString(m.sv.svNumberEnc) ?? "";
  const taxId = decryptString(m.tax.taxIdEnc) ?? "";
  const kvTotal = r.sv.kv.employeeRate + r.sv.kv.employerRate;
  const kvInfo = r.sv.privateInsurance || m.sv.kvKey === "0"
    ? "privat"
    : m.sv.kvKey === "6"
      ? `pauschal ${pct(r.sv.kv.employerRate)}`
      : `${pct(Math.round((kvTotal - m.sv.kvAdditionalRate) * 100) / 100)} / ${pct(r.sv.kv.employeeRate)}`;
  const stkl = flat
    ? "pauschal"
    : `${r.tax.taxClass}${m.tax.factor ? ` (${de(m.tax.factor, 3)})` : ""} / ${de(m.tax.childAllowances, 1)}`;
  const allowance = (v: number | undefined) => (v ? `${de(v)} / ${de(v * 12)}` : "");
  const pvInfo = r.sv.pv.gross > 0 ? `${yesNo(r.sv.pvChildless)} / ${r.sv.pvReductionChildren > 0 ? r.sv.pvReductionChildren : "-"}` : "";

  headCell("Pers.-Nr.", m.employee.personnelNumber, HEAD_X[0], HEAD_X[1], 0);
  headCell("Abteilung", m.employee.department ?? "", HEAD_X[1], HEAD_X[2], 0);
  headCell("Kst.-St.", m.employee.costCenter ?? "", HEAD_X[2], HEAD_X[3], 0);
  headCell("SV-Nummer", svNumber, HEAD_X[3], HEAD_X[4], 0);
  headCell("Steuer ID Nr.", taxId, HEAD_X[4], HEAD_X[5], 0);
  headCell("Eintritt", dmy(m.employee.entryDate), HEAD_X[0], HEAD_X[1], 1);
  headCell("Austritt", dmy(m.employee.exitDate), HEAD_X[1], HEAD_X[2], 1);
  headCell("Geb.datum", dmy(m.employee.birthDate), HEAD_X[2], HEAD_X[3], 1);
  headCell("Kasse", m.sv.healthInsurerName ?? "", HEAD_X[3], HEAD_X[4], 1);
  headCell("St.Kl. (Faktor) / Kinder", stkl, HEAD_X[4], HEAD_X[5], 1);
  headCell("Personengruppe", r.sv.personGroup, HEAD_X[2], HEAD_X[3], 2);
  headCell("KV / AN-Beitrag KV", kvInfo, HEAD_X[3], HEAD_X[4], 2);
  headCell("Konfession", flat ? "" : m.tax.denomination, HEAD_X[4], HEAD_X[5], 2);
  headCell("PV-Zuschlag", pvInfo, HEAD_X[3], HEAD_X[4], 3);
  headCell("Freibetrag mtl. / jährl.", flat ? "" : allowance(m.tax.monthlyAllowance), HEAD_X[4], HEAD_X[5], 3);
  headCell("Übergangsbereich", yesNo(r.regime === "MIDIJOB"), HEAD_X[3], 395.0, 4);
  headCell("MFB", yesNo(m.sv.multipleEmployment), 395.0, HEAD_X[4], 4);
  headCell("Hinzurech. mtl. / jährl.", flat ? "" : allowance(m.tax.monthlyAddition), HEAD_X[4], HEAD_X[5], 4);

  for (let i = 0; i <= 3; i++) hline(hy(i), XL, XR);
  for (const x of HEAD_X.slice(0, 3)) vline(x, hy(0), hy(3));
  vline(HEAD_X[4], hy(0), hy(5));
  hline(hy(4), HEAD_X[3], XR);
  hline(hy(5), HEAD_X[3], XR);
  vline(395.0, hy(4), hy(5));

  // ---------------------------------------------------------------- SV-Tage / St.-Tage / BGR
  const cap = (row: number) => hy(row) + 5.6;
  const centerIn = (s: string, x1: number, x2: number, row: number, bold = false) => text(s, x1, cap(row), { size: 6.8, bold, align: "center", x2 });
  centerIn("SV-Tage", DAYS_X[1], DAYS_X[5], 5, true);
  centerIn("St.-Tage", DAYS_X[5], DAYS_X[6], 5, true);
  ["KV", "RV", "AV", "PV"].forEach((t, i) => centerIn(t, DAYS_X[i + 1]!, DAYS_X[i + 2]!, 6, true));
  const dayRow = (label: string, d: PayslipCumulative["month"], row: number) => {
    text(label, DAYS_X[0] + 3, cap(row), { size: 6.8, bold: true });
    [d.kv, d.rv, d.av, d.pv].forEach((v, i) => centerIn(String(v), DAYS_X[i + 1]!, DAYS_X[i + 2]!, row));
    centerIn(String(d.tax), DAYS_X[5], DAYS_X[6], row);
  };
  dayRow("monatlich", cum.month, 7);
  dayRow("kumuliert", cum.year, 8);
  text("BGR", DAYS_X[0] + 3, cap(9), { size: 6.8, bold: true });
  r.sv.contributionGroupKey.split("").slice(0, 4).forEach((k, i) => centerIn(k, DAYS_X[i + 1]!, DAYS_X[i + 2]!, 9));

  for (let i = 6; i <= 8; i++) hline(hy(i), DAYS_X[0], DAYS_X[6]);
  for (let i = 9; i <= 12; i++) hline(hy(i), DAYS_X[0], XR);
  vline(DAYS_X[1], hy(5), hy(10));
  vline(DAYS_X[5], hy(5), hy(10));
  vline(DAYS_X[6], hy(5), hy(9));
  for (const x of DAYS_X.slice(2, 5)) vline(x, hy(6), hy(10));
  vline(DAYS_X[3], hy(10), hy(12));

  // ---------------------------------------------------------------- Urlaub
  const v = input.vacation;
  headCell("Urlaub Vorjahr", de(v?.carryOver ?? 0), DAYS_X[0], DAYS_X[3], 10);
  headCell("Urlaub - monatlich genommen", de(v?.takenInMonth ?? 0), DAYS_X[3], XR, 10);
  headCell("Urlaubsanspruch", de(v?.entitlement ?? 0), DAYS_X[0], DAYS_X[3], 11);
  headCell("Resturlaub", de(v?.remaining ?? 0), DAYS_X[3], XR, 11);

  // Rahmen des rechten Kopfblocks bis zur Lohnarten-Tabelle
  vline(HEAD_X[3], hy(0), LA_TOP);
  vline(XR, hy(0), LA_TOP);

  // ---------------------------------------------------------------- Hinweise (freies Feld unter dem Urlaub)
  const hints: string[] = [];
  if (p.version > 1) hints.push(`Korrekturabrechnung – Version ${p.version}${p.correctionReason ? `: ${p.correctionReason}` : ""}`);
  if (r.period.partial) hints.push(`Teilmonat ${dmy(r.period.from)} – ${dmy(r.period.to)}¹`);
  if (r.taxMethod === "MINIJOB_FLAT") hints.push("Lohnsteuer pauschal 2 % (§ 40a Abs. 2 EStG) – trägt der Arbeitgeber");
  if (r.taxMethod === "SHORT_TERM_FLAT") hints.push("Lohnsteuer pauschal 25 % (§ 40a Abs. 1 EStG) – trägt der Arbeitgeber");
  if (r.regime === "SHORT_TERM") hints.push("Kurzfristige Beschäftigung – sozialversicherungsfrei");
  if (r.regime === "MIDIJOB" && r.sv.midijob) hints.push(`Übergangsbereich: beitragspflichtige Einnahme ${de(r.sv.midijob.be)} EUR, AN-Anteil aus ${de(r.sv.midijob.beEmployee)} EUR`);
  if (r.sv.oneTimePayment?.assignedToPreviousYear) hints.push(`Einmalzahlung dem Vorjahr ${p.year - 1} zugeordnet (Märzklausel)`);
  if (r.sv.privateInsurance) hints.push(`Privat versichert: AG-Zuschuss KV ${de(r.sv.privateInsurance.kvSubsidy)} EUR / PV ${de(r.sv.privateInsurance.pvSubsidy)} EUR (steuer- und SV-frei)`);
  hints.slice(0, 6).forEach((h, i) => text(h, HEAD_X[3] + 3, hy(12) + 4 + i * 7.9, { size: 6.2, x2: XR - 3 }));

  // ---------------------------------------------------------------- Logo (optional aus den Firmendaten)
  if (c.logoDocumentId) {
    const logo = await readDocumentForPdf(c.logoDocumentId);
    if (logo) {
      try {
        doc.image(logo, 69.7, 97, { fit: [200, 30] });
      } catch {
        /* Logo ignorieren, wenn nicht darstellbar */
      }
    }
  }

  // ---------------------------------------------------------------- Absender + Anschrift (DIN 5008 Form B)
  const companyName = [c.name, c.legalForm && !c.name.includes(c.legalForm) ? c.legalForm : null].filter(Boolean).join(" ");
  text(companyName, 69.7, 135.1, { size: 7.5, x2: 282 });
  text([c.street, [c.zip, c.city].filter(Boolean).join(" ")].filter(Boolean).join(", "), 69.7, 146.6, { size: 7.5, x2: 282 });
  hline(159.2, 69.7, 282);
  text("persönlich / vertraulich", 70.2, 172.6, { size: 10, bold: true });
  const salutation = m.employee.salutation === "Herr" ? "Herrn" : m.employee.salutation === "Frau" ? "Frau" : null;
  const address = [
    salutation,
    `${m.employee.firstName} ${m.employee.lastName}`,
    m.employee.street,
    [m.employee.zip, m.employee.city].filter(Boolean).join(" "),
  ].filter((l): l is string => !!l);
  address.forEach((line, i) => text(line, 70.2, 188.3 + i * 15.6, { size: 10, x2: 290 }));

  // ---------------------------------------------------------------- Lohnarten
  const laHead: [string, Align][] = [
    ["Lohnart", "left"], ["Bezeichnung", "center"], ["bezahlte Menge", "center"], ["Faktor", "center"],
    ["%-Zuschlag", "center"], ["St*", "center"], ["SV*", "center"], ["GB*", "center"], ["Betrag", "center"],
  ];
  laHead.forEach(([t, a], i) => text(t, LA_X[i]! + (a === "left" ? 2.5 : 0), LA_TOP + 3.4, { size: 6.8, align: a, x2: LA_X[i + 1]! }));
  hline(LA_TOP, XL, XR);
  hline(LA_HEAD, XL, XR);
  hline(LA_BOTTOM, XL, XR);
  for (const x of LA_X.slice(0, -2)) vline(x, LA_TOP, LA_BOTTOM);

  const gross = r.lines.filter((l) => l.inGross);
  const MAX_ROWS = 11;
  const rows: ResultLine[] = gross.length > MAX_ROWS ? gross.slice(0, MAX_ROWS - 1) : gross;
  const step = gross.length <= 8 ? 14.1 : (LA_BOTTOM - LA_HEAD - 7) / Math.min(gross.length, MAX_ROWS);
  const partialMark = (l: ResultLine) => (r.period.partial && (l.category === "GEHALT" || l.category === "GRUNDLOHN") ? "¹" : "");
  const laRow = (i: number, l: Pick<ResultLine, "code" | "name" | "quantity" | "rate" | "percent" | "taxFlag" | "svFlag" | "amount"> & { gb?: string }) => {
    const y = LA_HEAD + 4.4 + i * step;
    text(l.code, LA_X[0], y, { size: 8, align: "right", x2: LA_X[1] - 2.5 });
    text(l.name, LA_X[1] + 3.9, y, { size: 8, x2: LA_X[2] - 3 });
    text(qty(l.quantity), LA_X[2], y, { size: 8, align: "right", x2: LA_X[3] - 3 });
    text(qty(l.rate), LA_X[3], y, { size: 8, align: "right", x2: LA_X[4] - 3 });
    text(qty(l.percent), LA_X[4], y, { size: 8, align: "right", x2: LA_X[5] - 3 });
    text(l.taxFlag, LA_X[5], y, { size: 7.5, align: "center", x2: LA_X[6] });
    text(l.svFlag, LA_X[6], y, { size: 7.5, align: "center", x2: LA_X[7] });
    text(l.gb ?? "J", LA_X[7], y, { size: 7.5, align: "center", x2: LA_X[8] });
    text(eur(l.amount), SX, y, { size: 8, align: "right", x2: XR - 3.4 });
  };
  rows.forEach((l, i) => laRow(i, { ...l, name: `${l.name}${partialMark(l)}` }));
  if (gross.length > MAX_ROWS) {
    const rest = gross.slice(MAX_ROWS - 1);
    laRow(MAX_ROWS - 1, {
      code: "", name: `weitere Lohnarten (${rest.length}, Einzelaufstellung im Lohnkonto)`, quantity: null, rate: null, percent: null,
      taxFlag: "", svFlag: "", amount: Math.round(rest.reduce((s, l) => s + l.amount, 0) * 100) / 100,
    });
  }

  // ---------------------------------------------------------------- rechte Summenspalte (Gesamtbrutto … Auszahlungsbetrag)
  vline(SX, LA_TOP, BOX_BOTTOM);
  vline(XR, LA_TOP, BOX_BOTTOM);
  const sumBox = (label: string, value: number, labelTop: number, valueBottom: number) => {
    const labelBottom = labelTop + 11.2;
    text(label, SX, labelTop + 2.9, { size: 7, align: "center", x2: XR });
    hline(labelBottom, SX, XR);
    const valueCap = labelBottom + (valueBottom - labelBottom) / 2 - 2.9;
    text(eur(value), SX, valueCap, { size: 8.5, align: "right", x2: XR - 3.4 });
    hline(valueBottom, SX, XR);
  };
  sumBox("Gesamtbrutto", r.totals.grossTotal, LA_BOTTOM, TY[0]);

  // ---------------------------------------------------------------- Steuer / Sozialversicherung
  text("Steuer / Sozialversicherung", 39, 414.1, { size: 12.5, bold: true });
  const ya = r.ytdAfter;
  const taxBlock: [string, number, number][] = [
    ["Steuer - Brutto", r.totals.taxGross, ya.taxLaufend + ya.taxSonstig],
    ["Lohnsteuer", r.tax.incomeTax + r.tax.incomeTaxOther, ya.incomeTax],
    ["Kirchensteuer", r.tax.churchTax + r.tax.churchTaxOther, ya.churchTax],
    ["SolZ", r.tax.solidarity + r.tax.solidarityOther, ya.solidarity],
    ["KV - Brutto", r.sv.kv.gross, ya.kvGross],
    ["PV - Brutto", r.sv.pv.gross, ya.pvGross],
    ["Steuerrechtl. Abzüge", r.tax.total, ya.incomeTax + ya.churchTax + ya.solidarity],
  ];
  const svBlock: [string, number, number][] = [
    ["RV - Brutto", r.sv.rv.gross, ya.rvGross],
    ["AV - Brutto", r.sv.av.gross, ya.avGross],
    ["KV - Beitrag", r.sv.kv.employee, cum.employee.kv],
    ["PV - Beitrag", r.sv.pv.employee, cum.employee.pv],
    ["RV - Beitrag", r.sv.rv.employee, cum.employee.rv],
    ["AV - Beitrag", r.sv.av.employee, cum.employee.av],
    ["SV - rechtl. Abzüge", r.sv.employeeTotal, ya.svEmployee],
  ];
  const gridBlock = (cells: [string, number, number][], top: number, labelBottom: number, valueBottom: number, sumBottom: number) => {
    cells.forEach(([label, month, year], i) => {
      const x1 = TX[i]!;
      const x2 = TX[i + 1]!;
      text(label, x1, top + 2.9, { size: 7.2, align: "center", x2 });
      text(eur(month), x1, labelBottom + 2.7, { size: 8.5, align: "right", x2: x2 - 3 });
      const left = text(eur(year), x1 + 10, valueBottom + 6.8, { size: 8.5, align: "right", x2: x2 - 3 });
      sigma(Math.max(x1 + 3, Math.min(x1 + 7.6, left - 7.8)), valueBottom + 6.8, 5.4);
    });
    for (const y of [top, labelBottom, valueBottom, sumBottom]) hline(y, XL, XR);
  };
  gridBlock(taxBlock, TY[0], TY[1], TY[2], TY[3]);
  gridBlock(svBlock, TY[3], TY[4], TY[5], TY[6]);
  for (const x of TX.slice(0, -2)) vline(x, TY[0], TY[6]);
  sigma(35.6, 543.3, 3.6);
  text("Gesamtsumme", 41.2, 543.1, { size: 5 });

  sumBox("Nettoentgelt", r.net.netEarnings, TY[6], 570.1);

  // ---------------------------------------------------------------- Aufgelaufene Jahreswerte
  const jy = (row: number) => JW_TOP + row * JW_RH;
  text("Aufgelaufene Jahreswerte", JW_X[0], jy(0) + 2.9, { size: 6.8, align: "center", x2: JW_X[2] });
  const yearValues: [string, number][] = [
    ["Gesamtbrutto", ya.grossTotal], ["Steuer - Brutto", ya.taxLaufend + ya.taxSonstig],
    ["Lohnsteuer", ya.incomeTax], ["Kirchensteuer", ya.churchTax],
    ["SolZ", ya.solidarity], ["KV - Brutto", ya.kvGross],
    ["PV - Brutto", ya.pvGross], ["RV - Brutto", ya.rvGross],
    ["AV - Brutto", ya.avGross], ["KV - Beitrag", cum.employee.kv],
    ["PV - Beitrag", cum.employee.pv], ["RV - Beitrag", cum.employee.rv],
    // VWL und Entgeltumwandlung (bAV) sind als Lohnarten nicht vorgesehen → stets 0,00
    ["AV - Beitrag", cum.employee.av], ["VWL - Gesamt", 0],
    ["Betriebl. Altersversorgung", 0], ["Auszahlungsbetrag", ya.payout],
  ];
  yearValues.forEach(([label, value], i) => {
    const col = i % 2;
    const pair = Math.floor(i / 2);
    const x1 = JW_X[col]!;
    const x2 = JW_X[col + 1]!;
    text(label, x1, jy(1 + pair * 2) + 2.9, { size: 7, align: "center", x2 });
    text(eur(value), x1, jy(2 + pair * 2) + 2.7, { size: 8, align: "right", x2: x2 - 3 });
  });
  for (let i = 0; i <= 17; i++) hline(jy(i), JW_X[0], JW_X[2]);
  vline(JW_X[0], jy(0), jy(17));
  vline(JW_X[1], jy(1), jy(17));
  vline(JW_X[2], jy(0), jy(17));

  // ---------------------------------------------------------------- Netto-Be-/Abzüge
  text("Nr.", NB_X[0], JW_TOP + 2.9, { size: 6.8, align: "center", x2: NB_X[1] });
  text("Netto - Bezüge / Netto - Abzüge", NB_X[1], JW_TOP + 2.9, { size: 6.8, align: "center", x2: NB_X[2] });
  hline(JW_TOP, NB_X[0], NB_X[2]);
  hline(570.1, NB_X[0], NB_X[2]);
  vline(NB_X[0], JW_TOP, NB_BOTTOM);
  vline(NB_X[1], JW_TOP, NB_BOTTOM);
  const net = r.lines
    .filter((l) => l.category === "NETTOBEZUG" || l.category === "NETTOABZUG" || l.category === "SACHBEZUG")
    .map((l) => ({
      code: l.code,
      name: l.category === "SACHBEZUG" ? `Abzug ${l.name}` : l.name,
      amount: l.category === "NETTOBEZUG" ? l.amount : -l.amount,
    }));
  const NET_ROWS = 8;
  const netRows = net.length > NET_ROWS ? [...net.slice(0, NET_ROWS - 1), { code: "", name: `weitere Netto-Be-/Abzüge (${net.length - NET_ROWS + 1})`, amount: Math.round(net.slice(NET_ROWS - 1).reduce((s, l) => s + l.amount, 0) * 100) / 100 }] : net;
  netRows.forEach((l, i) => {
    const y = 574.5 + i * 14.1;
    text(l.code, NB_X[0], y, { size: 8, align: "right", x2: NB_X[1] - 3.5 });
    text(l.name, NB_X[1] + 2.9, y, { size: 8, x2: NB_X[2] - 3 });
    text(eur(l.amount), SX, y, { size: 8, align: "right", x2: XR - 3.4 });
  });
  hline(NB_BOTTOM, NB_X[0], NB_X[2]);
  sumBox("Summe Netto Be-/Abzüge", Math.round((r.net.payout - r.net.netEarnings) * 100) / 100, NB_BOTTOM, 729.1);
  sumBox("Auszahlungsbetrag", r.net.payout, 729.1, BOX_BOTTOM);

  // ---------------------------------------------------------------- Bankverbindung
  const iban = decryptString(m.bank.ibanEnc);
  const bank: string[] = [
    iban ? `IBAN: ${iban.replace(/(.{4})/g, "$1 ").trim()}` : "IBAN: –",
    m.bank.bic ? `BIC: ${m.bank.bic}` : "",
    m.bank.bankName ? `Bank: ${m.bank.bankName}` : "",
  ].filter(Boolean);
  bank.forEach((line, i) => text(line, 254.1, 717.9 + i * 11.5, { size: 8, x2: SX - 6 }));

  // ---------------------------------------------------------------- Fußnoten
  const foot = (s: string, x: number, y: number) => text(s, x, y, { size: 5.3 });
  foot("1", 36.1, 759.8);
  foot("Teilmonatsentgelt: Es wird die Tageslohnsteuertabelle angewandt und/oder die automatische Lohnartenkürzung durchgeführt.", 41, 759.8);
  foot("*", 36.1, 770.2);
  foot("E=Einmalbezug, F=Frei, F/L=Teilweise frei (SFN-Zuschlag), L=Laufender Bezug, P=Pauschale Versteuerung, S=Sonstiger Bezug,", 41, 770.2);
  foot("GB=Gesamtbrutto, J=Mit Auswirkung auf das Gesamtbrutto, N=Ohne Auswirkung auf das Gesamtbrutto", 41, 777.4);
  foot("Entgeltbescheinigung nach § 108 Absatz 3 Satz 1 der Gewerbeordnung", 36.1, 786.7);

  // ---------------------------------------------------------------- Fußzeile
  text(PAYSLIP_SOFTWARE, 36.1, 807.2, { size: 8 });
  text("1/1", 250, 807.2, { size: 8, align: "center", x2: 345 });
  text(created.toLocaleDateString("de-DE", { timeZone: "Europe/Berlin", day: "2-digit", month: "2-digit", year: "numeric" }), 400, 807.2, { size: 8, align: "right", x2: 564.8 });

  doc.end();
  return done;
}
