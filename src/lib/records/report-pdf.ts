/**
 * PDF-Ausgabe der Exporte (DIN A4 quer): Tabelle mit Kopfzeile je Seite und Summenzeile. Passen die
 * Spalten nicht lesbar nebeneinander (z. B. alle Stammdaten), entsteht je Datensatz ein Datenblatt.
 */
import PDFDocument from "pdfkit";
import { concatChunks } from "@/lib/pdf/chunks";
import { isWinAnsi } from "@/lib/pdf/payslip-template";
import { cellText, type Table } from "./datasets";

const NAVY = "#0e1b2a", ORANGE = "#e39b2e", GREY = "#566577", LINE = "#dbe1e7";
const L = 36, R = 806, TOP = 76, BOTTOM = 556;
const PAD = 4;

/** Zeichen außerhalb der PDF-Standardschrift ersetzen (statt eines fehlerhaften Zeichens) */
const clean = (s: string) => (isWinAnsi(s) ? s : [...s].map((ch) => (isWinAnsi(ch) ? ch : "?")).join("")).replace(/\s+/g, " ");
const numeric = (t: string) => t === "eur" || t === "num" || t === "int";

export async function renderTablesPdf(tables: Table[], o: { company: string; subtitle: string; createdAt?: Date }): Promise<Uint8Array> {
  const created = o.createdAt ?? new Date();
  const doc = new PDFDocument({ size: "A4", layout: "landscape", margin: 0, bufferPages: true, info: { Title: tables.map((t) => t.title).join(", "), Author: o.company, CreationDate: created } });
  const chunks: Uint8Array[] = [];
  doc.on("data", (c: Uint8Array) => chunks.push(c));
  const done = new Promise<Uint8Array>((resolve, reject) => {
    doc.on("end", () => resolve(concatChunks(chunks) as unknown as Uint8Array));
    doc.on("error", reject);
  });
  const font = (bold: boolean, size: number, color = NAVY) => doc.font(bold ? "Helvetica-Bold" : "Helvetica").fontSize(size).fillColor(color);
  const write = (s: string, x: number, y: number, w: number, align: "left" | "right" = "left") => doc.text(fit(clean(s), w), x, y, { width: w, align, lineBreak: false });
  const fit = (s: string, w: number) => {
    if (doc.widthOfString(s) <= w) return s;
    let t = s;
    while (t.length > 1 && doc.widthOfString(`${t}…`) > w) t = t.slice(0, -1);
    return `${t}…`;
  };
  const head = (title: string) => {
    font(true, 15).text(clean(title), L, 30, { lineBreak: false });
    font(false, 8.5, GREY).text(clean([o.company, o.subtitle].filter(Boolean).join(" · ")), L, 50, { lineBreak: false });
    doc.moveTo(L, 66).lineTo(R, 66).lineWidth(1.2).strokeColor(ORANGE).stroke();
  };

  tables.forEach((t, index) => {
    if (index) doc.addPage();
    head(t.title);
    if (!t.rows.length) {
      font(false, 10, GREY).text("Keine Daten im gewählten Umfang.", L, TOP + 8, { lineBreak: false });
      return;
    }
    const cells = t.rows.map((r) => t.columns.map((c, i) => cellText(r[i], c.type)));
    // benötigte Breite je Spalte bei 8 pt
    font(true, 8);
    const headW = t.columns.map((c) => Math.max(...c.header.split(/\s+/).map((w) => doc.widthOfString(clean(w)))));
    font(false, 8);
    const natural = t.columns.map((c, i) => Math.min(190, Math.max(headW[i]!, ...cells.slice(0, 400).map((r) => doc.widthOfString(clean(r[i]!))))) + PAD * 2);
    const total = natural.reduce((s, w) => s + w, 0);
    const scale = Math.min(1, (R - L) / total);
    if (scale < 0.62 && t.columns.length > 12) return sheets(t, cells);
    const size = Math.max(5.6, 8 * scale), widths = natural.map((w) => (w * (R - L)) / Math.max(total, 1));
    // Spalten nicht unnötig breit ziehen
    if (total < R - L) natural.forEach((w, i) => { widths[i] = w + Math.min(30, (R - L - total) / natural.length); });
    const rowH = size + 5.5;
    let y = TOP;
    const headRow = () => {
      font(true, size, "#ffffff");
      const lines = t.columns.map((c, i) => wrap(clean(c.header), widths[i]! - PAD * 2));
      const h = Math.max(...lines.map((l) => l.length)) * (size + 1.5) + 6;
      doc.rect(L, y, widths.reduce((s, w) => s + w, 0), h).fill(NAVY);
      font(true, size, "#ffffff");
      let x = L;
      t.columns.forEach((c, i) => {
        lines[i]!.forEach((line, k) => doc.text(line, x + PAD, y + 3.5 + k * (size + 1.5), { width: widths[i]! - PAD * 2, align: numeric(c.type) ? "right" : "left", lineBreak: false }));
        x += widths[i]!;
      });
      y += h + 2;
    };
    const wrap = (s: string, w: number) => {
      const out: string[] = [];
      for (const word of s.split(" ")) {
        const last = out[out.length - 1];
        if (last !== undefined && doc.widthOfString(`${last} ${word}`) <= w) out[out.length - 1] = `${last} ${word}`;
        else out.push(fit(word, w));
      }
      return out.slice(0, 3);
    };
    headRow();
    const row = (values: string[], bold: boolean) => {
      if (y + rowH > BOTTOM) {
        doc.addPage();
        head(t.title);
        y = TOP;
        headRow();
      }
      font(bold, size);
      let x = L;
      t.columns.forEach((c, i) => {
        write(values[i]!, x + PAD, y + 2.5, widths[i]! - PAD * 2, numeric(c.type) ? "right" : "left");
        x += widths[i]!;
      });
      doc.moveTo(L, y + rowH).lineTo(x, y + rowH).lineWidth(bold ? 0.8 : 0.3).strokeColor(bold ? NAVY : LINE).stroke();
      y += rowH;
    };
    for (const r of cells) row(r, false);
    const sums = t.columns.map((c, i) => (c.type === "eur" && !["rate", "monthlySalary", "hourlyWage"].includes(c.id) ? t.rows.reduce((s, r) => s + Math.round(Number(r[i] ?? 0) * 100), 0) / 100 : null));
    if (sums.some((s) => s !== null) && t.rows.length > 1) row(t.columns.map((c, i) => (sums[i] !== null ? cellText(sums[i]!, "eur") : i === 0 ? "Summe" : "")), true);
  });

  /** Datenblätter: je Datensatz eine Seite, Angaben nach Gruppen in drei Spalten */
  function sheets(t: Table, cells: string[][]) {
    const nameAt = (r: string[]) => ["lastName", "firstName"].map((id) => r[t.columns.findIndex((c) => c.id === id)] ?? "").filter(Boolean).join(", ") || r[t.columns.findIndex((c) => c.id === "name")] || r[0]!;
    cells.forEach((r, n) => {
      if (n) {
        doc.addPage();
        head(t.title);
      }
      font(true, 13).text(clean(nameAt(r)), L, TOP, { lineBreak: false });
      const colW = (R - L - 40) / 3;
      let c = 0, y = TOP + 26;
      const next = (need: number) => {
        if (y + need <= BOTTOM) return;
        c++;
        y = TOP + 26;
        if (c > 2) {
          doc.addPage();
          head(t.title);
          c = 0;
        }
      };
      const groups = [...new Set(t.columns.map((x) => x.group))];
      for (const g of groups) {
        const list = t.columns.map((x, i) => ({ x, v: r[i]! })).filter((e) => e.x.group === g && e.v);
        if (!list.length) continue;
        next(34);
        if (g) {
          font(true, 9.5).text(clean(g), L + c * (colW + 20), y, { lineBreak: false });
          y += 14;
        }
        for (const { x, v } of list) {
          next(15);
          const left = L + c * (colW + 20);
          font(false, 8, GREY);
          write(x.header, left, y, colW * 0.42);
          font(false, 8.5);
          write(v, left + colW * 0.44, y - 0.4, colW * 0.56);
          doc.moveTo(left, y + 11.5).lineTo(left + colW, y + 11.5).lineWidth(0.3).strokeColor(LINE).stroke();
          y += 15;
        }
        y += 8;
      }
    });
  }

  const range = doc.bufferedPageRange();
  for (let i = 0; i < range.count; i++) {
    doc.switchToPage(range.start + i);
    font(false, 7.5, GREY).text(`Erstellt am ${created.toLocaleString("de-DE", { dateStyle: "medium", timeStyle: "short" })}`, L, 572, { lineBreak: false });
    font(false, 7.5, GREY).text(`Seite ${i + 1} von ${range.count}`, R - 120, 572, { width: 120, align: "right", lineBreak: false });
  }
  doc.end();
  return done;
}
