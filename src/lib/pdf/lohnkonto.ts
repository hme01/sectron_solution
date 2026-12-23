/**
 * Lohnkonto / Jahresübersicht je Mitarbeiter (DIN A4 quer) aus den abgeschlossenen
 * Abrechnungen eines Kalenderjahres – Kopfdaten nach § 4 LStDV sowie Monatswerte
 * für Steuer und Sozialversicherung mit Jahressummen.
 */
import PDFDocument from "pdfkit";
import { concatChunks } from "./chunks";
import type { PayrollResult } from "@/lib/payroll/engine/types";

export interface LohnkontoInput {
  year: number;
  company: { name: string; street?: string | null; zip?: string | null; city?: string | null; taxNumber?: string | null; betriebsnummer?: string | null };
  employee: {
    personnelNumber: string; firstName: string; lastName: string; birthDate: string; street?: string | null; zip?: string | null; city?: string | null;
    entryDate: string; exitDate?: string | null; taxId?: string | null; taxClass?: number | null; childAllowances?: number | null; denomination?: string | null;
    svNumber?: string | null; healthInsurer?: string | null; contributionGroupKey?: string | null; personGroup?: string | null;
  };
  months: Array<{ month: number; version: number; finalizedAt: Date | null; result: PayrollResult }>;
  createdAt: Date;
}

const MONTHS = ["Jan", "Feb", "Mär", "Apr", "Mai", "Jun", "Jul", "Aug", "Sep", "Okt", "Nov", "Dez"];
const eur = (v: number) => (v ? v.toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : "");
const dmy = (iso?: string | null) => (iso ? `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}` : "");

export async function renderLohnkontoPdf(input: LohnkontoInput): Promise<Buffer> {
  const doc = new PDFDocument({ size: "A4", layout: "landscape", margin: 0, info: { Title: `Lohnkonto ${input.year} – ${input.employee.lastName}, ${input.employee.firstName}`, Author: input.company.name, CreationDate: input.createdAt } });
  const chunks: Buffer[] = [];
  doc.on("data", (b: Buffer) => chunks.push(b));
  const done = new Promise<Buffer>((resolve) => doc.on("end", () => resolve(concatChunks(chunks))));
  const L = 30, R = 812;
  const text = (t: string, x: number, y: number, o: { w?: number; size?: number; bold?: boolean; align?: "left" | "right" | "center"; color?: string } = {}) =>
    doc.font(o.bold ? "Helvetica-Bold" : "Helvetica").fontSize(o.size ?? 7.5).fillColor(o.color ?? "#111827").text(t, x, y, { width: o.w, align: o.align ?? "left", lineBreak: false });

  text(`Lohnkonto ${input.year}`, L, 26, { size: 14, bold: true });
  text(`${input.company.name}${input.company.city ? " · " + [input.company.zip, input.company.city].filter(Boolean).join(" ") : ""}`, L, 46, { size: 8.5 });
  text(`Steuernummer ${input.company.taxNumber ?? "–"} · Betriebsnummer ${input.company.betriebsnummer ?? "–"}`, L, 58, { size: 7.5, color: "#6b7280" });
  text(`Erstellt ${input.createdAt.toLocaleDateString("de-DE", { timeZone: "Europe/Berlin" })}`, R - 200, 30, { w: 200, align: "right", size: 8 });

  const e = input.employee;
  const head: [string, string][] = [
    ["Pers.-Nr.", e.personnelNumber], ["Name", `${e.lastName}, ${e.firstName}`], ["Geburtsdatum", dmy(e.birthDate)],
    ["Anschrift", [e.street, [e.zip, e.city].filter(Boolean).join(" ")].filter(Boolean).join(", ")],
    ["Eintritt / Austritt", `${dmy(e.entryDate)}${e.exitDate ? " / " + dmy(e.exitDate) : ""}`], ["Steuer-ID", e.taxId ?? ""],
    ["StKl / ZKF / Konf.", `${e.taxClass ?? ""} / ${e.childAllowances ?? 0} / ${e.denomination ?? "--"}`], ["SV-Nummer", e.svNumber ?? ""],
    ["Krankenkasse", e.healthInsurer ?? ""], ["BGRS / PGRS", `${e.contributionGroupKey ?? ""} / ${e.personGroup ?? ""}`],
  ];
  head.forEach(([k, v], i) => {
    const x = L + (i % 5) * 157;
    const y = 78 + Math.floor(i / 5) * 22;
    text(k, x, y, { size: 6, color: "#6b7280" });
    text(v, x, y + 8, { w: 150, size: 8 });
  });

  const cols: Array<{ label: string; get: (r: PayrollResult) => number | string; w: number }> = [
    { label: "Monat", get: () => "", w: 38 },
    { label: "Gesamtbrutto", get: (r) => r.totals.grossTotal, w: 56 },
    { label: "St-Brutto lfd.", get: (r) => (r.taxMethod === "INDIVIDUAL" ? r.totals.taxLaufend : 0), w: 54 },
    { label: "Sonst. Bezüge", get: (r) => (r.taxMethod === "INDIVIDUAL" ? r.totals.taxSonstig : 0), w: 50 },
    { label: "Steuerfrei", get: (r) => r.totals.taxFree, w: 46 },
    { label: "Lohnsteuer", get: (r) => r.tax.incomeTax + r.tax.incomeTaxOther, w: 48 },
    { label: "Soli", get: (r) => r.tax.solidarity + r.tax.solidarityOther, w: 36 },
    { label: "KiSt", get: (r) => r.tax.churchTax + r.tax.churchTaxOther, w: 38 },
    { label: "Pauschst. AG", get: (r) => r.employer.flatTaxMinijob + (r.employer.flatTaxShortTerm ?? 0) + r.employer.flatTaxOther, w: 46 },
    { label: "SV-Tg", get: (r) => String(r.period.svDays), w: 26 },
    { label: "KV-Brutto", get: (r) => r.sv.kv.gross, w: 48 },
    { label: "RV-Brutto", get: (r) => r.sv.rv.gross, w: 48 },
    { label: "SV AN", get: (r) => r.sv.employeeTotal, w: 44 },
    { label: "SV AG", get: (r) => r.sv.employerTotal, w: 44 },
    { label: "Umlagen", get: (r) => r.employer.u1 + r.employer.u2 + r.employer.insolvency, w: 40 },
    { label: "Netto", get: (r) => r.net.netEarnings, w: 50 },
    { label: "Auszahlung", get: (r) => r.net.payout, w: 50 },
  ];
  let y = 136;
  doc.rect(L, y - 3, R - L, 14).fill("#f3f4f6");
  let x = L;
  for (const c of cols) {
    text(c.label, x + 2, y, { w: c.w - 4, size: 6.3, bold: true, align: c.label === "Monat" ? "left" : "right" });
    x += c.w;
  }
  y += 16;
  const totals = new Array(cols.length).fill(0) as number[];
  for (let m = 1; m <= 12; m++) {
    const row = input.months.find((r) => r.month === m);
    x = L;
    cols.forEach((c, i) => {
      if (i === 0) text(`${MONTHS[m - 1]}${row && row.version > 1 ? ` (V${row.version})` : ""}`, x + 2, y, { w: c.w - 4 });
      else if (row) {
        const v = c.get(row.result);
        if (typeof v === "number") totals[i] += Math.round(v * 100);
        else totals[i] += Number(v) * 100;
        text(typeof v === "number" ? eur(v) : v, x + 2, y, { w: c.w - 4, align: "right" });
      }
      x += c.w;
    });
    doc.moveTo(L, y + 11).lineTo(R, y + 11).lineWidth(0.3).strokeColor("#d1d5db").stroke();
    y += 15;
  }
  doc.moveTo(L, y - 2).lineTo(R, y - 2).lineWidth(0.8).strokeColor("#111827").stroke();
  x = L;
  cols.forEach((c, i) => {
    if (i === 0) text("Summe", x + 2, y + 2, { w: c.w - 4, bold: true });
    else text(c.label === "SV-Tg" ? String(totals[i]! / 100) : eur(totals[i]! / 100), x + 2, y + 2, { w: c.w - 4, align: "right", bold: true });
    x += c.w;
  });
  y += 24;
  text("Grundlage: abgeschlossene Abrechnungen (bei Korrekturen die jeweils gültige Version). Lohnsteuer nach amtlichem Programmablaufplan; Pauschsteuern trägt der Arbeitgeber.", L, y, { size: 6.5, color: "#6b7280" });
  text("Elektronisch übermittelte Lohnsteuerbescheinigungen und Sozialversicherungsmeldungen sind nicht Bestandteil dieser Übersicht.", L, y + 9, { size: 6.5, color: "#6b7280" });
  doc.end();
  return done;
}
