import { describe, expect, it } from "vitest";
import { renderPayslipPdf } from "@/lib/pdf/payslip";
import { calculatePayroll } from "@/lib/payroll/engine/calculate";
import { EMPTY_YTD } from "@/lib/payroll/engine/types";
import { PARAMS_2026 } from "@/lib/payroll/params/y2026";
import { encryptString } from "@/lib/crypto";
import { inflateSync } from "node:zlib";
import { PAYSLIP_TEXTS, resolvePayslipTemplate, validatePayslipTemplate } from "@/lib/pdf/payslip-template";

/** Sichtbarer Text einer PDF (Inhaltsströme entpacken, Hex-Zeichenketten der Standardschriften lesen) */
function pdfText(pdf: Buffer): string {
  const raw = pdf.toString("latin1");
  let out = "";
  const re = /stream\r?\n/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(raw))) {
    const start = m.index + m[0].length;
    const end = raw.indexOf("endstream", start);
    try {
      const content = inflateSync(pdf.subarray(start, end)).toString("latin1");
      for (const h of content.matchAll(/<([0-9a-f]+)>/gi)) out += new TextDecoder("windows-1252").decode(Buffer.from(h[1]!, "hex"));
      out += "\n";
    } catch {
      /* kein Inhaltsstrom (z. B. Bild) */
    }
  }
  return out;
}

describe("PDF-Lohnabrechnung", () => {
  const result = calculatePayroll({
    year: 2026, month: 3, params: PARAMS_2026,
    employee: { birthDate: "1995-12-31", entryDate: "2026-03-01" },
    employment: { employmentType: "MINIJOB", payType: "HOURLY", hourlyWage: 15.04 },
    tax: { taxClass: 1, factor: null, childAllowances: 0, denomination: "--", federalState: "HE", monthlyAllowance: 0, monthlyAddition: 0, minijobFlatTax: true, hasTaxId: true },
    sv: { kvKey: "6", rvKey: "1", avKey: "0", pvKey: "0", personGroup: "109", kvAdditionalRate: 0, numberOfChildren: 0, childrenUnder25: 0, midijob: false, u1Rate: 0, u2Rate: 0 },
    company: { u1Participation: false },
    items: [{ code: "102", name: "Stundenlohn Minijob", category: "GRUNDLOHN", unit: "STD", quantity: 36, rate: 15.04, taxTreatment: "LAUFEND", svTreatment: "LAUFEND", isAutomatic: true }],
    ytd: EMPTY_YTD,
  });
  const input = {
    payslip: { id: "t1", year: 2026, month: 3, version: 1, finalizedAt: new Date("2026-04-14T10:00:00Z") },
    result,
    master: {
      employee: { personnelNumber: "90001", firstName: "Max", lastName: "Muster", birthDate: "1995-12-31", street: "Musterstraße 1", zip: "65929", city: "Frankfurt am Main", entryDate: "2026-03-01", exitDate: null },
      employment: { employmentType: "MINIJOB", payType: "HOURLY", hourlyWage: 15.04, monthlySalary: null, weeklyHours: 9 },
      tax: { taxIdEnc: encryptString("86095742719"), taxClass: 1, factor: null, childAllowances: 0, denomination: "--", monthlyAllowance: 0, minijobFlatTax: true },
      sv: { svNumberEnc: encryptString("12311295M014"), healthInsurerName: "Knappschaft", kvAdditionalRate: 0, personGroup: "109", kvKey: "6", rvKey: "1", avKey: "0", pvKey: "0" },
      bank: { accountHolder: "Max Muster", ibanEnc: encryptString("DE02120300000000202051"), bic: "BYLADEM1001", bankName: "Demobank" },
    },
    company: { name: "Muster GmbH", street: "Beispielstraße 15", zip: "65812", city: "Bad Soden am Taunus" },
  };

  it("erzeugt eine einseitige DIN-A4-PDF", async () => {
    const pdf = await renderPayslipPdf(input);
    const s = pdf.toString("latin1");
    expect(s.startsWith("%PDF-1.7")).toBe(true);
    expect((s.match(/\/Type \/Page\b/g) ?? []).length).toBe(1);
    expect(s).toMatch(/\/MediaBox \[0 0 595\.28 841\.89\]/);
    expect(pdf.length).toBeGreaterThan(3000);
  });

  it("bleibt bei vielen Lohnarten und Netto-Be-/Abzügen einseitig", async () => {
    const many = {
      ...result,
      lines: [
        ...Array.from({ length: 15 }, (_, i) => ({ ...result.lines[0]!, code: String(100 + i), name: `Lohnart ${i + 1}` })),
        ...Array.from({ length: 10 }, (_, i) => ({ ...result.lines[0]!, code: String(900 + i), name: `Abzug ${i + 1}`, category: "NETTOABZUG" as const, inGross: false, taxFlag: "N", svFlag: "N" })),
      ],
    };
    const pdf = await renderPayslipPdf({ ...input, result: many, draft: true, payslip: { ...input.payslip, version: 2, correctionReason: "Nachberechnung Zuschläge" } });
    const s = pdf.toString("latin1");
    expect((s.match(/\/Type \/Page\b/g) ?? []).length).toBe(1);
  });

  it("ist stabil reproduzierbar (gleiche Eingaben → gleiche Dateigröße)", async () => {
    const a = await renderPayslipPdf(input);
    const b = await renderPayslipPdf(input);
    // pdfkit erzeugt eine zufällige Dokument-ID; Inhalt und Länge sind identisch
    expect(a.length).toBe(b.length);
  });

  describe("Bearbeitbare Vorlage", () => {
  it("füllt fehlende oder ungültige Angaben mit der Standardvorlage auf", () => {
    const t = resolvePayslipTemplate({ texts: { title: "  ", hTaxId: "Steuer-IdNr." }, design: { textColor: "rot", font: "Times" } as never });
    expect(t.texts.title).toBe(PAYSLIP_TEXTS.title.default);
    expect(t.texts.hTaxId).toBe("Steuer-IdNr.");
    expect(t.design.textColor).toBe("#000000");
    expect(t.design.font).toBe("Times");
    expect(resolvePayslipTemplate(null).message).toEqual([]);
  });

  it("prüft Vorlagen vor dem Speichern (Zeichen, Länge, Farben, Kontrast)", () => {
    const ok = validatePayslipTemplate({ texts: { title: "Gehaltsabrechnung", laCode: PAYSLIP_TEXTS.laCode.default }, message: "Frohe Weihnachten!\n\nBitte Adressänderungen melden.", design: { accentColor: "#1F3A5F", lineColor: "#8c8c8c" } });
    expect(ok.errors).toEqual([]);
    expect(ok.template).toEqual({ texts: { title: "Gehaltsabrechnung" }, message: "Frohe Weihnachten!\nBitte Adressänderungen melden.", design: { accentColor: "#1F3A5F" } });
    const bad = validatePayslipTemplate({ texts: { title: "x".repeat(201), footer: "Lohn ✓" }, message: "1\n2\n3", design: { textColor: "#dddddd", headerFill: "#000000" } });
    expect(bad.errors).toEqual(expect.arrayContaining([
      expect.stringMatching(/Titel: höchstens 200 Zeichen/), expect.stringMatching(/Fußzeile links: enthält Zeichen/),
      expect.stringMatching(/Mitteilung: höchstens 2 Zeilen/), expect.stringMatching(/Schriftfarbe ist auf weißem Papier zu hell/),
    ]));
  });

  it("übernimmt Texte, Mitteilung und Gestaltung in die PDF und bleibt einseitig", async () => {
    const standard = pdfText(await renderPayslipPdf(input));
    expect(standard).toContain("Abrechnung der Brutto-Netto-Bezüge");
    expect(standard).toContain("Sectron Lohn");

    const pdf = await renderPayslipPdf({
      ...input,
      draft: true,
      template: {
        texts: { title: "Gehaltsabrechnung", sPayout: "Überweisung", footer: "Muster GmbH – Personalabteilung", watermark: "VORSCHAU" },
        message: "Bitte Adressänderungen der Personalabteilung melden.",
        design: { font: "Times", accentColor: "#1f3a5f", headerFill: "#eef2f6", lineWidth: 0.8, showBank: false },
      },
    });
    const s = pdf.toString("latin1");
    expect((s.match(/\/Type \/Page\b/g) ?? []).length).toBe(1);
    expect(s).toContain("/BaseFont /Times-Roman");
    expect(s).not.toContain("/BaseFont /Helvetica");
    const text = pdfText(pdf);
    for (const t of ["Gehaltsabrechnung", "Überweisung", "Muster GmbH – Personalabteilung", "VORSCHAU", "Bitte Adressänderungen der Personalabteilung melden."]) expect(text).toContain(t);
    expect(text).not.toContain("Abrechnung der Brutto-Netto-Bezüge");
    expect(text).not.toContain("IBAN:");
  });
});
});
