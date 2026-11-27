/**
 * PDF-Lohnabrechnung (DIN A4, eine Seite) – Aufbau angelehnt an die übliche
 * Brutto/Netto-Abrechnung (Kopfdaten, Brutto-Bezüge, Steuer/SV, Verdienst-
 * bescheinigung mit Jahreswerten, Netto-Be-/Abzüge, Auszahlung, AG-Kosten).
 *
 * Erzeugt ausschließlich aus den gespeicherten Momentaufnahmen der Abrechnung
 * (Ergebnis, Stamm- und Firmendaten) – dadurch reproduzierbar.
 */
import PDFDocument from "pdfkit";
import { decryptString } from "@/lib/crypto";
import type { PayrollResult } from "@/lib/payroll/engine/types";
import { readDocumentForPdf } from "./logo";

export interface PayslipPdfInput {
  payslip: { id: string; year: number; month: number; version: number; correctionReason?: string | null; finalizedAt: Date | null };
  result: PayrollResult;
  master: {
    employee: { personnelNumber: string; salutation?: string | null; firstName: string; lastName: string; birthDate: string; street: string | null; zip: string | null; city: string | null; entryDate: string; exitDate: string | null; department?: string | null };
    employment: { employmentType: string; payType: string; hourlyWage: number | null; monthlySalary: number | null; weeklyHours: number | null };
    tax: { taxIdEnc: string | null; taxClass: number; factor: number | null; childAllowances: number; denomination: string; monthlyAllowance: number; minijobFlatTax: boolean };
    sv: { svNumberEnc: string | null; healthInsurerName: string | null; kvAdditionalRate: number; personGroup: string; kvKey: string; rvKey: string; avKey: string; pvKey: string };
    bank: { accountHolder: string | null; ibanEnc: string | null; bic: string | null; bankName: string | null };
  };
  company: { name: string; legalForm?: string | null; street: string | null; zip: string | null; city: string | null; betriebsnummer?: string | null; logoDocumentId?: string | null };
  vacation?: { entitlement: number; taken: number; remaining: number } | null;
  /** Zeiterfassung des Monats (Urlaubs-/Krankheitstage, Fehlzeiten) */
  time?: { vacationDays?: number; sickDays?: number; otherAbsenceDays?: number } | null;
  draft?: boolean;
}

const MONTHS = ["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Dezember"];
const ROMAN = ["", "I", "II", "III", "IV", "V", "VI"];

const eur = (v: number | null | undefined) =>
  v === null || v === undefined ? "" : v.toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const qty = (v: number | null | undefined, digits = 2) =>
  v === null || v === undefined ? "" : v.toLocaleString("de-DE", { minimumFractionDigits: digits, maximumFractionDigits: 4 });
const dmy = (iso: string | null | undefined) => (iso ? `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}` : "");

// Layout-Konstanten (pt)
const L = 40;
const R = 555;
const W = R - L;
const AMOUNT_COL = 470; // rechte Betragsspalte
const GRAY = "#6b7280";
const LINE = "#9ca3af";

export async function renderPayslipPdf(input: PayslipPdfInput): Promise<Buffer> {
  const { result: r, master: m, company: c, payslip: p } = input;
  const doc = new PDFDocument({
    size: "A4",
    margin: 0,
    pdfVersion: "1.7",
    compress: true,
    info: {
      Title: `Lohnabrechnung ${MONTHS[p.month - 1]} ${p.year} – ${m.employee.lastName}, ${m.employee.firstName}`,
      Author: c.name,
      Subject: "Abrechnung der Brutto/Netto-Bezüge",
      Creator: "Lohnabrechnung (interne Software)",
      CreationDate: p.finalizedAt ?? new Date(),
      ModDate: p.finalizedAt ?? new Date(),
    },
  });
  const chunks: Buffer[] = [];
  doc.on("data", (b: Buffer) => chunks.push(b));
  const done = new Promise<Buffer>((resolve) => doc.on("end", () => resolve(Buffer.concat(chunks))));

  const label = (t: string, x: number, y: number, w?: number, align: "left" | "right" | "center" = "left") =>
    doc.font("Helvetica").fontSize(5.8).fillColor(GRAY).text(t, x, y, { width: w, align, lineBreak: false });
  const val = (t: string, x: number, y: number, w?: number, align: "left" | "right" | "center" = "left", size = 8.5, bold = false) =>
    doc.font(bold ? "Helvetica-Bold" : "Helvetica").fontSize(size).fillColor("#111827").text(t, x, y, { width: w, align, lineBreak: false });
  const hline = (y: number, x1 = L, x2 = R, color = LINE, width = 0.5) => doc.moveTo(x1, y).lineTo(x2, y).lineWidth(width).strokeColor(color).stroke();
  const vline = (x: number, y1: number, y2: number, color = LINE) => doc.moveTo(x, y1).lineTo(x, y2).lineWidth(0.5).strokeColor(color).stroke();
  const sectionTitle = (t: string, y: number) => {
    doc.font("Helvetica-Bold").fontSize(7).fillColor("#111827").text(t, L, y, { lineBreak: false });
    hline(y + 9, L, R, "#111827", 0.7);
  };
  /** Kopf-Zelle: Beschriftung oben, Wert darunter */
  const cell = (lbl: string, v: string, x: number, y: number, w: number, align: "left" | "right" = "left") => {
    label(lbl, x + 1, y, w - 2, align);
    val(v, x + 1, y + 7.5, w - 2, align, 8.5);
  };

  // ------------------------------------------------------------------ Kopf
  if (input.draft) {
    doc.save().rotate(-30, { origin: [300, 420] }).font("Helvetica-Bold").fontSize(70).fillColor("#e5e7eb").text("ENTWURF", 90, 380, { lineBreak: false }).restore();
  }
  let y = 34;
  doc.font("Helvetica-Bold").fontSize(12).fillColor("#111827").text("Abrechnung der Brutto/Netto-Bezüge", L, y, { lineBreak: false });
  doc.font("Helvetica").fontSize(11).text(`für ${MONTHS[p.month - 1]} ${p.year}`, L + 232, y + 1, { lineBreak: false });
  const created = p.finalizedAt ?? new Date();
  val(created.toLocaleDateString("de-DE", { timeZone: "Europe/Berlin", day: "2-digit", month: "2-digit", year: "numeric" }), R - 150, y, 100, "right", 9);
  val("Blatt 1", R - 45, y, 45, "right", 9);
  if (p.version > 1) val(`Korrektur – Version ${p.version}`, R - 150, y + 12, 150, "right", 7.5, true);

  // Logo
  if (c.logoDocumentId) {
    const logo = await readDocumentForPdf(c.logoDocumentId);
    if (logo) {
      try {
        doc.image(logo, L + 380, 6, { fit: [100, 24], align: "right" });
      } catch {
        /* Logo ignorieren, wenn nicht darstellbar */
      }
    }
  }

  // Kopfdaten-Raster (zwei Zeilen links, Zeit-/Urlaubsblock rechts)
  y = 62;
  const headL = L, headW = 330;
  hline(y);
  const svNumber = decryptString(m.sv.svNumberEnc) ?? "";
  const taxId = decryptString(m.tax.taxIdEnc) ?? "";
  const flat = r.taxMethod !== "INDIVIDUAL";
  const row1: [string, string, number][] = [
    ["Personal-Nr.", m.employee.personnelNumber, 50],
    ["Geburtsdatum", dmy(m.employee.birthDate), 50],
    ["StKl", flat ? "" : ROMAN[m.tax.taxClass] ?? "", 22],
    ["Faktor", m.tax.factor ? qty(m.tax.factor, 3) : "", 30],
    ["Ki.Frbtr.", flat || !m.tax.childAllowances ? "" : qty(m.tax.childAllowances, 1), 30],
    ["Konfession", flat || m.tax.denomination === "--" ? "" : m.tax.denomination, 38],
    ["Freibetrag mtl.", flat ? "" : eur(m.tax.monthlyAllowance || null), 52],
    ["Midijob", r.regime === "MIDIJOB" ? "ja" : "", 30],
    ["St.-Tg.", String(r.period.taxDays), 28],
  ];
  let x = headL;
  for (const [l, v, w] of row1) {
    cell(l, v, x, y + 2, w);
    x += w;
  }
  hline(y + 19, headL, headL + headW);
  const row2: [string, string, number][] = [
    ["SV-Nummer", svNumber, 72],
    ["Krankenkasse", (m.sv.healthInsurerName ?? "").toUpperCase(), 128],
    ["KK %", r.regime === "MINIJOB" ? "" : qty(m.sv.kvAdditionalRate), 26],
    ["PGRS", r.sv.personGroup, 26],
    ["BGRS", r.sv.contributionGroupKey, 30],
    ["SV-Tg.", String(r.period.svDays), 28],
  ];
  x = headL;
  for (const [l, v, w] of row2) {
    cell(l, v, x, y + 21, w);
    x += w;
  }
  hline(y + 38, headL, headL + headW);
  const row3: [string, string, number][] = [
    ["Eintritt", dmy(m.employee.entryDate), 60],
    ["Austritt", dmy(m.employee.exitDate), 60],
    ["Steuer-ID", taxId, 90],
  ];
  x = headL;
  for (const [l, v, w] of row3) {
    cell(l, v, x, y + 40, w);
    x += w;
  }
  hline(y + 57, headL, headL + headW);

  // Rechter Block: Urlaub / Zeiten
  const rx = 385, rw = R - rx;
  const v = input.vacation;
  const colW = rw / 4;
  const rightRows: [string, string][][] = [
    [["Url. Anspr.", v ? qty(v.entitlement, 1) : ""], ["Url. Tg. gen.", v ? qty(v.taken, 1) : ""], ["Resturlaub", v ? qty(v.remaining, 1) : ""], ["", ""]],
    [["Anw. Tage", ""], ["Urlaub Tage", qty(input.time?.vacationDays || null, 1)], ["Krankh. Tage", qty(input.time?.sickDays || null, 1)], ["Fehlz. Tage", qty(input.time?.otherAbsenceDays || null, 1)]],
    [["Zeitlohn Std.", qty(hours(r, "base"))], ["Überstd.", qty(hours(r, "overtime"))], ["Bez. Std.", qty(r.totals.hoursPaid || null)], ["", ""]],
  ];
  rightRows.forEach((row, i) => {
    row.forEach(([l, vv], j) => cell(l, vv === "0,00" || vv === "0,0" ? "" : vv, rx + j * colW, y + 2 + i * 19, colW, "right"));
    hline(y + 19 + i * 19, rx, R);
  });

  // Absenderzeile + Anschrift (Fensterkuvert DIN 5008)
  y = 136;
  const sender = [c.name, c.street, [c.zip, c.city].filter(Boolean).join(" ")].filter(Boolean).join(" · ");
  doc.font("Helvetica").fontSize(6).fillColor(GRAY).text(sender, L + 10, y, { width: 240, lineBreak: false, underline: true });
  doc.font("Helvetica-Bold").fontSize(8).fillColor("#111827").text(`*Pers.-Nr. ${m.employee.personnelNumber}*`, L + 10, y + 14, { lineBreak: false });
  const addr = [
    [m.employee.salutation, m.employee.firstName, m.employee.lastName].filter(Boolean).join(" "),
    m.employee.street ?? "",
    [m.employee.zip, m.employee.city].filter(Boolean).join(" "),
  ].filter(Boolean);
  doc.font("Helvetica").fontSize(10).fillColor("#111827");
  addr.forEach((line, i) => doc.text(line, L + 10, y + 34 + i * 13, { lineBreak: false }));

  // Hinweise zur Abrechnung
  const hx = 330;
  doc.font("Helvetica-Bold").fontSize(7).fillColor("#111827").text("Hinweise zur Abrechnung", hx, y, { lineBreak: false });
  hline(y + 9, hx, R, "#111827", 0.7);
  const hints: [string, string][] = [];
  if (r.taxMethod === "MINIJOB_FLAT") hints.push(["Pauschsteuer 2 % § 40a Abs. 2 EStG (AG)", eur(r.totals.flatTaxedGross)]);
  if (r.taxMethod === "SHORT_TERM_FLAT") hints.push(["Pauschsteuer 25 % § 40a Abs. 1 EStG (AG)", eur(r.totals.flatTaxedGross)]);
  if (r.regime === "SHORT_TERM") hints.push(["Kurzfristige Beschäftigung – SV-frei", ""]);
  if (r.sv.privateInsurance) hints.push(["AG-Zuschuss PKV/PPV (steuer- und SV-frei)", eur(r.sv.privateInsurance.kvSubsidy + r.sv.privateInsurance.pvSubsidy)]);
  if (r.regime === "MIDIJOB" && r.sv.midijob) hints.push(["Übergangsbereich (Midijob) – BE gesamt / AN", `${eur(r.sv.midijob.be)} / ${eur(r.sv.midijob.beEmployee)}`]);
  if (r.period.partial) hints.push([`Teilmonat ${dmy(r.period.from)}–${dmy(r.period.to)}`, ""]);
  if (r.sv.oneTimePayment) hints.push([r.sv.oneTimePayment.assignedToPreviousYear ? `Einmalzahlung → ${p.year - 1} (Märzklausel) KV/RV` : "Einmalzahlung (SV-pflichtig KV/RV)", `${eur(r.sv.oneTimePayment.kv)} / ${eur(r.sv.oneTimePayment.rv)}`]);
  if (p.version > 1 && p.correctionReason) hints.push([`Korrektur: ${p.correctionReason.slice(0, 60)}`, ""]);
  hints.slice(0, 5).forEach(([t, a], i) => {
    val(t, hx, y + 13 + i * 11, 170, "left", 7.5);
    val(a, R - 80, y + 13 + i * 11, 80, "right", 8);
  });

  // ------------------------------------------------------------------ Brutto-Bezüge
  y = 228;
  sectionTitle("Brutto-Bezüge", y);
  doc.font("Helvetica-Bold").fontSize(7).text("Betrag", AMOUNT_COL, y, { width: R - AMOUNT_COL - 2, align: "right", lineBreak: false });
  y += 12;
  const cols = { code: L + 2, name: L + 32, unit: 250, qty: 280, rate: 330, pct: 385, st: 425, sv: 440, gb: 455 };
  label("Lohnart", cols.code, y); label("Bezeichnung", cols.name, y); label("Einheit", cols.unit, y); label("Menge", cols.qty, y, 45, "right");
  label("Faktor", cols.rate, y, 50, "right"); label("Prozent", cols.pct, y, 35, "right"); label("St", cols.st, y); label("SV", cols.sv, y); label("GB", cols.gb, y);
  y += 9;
  const grossLines = r.lines.filter((l) => l.inGross);
  const brTop = y;
  const maxLines = 17;
  grossLines.slice(0, maxLines).forEach((l, i) => {
    const yy = y + i * 11;
    val(l.code, cols.code, yy, 28, "left", 8);
    val(l.name.slice(0, 44), cols.name, yy, 215, "left", 8);
    val(unitLabel(l.unit), cols.unit, yy, 28, "left", 8);
    val(l.quantity !== null ? qty(l.quantity) : "", cols.qty, yy, 45, "right", 8);
    val(l.rate !== null ? qty(l.rate) : "", cols.rate, yy, 50, "right", 8);
    val(l.percent !== null ? qty(l.percent) : "", cols.pct, yy, 35, "right", 8);
    val(l.taxFlag.replace("/", ""), cols.st, yy, 14, "left", 7);
    val(l.svFlag.replace("/", ""), cols.sv, yy, 14, "left", 7);
    val("J", cols.gb, yy, 10, "left", 7);
    val(eur(l.amount), AMOUNT_COL, yy, R - AMOUNT_COL - 2, "right", 8.5);
  });
  if (grossLines.length > maxLines) val(`… ${grossLines.length - maxLines} weitere Positionen (Summe im Gesamt-Brutto enthalten)`, cols.name, y + maxLines * 11, 300, "left", 7);
  y = brTop + 195;
  vline(AMOUNT_COL - 4, brTop - 21, y + 16);
  hline(y);
  label("Gesamt-Brutto", AMOUNT_COL, y + 2, R - AMOUNT_COL - 2, "right");
  val(eur(r.totals.grossTotal), AMOUNT_COL, y + 9, R - AMOUNT_COL - 2, "right", 9.5, true);

  // ------------------------------------------------------------------ Steuer / SV
  y += 24;
  sectionTitle("Steuer/Sozialversicherung", y);
  label("Steuerrechtliche Abzüge", AMOUNT_COL, y + 1, R - AMOUNT_COL - 2, "right");
  y += 12;
  const sCols = [L, L + 50, L + 140, L + 230, L + 320];
  label("St", sCols[0]! + 2, y); label("Steuer-Brutto", sCols[1]!, y, 85, "right"); label("Lohnsteuer", sCols[2]!, y, 85, "right");
  label("Kirchensteuer", sCols[3]!, y, 85, "right"); label("Solidaritätszuschlag", sCols[4]!, y, 85, "right");
  y += 8;
  const taxRows: [string, number, number, number, number][] = flat
    ? []
    : [
        ["L", r.totals.taxLaufend, r.tax.incomeTax, r.tax.churchTax, r.tax.solidarity],
        ...(r.totals.taxSonstig > 0 ? [["S", r.totals.taxSonstig, r.tax.incomeTaxOther, r.tax.churchTaxOther, r.tax.solidarityOther] as [string, number, number, number, number]] : []),
      ];
  if (taxRows.length === 0) taxRows.push(["", 0, 0, 0, 0]);
  taxRows.forEach(([k, b, lst, kist, soli], i) => {
    const yy = y + i * 11;
    val(k, sCols[0]! + 2, yy, 20, "left", 8);
    val(b ? eur(b) : "", sCols[1]!, yy, 85, "right", 8.5);
    val(lst ? eur(lst) : "", sCols[2]!, yy, 85, "right", 8.5);
    val(kist ? eur(kist) : "", sCols[3]!, yy, 85, "right", 8.5);
    val(soli ? eur(soli) : "", sCols[4]!, yy, 85, "right", 8.5);
  });
  val(eur(r.tax.total), AMOUNT_COL, y, R - AMOUNT_COL - 2, "right", 9.5, r.tax.total > 0);
  y += 26;
  hline(y - 3, L, AMOUNT_COL - 4);
  const svw = (AMOUNT_COL - 4 - L - 22) / 8;
  const svx = (i: number) => L + 22 + i * svw;
  label("SV", L + 2, y);
  ["KV-Brutto", "RV-Brutto", "AV-Brutto", "PV-Brutto", "KV-Beitrag", "RV-Beitrag", "AV-Beitrag", "PV-Beitrag"].forEach((t, i) => label(t, svx(i), y, svw - 2, "right"));
  label("SV-rechtliche Abzüge", AMOUNT_COL, y, R - AMOUNT_COL - 2, "right");
  y += 8;
  const svFlag = r.sv.oneTimePayment ? "L/E" : "L";
  val(svFlag, L + 2, y, 20, "left", 8);
  [r.sv.kv.gross, r.sv.rv.gross, r.sv.av.gross, r.sv.pv.gross, r.sv.kv.employee, r.sv.rv.employee, r.sv.av.employee, r.sv.pv.employee].forEach((n, i) =>
    val(n ? eur(n) : "", svx(i), y, svw - 2, "right", 8),
  );
  val(eur(r.sv.employeeTotal), AMOUNT_COL, y, R - AMOUNT_COL - 2, "right", 9.5, r.sv.employeeTotal > 0);
  y += 16;
  hline(y);
  label("Netto-Verdienst", AMOUNT_COL, y + 2, R - AMOUNT_COL - 2, "right");
  val(eur(r.net.netEarnings), AMOUNT_COL, y + 9, R - AMOUNT_COL - 2, "right", 9.5, true);

  // ------------------------------------------------------------------ Verdienstbescheinigung (Jahreswerte) + Netto-Be-/Abzüge
  y += 26;
  const vbW = 270;
  doc.font("Helvetica-Bold").fontSize(7).fillColor("#111827").text(`Verdienstbescheinigung (Jahreswerte ${p.year})`, L, y, { lineBreak: false });
  hline(y + 9, L, L + vbW, "#111827", 0.7);
  doc.font("Helvetica-Bold").fontSize(7).text("Netto-Bezüge/Netto-Abzüge", L + vbW + 12, y, { lineBreak: false });
  hline(y + 9, L + vbW + 12, AMOUNT_COL - 4, "#111827", 0.7);
  label("Betrag", AMOUNT_COL, y + 1, R - AMOUNT_COL - 2, "right");
  y += 13;
  const ya = r.ytdAfter;
  const left: [string, number][] = [
    ["Gesamt-Brutto", ya.grossTotal],
    ["Steuer-Brutto", ya.taxLaufend + ya.taxSonstig],
    ["Lohnsteuer", ya.incomeTax],
    ["Kirchensteuer", ya.churchTax],
    ["Solidaritätszuschlag", ya.solidarity],
    ["Steuerfreie Bezüge", ya.taxFree],
    ["Pauschalsteuer (AG)", ya.flatTax],
  ];
  const right: [string, number][] = [
    ["KV-Brutto", ya.kvGross],
    ["RV-Brutto", ya.rvGross],
    ["AV-Brutto", ya.avGross],
    ["PV-Brutto", ya.pvGross],
    ["SV-Beiträge AN", ya.svEmployee],
    ["Netto-Verdienst", ya.netPay],
    ["Auszahlung", ya.payout],
  ];
  left.forEach(([t, n], i) => {
    label(t, L + 2, y + i * 10 + 1);
    val(n ? eur(n) : "", L + 60, y + i * 10, 70, "right", 8);
  });
  vline(L + 135, y - 3, y + 72);
  right.forEach(([t, n], i) => {
    label(t, L + 140, y + i * 10 + 1);
    val(n ? eur(n) : "", L + 190, y + i * 10, 78, "right", 8);
  });
  const netLines = r.lines.filter((l) => !l.inGross || l.category === "SACHBEZUG");
  netLines.slice(0, 7).forEach((l, i) => {
    const sign = l.category === "NETTOBEZUG" ? "" : "-";
    val(l.code, L + vbW + 14, y + i * 10, 25, "left", 8);
    val(l.category === "SACHBEZUG" ? `${l.name} (Sachbezug)` : l.name, L + vbW + 40, y + i * 10, 150, "left", 8);
    val(`${sign}${eur(l.amount)}`, AMOUNT_COL, y + i * 10, R - AMOUNT_COL - 2, "right", 8.5);
  });
  vline(AMOUNT_COL - 4, y - 13, y + 75);
  y += 78;

  // ------------------------------------------------------------------ Fußbereich: Bank, AG-Kosten, Auszahlung
  hline(y, L, R, "#111827", 0.7);
  const iban = decryptString(m.bank.ibanEnc);
  label("Bank", L + 2, y + 3);
  val(m.bank.bankName ?? "", L + 2, y + 10, 160, "left", 8);
  label("Konto (IBAN / BIC)", L + 2, y + 22);
  val(iban ? `${iban.replace(/(.{4})/g, "$1 ").trim()}${m.bank.bic ? "  /  " + m.bank.bic : ""}` : "", L + 2, y + 29, 250, "left", 8);
  const fx = 262, fw = 58;
  label("SV-AG-Anteil", fx, y + 3, fw, "right");
  val(eur(r.employer.svEmployer), fx, y + 10, fw, "right", 8.5);
  label("Zus. AG-Kosten", fx + fw + 5, y + 3, fw, "right");
  val(eur(r.employer.additionalCosts), fx + fw + 5, y + 10, fw, "right", 8.5);
  label("Gesamtkosten", fx + 2 * (fw + 5), y + 3, fw, "right");
  val(eur(r.employer.totalCost), fx + 2 * (fw + 5), y + 10, fw, "right", 8.5);
  doc.rect(AMOUNT_COL - 4, y + 1, R - AMOUNT_COL + 4, 36).lineWidth(1).strokeColor("#111827").stroke();
  label("Auszahlungsbetrag", AMOUNT_COL, y + 5, R - AMOUNT_COL - 4, "right");
  val(eur(r.net.payout), AMOUNT_COL, y + 16, R - AMOUNT_COL - 4, "right", 12, true);
  y += 42;

  // Legende / Rechtliches
  hline(y, L, R, LINE, 0.4);
  const legend = [
    "St (Steuer): L = laufender Bezug, S = sonstiger Bezug, F = steuerfrei, P = pauschal versteuert (AG), N = Netto-Be-/Abzug.",
    "SV: L = laufendes Entgelt, E = Einmalzahlung, F = beitragsfrei. GB = Bestandteil des Gesamt-Brutto. Std = Stunden, Tage = Kalendertage, EUR = Euro.",
    `Berechnung: ${r.tax.papName ? `Lohnsteuer nach amtlichem Programmablaufplan ${r.tax.papName} ${r.tax.papVersion ?? ""}` : "Pauschsteuer, keine individuelle Lohnsteuer"}; Berechnungsengine ${r.engineVersion}. Dokument-ID ${p.id}${p.version > 1 ? `, Version ${p.version}` : ""}.`,
  ];
  legend.forEach((t, i) => doc.font("Helvetica").fontSize(5.5).fillColor(GRAY).text(t, L, y + 3 + i * 7, { width: W, lineBreak: false }));
  doc.font("Helvetica").fontSize(6).fillColor(GRAY).text("– Dies ist eine Entgeltbescheinigung nach § 108 Abs. 3 Satz 1 der Gewerbeordnung –", L, 815, { width: W, align: "center", lineBreak: false });

  doc.end();
  return done;
}

function unitLabel(u: string | null): string {
  if (!u) return "";
  return ({ STD: "Std", TAG: "Tage", EUR: "", KM: "km", STK: "Stk" } as Record<string, string>)[u] ?? u;
}

function hours(r: PayrollResult, kind: "base" | "overtime"): number | null {
  const lines = r.lines.filter((l) => l.unit === "STD" && l.percent === null && (kind === "base" ? ["GRUNDLOHN"].includes(l.category) : l.category === "MEHRARBEIT"));
  const s = lines.reduce((a, l) => a + (l.quantity ?? 0), 0);
  return s || null;
}
