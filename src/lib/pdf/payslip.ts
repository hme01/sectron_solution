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
import { LOGO_SIZES, PAYSLIP_FONTS, PAYSLIP_SOFTWARE_DEFAULT, resolvePayslipTemplate, type PayslipTemplateInput } from "./payslip-template";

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
  /** Bearbeitete Vorlage (Texte/Gestaltung); ohne Angabe gilt die Standardvorlage */
  template?: PayslipTemplateInput | null;
}

/** Name der Software in der Fußzeile (Standard) */
export const PAYSLIP_SOFTWARE = PAYSLIP_SOFTWARE_DEFAULT;

const MONTHS = ["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Dezember"];

const de = (v: number, digits = 2) => v.toLocaleString("de-DE", { minimumFractionDigits: digits, maximumFractionDigits: digits });
const eur = (v: number | null | undefined) => `${de(v ?? 0)} EUR`;
const qty = (v: number | null | undefined) =>
  v === null || v === undefined ? "" : v.toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 4 });
const pct = (v: number) => `${de(v)}%`;
const dmy = (iso: string | null | undefined) => (iso ? `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}` : "");
const yesNo = (b: boolean | undefined) => (b ? "ja" : "nein");

// ------------------------------------------------------------------ Layout (pt)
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
  const tpl = resolvePayslipTemplate(input.template);
  const T = tpl.texts;
  const D = tpl.design;
  const F = PAYSLIP_FONTS[D.font];
  const doc = new PDFDocument({
    size: "A4",
    margin: 0,
    pdfVersion: "1.7",
    compress: true,
    info: {
      Title: `${T.title} ${MONTHS[p.month - 1]} ${p.year} – ${m.employee.lastName}, ${m.employee.firstName}`,
      Author: c.name,
      Subject: `Entgeltbescheinigung nach § 108 GewO, Dokument ${p.id}${p.version > 1 ? `, Version ${p.version}` : ""}`,
      Keywords: [r.tax.papName ? `PAP ${r.tax.papName} ${r.tax.papVersion ?? ""}`.trim() : "Pauschsteuer", `Engine ${r.engineVersion}`].join("; "),
      Creator: PAYSLIP_SOFTWARE_DEFAULT,
      CreationDate: created,
      ModDate: created,
    },
  });
  const chunks: Uint8Array[] = [];
  doc.on("data", (b: Uint8Array) => chunks.push(b));
  const done = new Promise<Buffer>((resolve) => doc.on("end", () => resolve(concatChunks(chunks))));

  // ---------------------------------------------------------------- Zeichenhilfen
  const font = (size: number, bold = false) => doc.font(bold ? F.bold : F.regular).fontSize(size);
  const width = (s: string, size: number, bold = false) => font(size, bold).widthOfString(s);
  /** Text mit Ausrichtung an x (links), x2 (rechts) bzw. Mitte; verkleinert/kürzt bei Platzmangel. */
  const text = (s: string, x: number, y: number, o: { size: number; bold?: boolean; align?: Align; x2?: number; max?: number; color?: string } = { size: 8 }) => {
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
    // verkleinerte Schrift auf derselben Grundlinie halten (Versalhöhe der Schrift, Helvetica 0,718 em)
    font(size, o.bold).fillColor(o.color ?? D.textColor).text(str, xx, y + (o.size - size) * F.capHeight, { lineBreak: false });
    return xx;
  };
  const hline = (y: number, x1: number, x2: number) => doc.moveTo(x1, y).lineTo(x2, y).lineWidth(D.lineWidth).strokeColor(D.lineColor).stroke();
  const vline = (x: number, y1: number, y2: number) => doc.moveTo(x, y1).lineTo(x, y2).lineWidth(D.lineWidth).strokeColor(D.lineColor).stroke();
  /** Summenzeichen Σ als Vektorgrafik (unabhängig von Schriftarten im PDF-Betrachter) */
  const sigma = (x: number, capTop: number, h = 5.6) => {
    const w = h * 0.78;
    doc
      .moveTo(x + w, capTop + h * 0.2).lineTo(x + w, capTop).lineTo(x, capTop).lineTo(x + w * 0.48, capTop + h / 2)
      .lineTo(x, capTop + h).lineTo(x + w, capTop + h).lineTo(x + w, capTop + h * 0.8)
      .lineWidth(h * 0.09).lineJoin("miter").strokeColor(D.textColor).stroke();
  };
  /** Kopfzelle: Beschriftung fett links, Wert rechtsbündig */
  const headCell = (label: string, value: string, x1: number, x2: number, row: number) => {
    const y = hy(row) + 5.6;
    text(label, x1 + 3, y, { size: 6.8, bold: true });
    const lw = width(label, 6.8, true);
    text(value, x1 + 3 + lw + 4, y, { size: 6.8, align: "right", x2: x2 - 3 });
  };

  // ---------------------------------------------------------------- Hinterlegung der Tabellenköpfe (optional)
  if (D.headerFill) {
    const SUM_LABEL = 11.2;
    const fills: [number, number, number, number][] = [
      [XL, LA_TOP, XR - XL, LA_HEAD - LA_TOP],
      [DAYS_X[1], hy(5), DAYS_X[6] - DAYS_X[1], 2 * RH],
      [XL, TY[0], XR - XL, TY[1] - TY[0]],
      [XL, TY[3], XR - XL, TY[4] - TY[3]],
      [JW_X[0], JW_TOP, JW_X[2] - JW_X[0], JW_RH],
      ...Array.from({ length: 8 }, (_, i): [number, number, number, number] => [JW_X[0], JW_TOP + (1 + i * 2) * JW_RH, JW_X[2] - JW_X[0], JW_RH]),
      [NB_X[0], JW_TOP, NB_X[2] - NB_X[0], 570.1 - JW_TOP],
      ...[LA_BOTTOM, TY[6], NB_BOTTOM, 729.1].map((y): [number, number, number, number] => [SX, y, XR - SX, SUM_LABEL]),
    ];
    for (const [x, y, w, h] of fills) doc.rect(x, y, w, h).fill(D.headerFill);
  }

  // ---------------------------------------------------------------- Entwurf-Wasserzeichen
  if (input.draft) {
    let wm = 70;
    while (doc.font(F.bold).fontSize(wm).widthOfString(T.watermark) > 470 && wm > 24) wm -= 2;
    doc.save().rotate(-30, { origin: [300, 420] }).font(F.bold).fontSize(wm).fillColor("#e6e6e6").text(T.watermark, 90, 380, { lineBreak: false }).restore();
  }

  // ---------------------------------------------------------------- Titel
  text(T.title, 38.5, 31.7, { size: 12.5, bold: true, x2: 400, color: D.accentColor });
  text(`${MONTHS[p.month - 1]} ${p.year}`, 300, 31.7, { size: 12.5, bold: true, align: "right", x2: 556.5, color: D.accentColor });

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

  headCell(T.hPersNr, m.employee.personnelNumber, HEAD_X[0], HEAD_X[1], 0);
  headCell(T.hDept, m.employee.department ?? "", HEAD_X[1], HEAD_X[2], 0);
  headCell(T.hCostCenter, m.employee.costCenter ?? "", HEAD_X[2], HEAD_X[3], 0);
  headCell(T.hSvNumber, svNumber, HEAD_X[3], HEAD_X[4], 0);
  headCell(T.hTaxId, taxId, HEAD_X[4], HEAD_X[5], 0);
  headCell(T.hEntry, dmy(m.employee.entryDate), HEAD_X[0], HEAD_X[1], 1);
  headCell(T.hExit, dmy(m.employee.exitDate), HEAD_X[1], HEAD_X[2], 1);
  headCell(T.hBirth, dmy(m.employee.birthDate), HEAD_X[2], HEAD_X[3], 1);
  headCell(T.hInsurer, m.sv.healthInsurerName ?? "", HEAD_X[3], HEAD_X[4], 1);
  headCell(T.hTaxClass, stkl, HEAD_X[4], HEAD_X[5], 1);
  headCell(T.hPersonGroup, r.sv.personGroup, HEAD_X[2], HEAD_X[3], 2);
  headCell(T.hKv, kvInfo, HEAD_X[3], HEAD_X[4], 2);
  headCell(T.hDenomination, flat ? "" : m.tax.denomination, HEAD_X[4], HEAD_X[5], 2);
  headCell(T.hPv, pvInfo, HEAD_X[3], HEAD_X[4], 3);
  headCell(T.hAllowance, flat ? "" : allowance(m.tax.monthlyAllowance), HEAD_X[4], HEAD_X[5], 3);
  headCell(T.hMidijob, yesNo(r.regime === "MIDIJOB"), HEAD_X[3], 395.0, 4);
  headCell(T.hMfb, yesNo(m.sv.multipleEmployment), 395.0, HEAD_X[4], 4);
  headCell(T.hAddition, flat ? "" : allowance(m.tax.monthlyAddition), HEAD_X[4], HEAD_X[5], 4);

  for (let i = 0; i <= 3; i++) hline(hy(i), XL, XR);
  for (const x of HEAD_X.slice(0, 3)) vline(x, hy(0), hy(3));
  vline(HEAD_X[4], hy(0), hy(5));
  hline(hy(4), HEAD_X[3], XR);
  hline(hy(5), HEAD_X[3], XR);
  vline(395.0, hy(4), hy(5));

  // ---------------------------------------------------------------- SV-Tage / St.-Tage / BGR
  const cap = (row: number) => hy(row) + 5.6;
  const centerIn = (s: string, x1: number, x2: number, row: number, bold = false) => text(s, x1, cap(row), { size: 6.8, bold, align: "center", x2 });
  centerIn(T.dSvDays, DAYS_X[1], DAYS_X[5], 5, true);
  centerIn(T.dTaxDays, DAYS_X[5], DAYS_X[6], 5, true);
  ["KV", "RV", "AV", "PV"].forEach((t, i) => centerIn(t, DAYS_X[i + 1]!, DAYS_X[i + 2]!, 6, true));
  const dayRow = (label: string, d: PayslipCumulative["month"], row: number) => {
    text(label, DAYS_X[0] + 3, cap(row), { size: 6.8, bold: true });
    [d.kv, d.rv, d.av, d.pv].forEach((v, i) => centerIn(String(v), DAYS_X[i + 1]!, DAYS_X[i + 2]!, row));
    centerIn(String(d.tax), DAYS_X[5], DAYS_X[6], row);
  };
  dayRow(T.dMonthly, cum.month, 7);
  dayRow(T.dCumulative, cum.year, 8);
  text(T.dBgr, DAYS_X[0] + 3, cap(9), { size: 6.8, bold: true, x2: DAYS_X[1] - 2 });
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
  if (D.showVacation) {
    headCell(T.vCarry, de(v?.carryOver ?? 0), DAYS_X[0], DAYS_X[3], 10);
    headCell(T.vTaken, de(v?.takenInMonth ?? 0), DAYS_X[3], XR, 10);
    headCell(T.vEntitlement, de(v?.entitlement ?? 0), DAYS_X[0], DAYS_X[3], 11);
    headCell(T.vRemaining, de(v?.remaining ?? 0), DAYS_X[3], XR, 11);
  }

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
  // freie Mitteilung aus der Vorlage nach den gesetzlich bedingten Hinweisen
  [...hints, ...tpl.message].slice(0, 6).forEach((h, i) => text(h, HEAD_X[3] + 3, hy(12) + 4 + i * 7.9, { size: 6.2, x2: XR - 3 }));

  // ---------------------------------------------------------------- Logo (optional aus den Firmendaten)
  if (c.logoDocumentId && D.logoShow) {
    const logo = await readDocumentForPdf(c.logoDocumentId);
    if (logo) {
      try {
        const h = LOGO_SIZES[D.logoSize].height;
        if (D.logoAlign === "left") doc.image(logo, 69.7, 127 - h, { fit: [200, h] });
        else doc.image(logo, 69.7, 127 - h, { fit: [212.3, h], align: D.logoAlign, valign: "bottom" });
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
  text(T.confidential, 70.2, 172.6, { size: 10, bold: true, x2: 290 });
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
    [T.laCode, "left"], [T.laName, "center"], [T.laQty, "center"], [T.laRate, "center"],
    [T.laPercent, "center"], [T.laTax, "center"], [T.laSv, "center"], [T.laGb, "center"], [T.laAmount, "center"],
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
    text(label, SX, labelTop + 2.9, { size: 7, align: "center", x2: XR, color: D.accentColor });
    hline(labelBottom, SX, XR);
    const valueCap = labelBottom + (valueBottom - labelBottom) / 2 - 2.9;
    text(eur(value), SX, valueCap, { size: 8.5, align: "right", x2: XR - 3.4 });
    hline(valueBottom, SX, XR);
  };
  sumBox(T.sGross, r.totals.grossTotal, LA_BOTTOM, TY[0]);

  // ---------------------------------------------------------------- Steuer / Sozialversicherung
  text(T.taxSvHeading, 39, 414.1, { size: 12.5, bold: true, x2: SX - 6, color: D.accentColor });
  const ya = r.ytdAfter;
  const taxBlock: [string, number, number][] = [
    [T.tTaxGross, r.totals.taxGross, ya.taxLaufend + ya.taxSonstig],
    [T.tIncomeTax, r.tax.incomeTax + r.tax.incomeTaxOther, ya.incomeTax],
    [T.tChurch, r.tax.churchTax + r.tax.churchTaxOther, ya.churchTax],
    [T.tSoli, r.tax.solidarity + r.tax.solidarityOther, ya.solidarity],
    [T.tKvGross, r.sv.kv.gross, ya.kvGross],
    [T.tPvGross, r.sv.pv.gross, ya.pvGross],
    [T.tTaxTotal, r.tax.total, ya.incomeTax + ya.churchTax + ya.solidarity],
  ];
  const svBlock: [string, number, number][] = [
    [T.tRvGross, r.sv.rv.gross, ya.rvGross],
    [T.tAvGross, r.sv.av.gross, ya.avGross],
    [T.tKv, r.sv.kv.employee, cum.employee.kv],
    [T.tPv, r.sv.pv.employee, cum.employee.pv],
    [T.tRv, r.sv.rv.employee, cum.employee.rv],
    [T.tAv, r.sv.av.employee, cum.employee.av],
    [T.tSvTotal, r.sv.employeeTotal, ya.svEmployee],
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
  text(T.grandTotal, 41.2, 543.1, { size: 5, x2: TX[1] });

  sumBox(T.sNet, r.net.netEarnings, TY[6], 570.1);

  // ---------------------------------------------------------------- Aufgelaufene Jahreswerte
  const jy = (row: number) => JW_TOP + row * JW_RH;
  text(T.yHeading, JW_X[0], jy(0) + 2.9, { size: 6.8, align: "center", x2: JW_X[2] });
  const yearValues: [string, number][] = [
    [T.sGross, ya.grossTotal], [T.tTaxGross, ya.taxLaufend + ya.taxSonstig],
    [T.tIncomeTax, ya.incomeTax], [T.tChurch, ya.churchTax],
    [T.tSoli, ya.solidarity], [T.tKvGross, ya.kvGross],
    [T.tPvGross, ya.pvGross], [T.tRvGross, ya.rvGross],
    [T.tAvGross, ya.avGross], [T.tKv, cum.employee.kv],
    [T.tPv, cum.employee.pv], [T.tRv, cum.employee.rv],
    // VWL und Entgeltumwandlung (bAV) sind als Lohnarten nicht vorgesehen → stets 0,00
    [T.tAv, cum.employee.av], [T.yVwl, 0],
    [T.yBav, 0], [T.sPayout, ya.payout],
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
  text(T.nNo, NB_X[0], JW_TOP + 2.9, { size: 6.8, align: "center", x2: NB_X[1] });
  text(T.nHeading, NB_X[1], JW_TOP + 2.9, { size: 6.8, align: "center", x2: NB_X[2] });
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
  sumBox(T.sNetItems, Math.round((r.net.payout - r.net.netEarnings) * 100) / 100, NB_BOTTOM, 729.1);
  sumBox(T.sPayout, r.net.payout, 729.1, BOX_BOTTOM);

  // ---------------------------------------------------------------- Bankverbindung
  const iban = decryptString(m.bank.ibanEnc);
  const bank: string[] = D.showBank
    ? [
        iban ? `${T.bIban}: ${iban.replace(/(.{4})/g, "$1 ").trim()}` : `${T.bIban}: –`,
        m.bank.bic ? `${T.bBic}: ${m.bank.bic}` : "",
        m.bank.bankName ? `${T.bBank}: ${m.bank.bankName}` : "",
      ].filter(Boolean)
    : [];
  bank.forEach((line, i) => text(line, 254.1, 717.9 + i * 11.5, { size: 8, x2: SX - 6 }));

  // ---------------------------------------------------------------- Fußnoten
  const foot = (s: string, x: number, y: number) => text(s, x, y, { size: 5.3, x2: XR });
  foot("1", 36.1, 759.8);
  foot(T.fPartial, 41, 759.8);
  foot("*", 36.1, 770.2);
  foot(T.fLegend1, 41, 770.2);
  foot(T.fLegend2, 41, 777.4);
  foot(T.fLegal, 36.1, 786.7);

  // ---------------------------------------------------------------- Fußzeile
  text(T.footer, 36.1, 807.2, { size: 8, x2: 248 });
  text("1/1", 250, 807.2, { size: 8, align: "center", x2: 345 });
  text(created.toLocaleDateString("de-DE", { timeZone: "Europe/Berlin", day: "2-digit", month: "2-digit", year: "numeric" }), 400, 807.2, { size: 8, align: "right", x2: 564.8 });

  doc.end();
  return done;
}
