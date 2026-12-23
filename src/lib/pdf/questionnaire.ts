/**
 * Ausfüllbarer Personalfragebogen (PDF-Formular) als Vorlage für den Datenimport.
 * Am Bildschirm ausgefüllt wird er vollständig erkannt; die Feldnamen entsprechen den
 * Feldern des Imports.
 */
import PDFDocument from "pdfkit";
import { concatChunks } from "./chunks";
import { DENOMINATIONS, EMPLOYMENT_TYPES } from "@/lib/payroll/sv-keys";
import { FEDERAL_STATES } from "@/lib/payroll/params/types";

interface Field {
  name: string;
  label: string;
  options?: string[];
}

export const QUESTIONNAIRE_SECTIONS: { title: string; fields: Field[] }[] = [
  {
    title: "Persönliche Angaben",
    fields: [
      { name: "salutation", label: "Anrede", options: ["Herr", "Frau", "divers"] },
      { name: "firstName", label: "Vorname" },
      { name: "lastName", label: "Nachname" },
      { name: "birthDate", label: "Geburtsdatum (TT.MM.JJJJ)" },
      { name: "street", label: "Straße und Hausnummer" },
      { name: "zip", label: "PLZ" },
      { name: "city", label: "Wohnort" },
      { name: "email", label: "E-Mail" },
      { name: "phone", label: "Telefon" },
    ],
  },
  {
    title: "Beschäftigung",
    fields: [
      { name: "entryDate", label: "Eintrittsdatum (TT.MM.JJJJ)" },
      { name: "employmentType", label: "Beschäftigungsart", options: Object.values(EMPLOYMENT_TYPES).map((v) => v.split(" (")[0]!) },
      { name: "jobTitle", label: "Tätigkeit" },
      { name: "weeklyHours", label: "Wochenstunden" },
      { name: "payType", label: "Vergütungsart", options: ["Monatsgehalt", "Stundenlohn"] },
      { name: "monthlySalary", label: "Monatsgehalt (brutto, Euro)" },
      { name: "hourlyWage", label: "Stundenlohn (brutto, Euro)" },
      { name: "vacationDays", label: "Urlaubstage pro Jahr" },
    ],
  },
  {
    title: "Steuer",
    fields: [
      { name: "taxId", label: "Steuer-Identifikationsnummer" },
      { name: "taxClass", label: "Steuerklasse", options: ["1", "2", "3", "4", "5", "6"] },
      { name: "childAllowances", label: "Kinderfreibeträge" },
      { name: "denomination", label: "Konfession", options: ["keine", ...Object.keys(DENOMINATIONS).filter((k) => k !== "--")] },
      { name: "federalState", label: "Bundesland", options: Object.values(FEDERAL_STATES) as string[] },
    ],
  },
  {
    title: "Sozialversicherung",
    fields: [
      { name: "svNumber", label: "Sozialversicherungsnummer" },
      { name: "insuranceStatus", label: "Versicherungsstatus", options: ["gesetzlich", "privat", "freiwillig"] },
      { name: "insurer", label: "Krankenkasse" },
      { name: "children", label: "Anzahl Kinder" },
      { name: "childrenUnder25", label: "davon unter 25 Jahren" },
      { name: "multipleEmployment", label: "Weitere Beschäftigung", options: ["nein", "ja"] },
    ],
  },
  {
    title: "Bankverbindung",
    fields: [
      { name: "accountHolder", label: "Kontoinhaber" },
      { name: "iban", label: "IBAN" },
      { name: "bic", label: "BIC" },
      { name: "bankName", label: "Kreditinstitut" },
    ],
  },
];

export function renderQuestionnaire(input: { companyName: string; values?: Record<string, string> }): Promise<Buffer> {
  const doc = new PDFDocument({ size: "A4", margin: 0, info: { Title: "Personalfragebogen", Author: input.companyName } });
  const chunks: Buffer[] = [];
  doc.on("data", (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on("end", () => resolve(concatChunks(chunks)));
    doc.on("error", reject);
  });
  const L = 45;
  const R = 550;
  const FIELD_X = 250;
  doc.font("Helvetica");
  doc.initForm();
  doc.font("Helvetica-Bold").fontSize(16).fillColor("#0b1f33").text("Personalfragebogen", L, 40, { lineBreak: false });
  doc.font("Helvetica").fontSize(9).fillColor("#4b5563").text(input.companyName, L, 62, { lineBreak: false });
  doc.text("Bitte vollständig ausfüllen – am besten direkt am Bildschirm. Nicht Zutreffendes leer lassen.", L, 76, { lineBreak: false });
  let y = 100;
  for (const section of QUESTIONNAIRE_SECTIONS) {
    if (y + 44 > 800) {
      doc.addPage();
      y = 45;
    }
    doc.font("Helvetica-Bold").fontSize(11).fillColor("#0b1f33").text(section.title, L, y, { lineBreak: false });
    doc.moveTo(L, y + 15).lineTo(R, y + 15).lineWidth(0.8).strokeColor("#f59e0b").stroke();
    y += 24;
    for (const f of section.fields) {
      if (y + 18 > 800) {
        doc.addPage();
        y = 45;
      }
      doc.font("Helvetica").fontSize(9.5).fillColor("#111827").text(`${f.label}:`, L, y + 3, { lineBreak: false });
      doc.rect(FIELD_X - 1, y - 1, R - FIELD_X + 2, 17).lineWidth(0.4).strokeColor("#9ca3af").stroke();
      const value = input.values?.[f.name];
      const opts = { fontSize: 9.5, ...(value !== undefined ? { value, defaultValue: value } : {}) };
      if (f.options) doc.formCombo(f.name, FIELD_X, y, R - FIELD_X, 15, { ...opts, select: ["", ...f.options], edit: true });
      else doc.formText(f.name, FIELD_X, y, R - FIELD_X, 15, opts);
      y += 20;
    }
    y += 6;
  }
  if (y + 50 > 800) {
    doc.addPage();
    y = 45;
  }
  doc.font("Helvetica").fontSize(9.5).fillColor("#111827").text("Ich versichere, dass die Angaben richtig sind.", L, y + 8, { lineBreak: false });
  doc.moveTo(L, y + 44).lineTo(L + 220, y + 44).lineWidth(0.5).strokeColor("#111827").stroke();
  doc.fontSize(8).fillColor("#4b5563").text("Datum, Unterschrift", L, y + 47, { lineBreak: false });
  doc.end();
  return done;
}
