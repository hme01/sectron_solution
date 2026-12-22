/**
 * Bearbeitbare Vorlage der PDF-Lohnabrechnung: Texte (Beschriftungen, Überschriften, Fußzeilen),
 * eine freie Mitteilung und Gestaltung (Schrift, Farben, Linien, Hinterlegung, Logo).
 *
 * Die Standardvorlage entspricht exakt dem bisherigen Layout – ohne Vorlage (Server-Version)
 * bleibt die PDF unverändert. Der Seitenaufbau (Positionen, Raster, eine Seite) ist fest;
 * zu lange Texte werden wie bisher automatisch verkleinert bzw. gekürzt.
 *
 * Rechtlich erforderliche Angaben (Beträge, Kennzeichen, Hinweise wie „Korrekturabrechnung“,
 * „Pauschsteuer“) sind nicht abschaltbar; nur ihre Beschriftungen sind änderbar.
 */
import { z } from "zod";

export const PAYSLIP_SOFTWARE_DEFAULT = "Sectron Lohn";

type TextDef = { default: string; label: string; group: TextGroup };
export type TextGroup = "Kopf" | "Stammdaten" | "Tage und Urlaub" | "Lohnarten" | "Steuer und Sozialversicherung" | "Summen" | "Jahreswerte" | "Netto-Be-/Abzüge" | "Bank" | "Fußzeile";

const t = (group: TextGroup, label: string, def: string): TextDef => ({ group, label, default: def });

/** Alle änderbaren Texte mit Standardwert und Beschreibung für den Editor */
export const PAYSLIP_TEXTS = {
  title: t("Kopf", "Titel", "Abrechnung der Brutto-Netto-Bezüge"),
  confidential: t("Kopf", "Vermerk über der Anschrift", "persönlich / vertraulich"),
  watermark: t("Kopf", "Wasserzeichen bei Entwürfen", "ENTWURF"),

  hPersNr: t("Stammdaten", "Personalnummer", "Pers.-Nr."),
  hDept: t("Stammdaten", "Abteilung", "Abteilung"),
  hCostCenter: t("Stammdaten", "Kostenstelle", "Kst.-St."),
  hSvNumber: t("Stammdaten", "Versicherungsnummer", "SV-Nummer"),
  hTaxId: t("Stammdaten", "Steuer-ID", "Steuer ID Nr."),
  hEntry: t("Stammdaten", "Eintritt", "Eintritt"),
  hExit: t("Stammdaten", "Austritt", "Austritt"),
  hBirth: t("Stammdaten", "Geburtsdatum", "Geb.datum"),
  hInsurer: t("Stammdaten", "Krankenkasse", "Kasse"),
  hTaxClass: t("Stammdaten", "Steuerklasse / Kinder", "St.Kl. (Faktor) / Kinder"),
  hPersonGroup: t("Stammdaten", "Personengruppe", "Personengruppe"),
  hKv: t("Stammdaten", "KV-Beitragssatz", "KV / AN-Beitrag KV"),
  hDenomination: t("Stammdaten", "Konfession", "Konfession"),
  hPv: t("Stammdaten", "PV-Zuschlag", "PV-Zuschlag"),
  hAllowance: t("Stammdaten", "Freibetrag", "Freibetrag mtl. / jährl."),
  hMidijob: t("Stammdaten", "Übergangsbereich", "Übergangsbereich"),
  hMfb: t("Stammdaten", "Mehrfachbeschäftigung", "MFB"),
  hAddition: t("Stammdaten", "Hinzurechnung", "Hinzurech. mtl. / jährl."),

  dSvDays: t("Tage und Urlaub", "SV-Tage", "SV-Tage"),
  dTaxDays: t("Tage und Urlaub", "Steuertage", "St.-Tage"),
  dMonthly: t("Tage und Urlaub", "Zeile monatlich", "monatlich"),
  dCumulative: t("Tage und Urlaub", "Zeile kumuliert", "kumuliert"),
  dBgr: t("Tage und Urlaub", "Beitragsgruppe", "BGR"),
  vCarry: t("Tage und Urlaub", "Urlaub Vorjahr", "Urlaub Vorjahr"),
  vTaken: t("Tage und Urlaub", "Urlaub im Monat", "Urlaub - monatlich genommen"),
  vEntitlement: t("Tage und Urlaub", "Urlaubsanspruch", "Urlaubsanspruch"),
  vRemaining: t("Tage und Urlaub", "Resturlaub", "Resturlaub"),

  laCode: t("Lohnarten", "Spalte Lohnart", "Lohnart"),
  laName: t("Lohnarten", "Spalte Bezeichnung", "Bezeichnung"),
  laQty: t("Lohnarten", "Spalte Menge", "bezahlte Menge"),
  laRate: t("Lohnarten", "Spalte Faktor", "Faktor"),
  laPercent: t("Lohnarten", "Spalte Zuschlag", "%-Zuschlag"),
  laTax: t("Lohnarten", "Spalte Steuer", "St*"),
  laSv: t("Lohnarten", "Spalte SV", "SV*"),
  laGb: t("Lohnarten", "Spalte Gesamtbrutto", "GB*"),
  laAmount: t("Lohnarten", "Spalte Betrag", "Betrag"),

  taxSvHeading: t("Steuer und Sozialversicherung", "Überschrift", "Steuer / Sozialversicherung"),
  tTaxGross: t("Steuer und Sozialversicherung", "Steuer-Brutto", "Steuer - Brutto"),
  tIncomeTax: t("Steuer und Sozialversicherung", "Lohnsteuer", "Lohnsteuer"),
  tChurch: t("Steuer und Sozialversicherung", "Kirchensteuer", "Kirchensteuer"),
  tSoli: t("Steuer und Sozialversicherung", "Solidaritätszuschlag", "SolZ"),
  tKvGross: t("Steuer und Sozialversicherung", "KV-Brutto", "KV - Brutto"),
  tPvGross: t("Steuer und Sozialversicherung", "PV-Brutto", "PV - Brutto"),
  tTaxTotal: t("Steuer und Sozialversicherung", "Summe Steuern", "Steuerrechtl. Abzüge"),
  tRvGross: t("Steuer und Sozialversicherung", "RV-Brutto", "RV - Brutto"),
  tAvGross: t("Steuer und Sozialversicherung", "AV-Brutto", "AV - Brutto"),
  tKv: t("Steuer und Sozialversicherung", "KV-Beitrag", "KV - Beitrag"),
  tPv: t("Steuer und Sozialversicherung", "PV-Beitrag", "PV - Beitrag"),
  tRv: t("Steuer und Sozialversicherung", "RV-Beitrag", "RV - Beitrag"),
  tAv: t("Steuer und Sozialversicherung", "AV-Beitrag", "AV - Beitrag"),
  tSvTotal: t("Steuer und Sozialversicherung", "Summe Sozialversicherung", "SV - rechtl. Abzüge"),
  grandTotal: t("Steuer und Sozialversicherung", "Hinweis Jahressumme", "Gesamtsumme"),

  sGross: t("Summen", "Gesamtbrutto", "Gesamtbrutto"),
  sNet: t("Summen", "Nettoentgelt", "Nettoentgelt"),
  sNetItems: t("Summen", "Summe Netto-Be-/Abzüge", "Summe Netto Be-/Abzüge"),
  sPayout: t("Summen", "Auszahlungsbetrag", "Auszahlungsbetrag"),

  yHeading: t("Jahreswerte", "Überschrift", "Aufgelaufene Jahreswerte"),
  yVwl: t("Jahreswerte", "Vermögenswirksame Leistungen", "VWL - Gesamt"),
  yBav: t("Jahreswerte", "Betriebliche Altersversorgung", "Betriebl. Altersversorgung"),

  nNo: t("Netto-Be-/Abzüge", "Spalte Nummer", "Nr."),
  nHeading: t("Netto-Be-/Abzüge", "Überschrift", "Netto - Bezüge / Netto - Abzüge"),

  bIban: t("Bank", "IBAN", "IBAN"),
  bBic: t("Bank", "BIC", "BIC"),
  bBank: t("Bank", "Bank", "Bank"),

  fPartial: t("Fußzeile", "Fußnote Teilmonat", "Teilmonatsentgelt: Es wird die Tageslohnsteuertabelle angewandt und/oder die automatische Lohnartenkürzung durchgeführt."),
  fLegend1: t("Fußzeile", "Legende Zeile 1", "E=Einmalbezug, F=Frei, F/L=Teilweise frei (SFN-Zuschlag), L=Laufender Bezug, P=Pauschale Versteuerung, S=Sonstiger Bezug,"),
  fLegend2: t("Fußzeile", "Legende Zeile 2", "GB=Gesamtbrutto, J=Mit Auswirkung auf das Gesamtbrutto, N=Ohne Auswirkung auf das Gesamtbrutto"),
  fLegal: t("Fußzeile", "Rechtlicher Hinweis", "Entgeltbescheinigung nach § 108 Absatz 3 Satz 1 der Gewerbeordnung"),
  footer: t("Fußzeile", "Fußzeile links", PAYSLIP_SOFTWARE_DEFAULT),
} as const satisfies Record<string, TextDef>;

export type PayslipTextKey = keyof typeof PAYSLIP_TEXTS;
export type PayslipTexts = Record<PayslipTextKey, string>;

export const PAYSLIP_FONTS = {
  Helvetica: { label: "Helvetica (Standard, serifenlos)", regular: "Helvetica", bold: "Helvetica-Bold", capHeight: 0.718 },
  Times: { label: "Times (Serifenschrift)", regular: "Times-Roman", bold: "Times-Bold", capHeight: 0.662 },
  Courier: { label: "Courier (Schreibmaschine)", regular: "Courier", bold: "Courier-Bold", capHeight: 0.571 },
} as const;
export type PayslipFont = keyof typeof PAYSLIP_FONTS;

export const LOGO_SIZES = { S: { label: "klein", height: 20 }, M: { label: "mittel", height: 30 }, L: { label: "groß", height: 35 } } as const;
export const LINE_WIDTHS = { 0.3: "fein", 0.5: "normal", 0.8: "kräftig" } as const;

export interface PayslipDesign {
  font: PayslipFont;
  /** Schriftfarbe für alle Werte und Beschriftungen */
  textColor: string;
  /** Farbe der Rasterlinien */
  lineColor: string;
  /** Titel, Abschnittsüberschriften und Summen-Beschriftungen */
  accentColor: string;
  /** Hinterlegung der Tabellenköpfe; leer = keine */
  headerFill: string;
  lineWidth: number;
  logoShow: boolean;
  logoSize: keyof typeof LOGO_SIZES;
  logoAlign: "left" | "center" | "right";
  showVacation: boolean;
  showBank: boolean;
}

export const DEFAULT_PAYSLIP_DESIGN: PayslipDesign = {
  font: "Helvetica", textColor: "#000000", lineColor: "#8c8c8c", accentColor: "#000000", headerFill: "", lineWidth: 0.5,
  logoShow: true, logoSize: "M", logoAlign: "left", showVacation: true, showBank: true,
};

/** Gespeicherte Vorlage: nur Abweichungen vom Standard (leere/fehlende Texte = Standardtext). */
export interface PayslipTemplateInput {
  texts?: Partial<Record<string, string>>;
  /** Freie Mitteilung an alle Mitarbeiter (max. 2 Zeilen, im Hinweisfeld rechts) */
  message?: string;
  design?: Partial<PayslipDesign>;
  updatedAt?: string | null;
}

export interface PayslipTemplate {
  texts: PayslipTexts;
  message: string[];
  design: PayslipDesign;
}

const MAX_TEXT = 200;
export const MAX_MESSAGE_LINES = 2;
const MAX_MESSAGE_LINE = 140;
const color = z.string().regex(/^#[0-9a-fA-F]{6}$/);

const designSchema = z.object({
  font: z.enum(Object.keys(PAYSLIP_FONTS) as [PayslipFont, ...PayslipFont[]]),
  textColor: color,
  lineColor: color,
  accentColor: color,
  headerFill: z.union([color, z.literal("")]),
  lineWidth: z.number().min(0.2).max(1.5),
  logoShow: z.boolean(),
  logoSize: z.enum(["S", "M", "L"]),
  logoAlign: z.enum(["left", "center", "right"]),
  showVacation: z.boolean(),
  showBank: z.boolean(),
});

/** Zerlegt die Mitteilung in höchstens 2 Zeilen (leere Zeilen entfallen). */
export function messageLines(message: string | undefined | null): string[] {
  return (message ?? "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean).slice(0, MAX_MESSAGE_LINES).map((l) => l.slice(0, MAX_MESSAGE_LINE));
}

/**
 * Ergänzt eine (ggf. unvollständige oder ältere) gespeicherte Vorlage um die Standardwerte.
 * Ungültige Einzelwerte fallen auf den Standard zurück – eine PDF entsteht immer.
 */
export function resolvePayslipTemplate(input?: PayslipTemplateInput | null): PayslipTemplate {
  const texts = {} as PayslipTexts;
  for (const key of Object.keys(PAYSLIP_TEXTS) as PayslipTextKey[]) {
    const custom = input?.texts?.[key];
    texts[key] = typeof custom === "string" && custom.trim() !== "" ? custom.trim().slice(0, MAX_TEXT) : PAYSLIP_TEXTS[key].default;
  }
  const design = { ...DEFAULT_PAYSLIP_DESIGN };
  for (const [key, value] of Object.entries(input?.design ?? {})) {
    const field = designSchema.shape[key as keyof PayslipDesign];
    if (field?.safeParse(value).success) (design as Record<string, unknown>)[key] = value;
  }
  return { texts, message: messageLines(input?.message), design };
}

/** Prüft eine Vorlage vor dem Speichern (deutsche Meldungen); gibt die bereinigte Fassung zurück. */
export function validatePayslipTemplate(input: PayslipTemplateInput): { template: PayslipTemplateInput; errors: string[] } {
  const errors: string[] = [];
  const texts: Record<string, string> = {};
  for (const [key, value] of Object.entries(input.texts ?? {})) {
    if (!(key in PAYSLIP_TEXTS) || typeof value !== "string") continue;
    const v = value.trim();
    if (v === "" || v === PAYSLIP_TEXTS[key as PayslipTextKey].default) continue;
    if (v.length > MAX_TEXT) errors.push(`${PAYSLIP_TEXTS[key as PayslipTextKey].label}: höchstens ${MAX_TEXT} Zeichen.`);
    // Standardschriften der PDF kennen nur westeuropäische Zeichen (Windows-1252)
    else if (!isWinAnsi(v)) errors.push(`${PAYSLIP_TEXTS[key as PayslipTextKey].label}: enthält Zeichen, die in der PDF-Schrift nicht vorkommen.`);
    else texts[key] = v;
  }
  const rawLines = (input.message ?? "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (rawLines.length > MAX_MESSAGE_LINES) errors.push(`Mitteilung: höchstens ${MAX_MESSAGE_LINES} Zeilen.`);
  if (rawLines.some((l) => l.length > MAX_MESSAGE_LINE)) errors.push(`Mitteilung: höchstens ${MAX_MESSAGE_LINE} Zeichen je Zeile.`);
  if (!isWinAnsi(rawLines.join(""))) errors.push("Mitteilung: enthält Zeichen, die in der PDF-Schrift nicht vorkommen.");
  const design = designSchema.partial().safeParse(input.design ?? {});
  if (!design.success) errors.push("Gestaltung: ungültige Angabe (Farben als #RRGGBB).");
  const d = design.success ? design.data : {};
  // Lesbarkeit: Text und Hinterlegung brauchen Kontrast
  const full = { ...DEFAULT_PAYSLIP_DESIGN, ...d };
  if (full.headerFill && contrast(full.headerFill, full.textColor) < 4.5) errors.push("Gestaltung: Die Hinterlegung der Tabellenköpfe ist zu dunkel für die Schriftfarbe (Kontrast unter 4,5:1).");
  if (contrast("#ffffff", full.textColor) < 4.5) errors.push("Gestaltung: Die Schriftfarbe ist auf weißem Papier zu hell (Kontrast unter 4,5:1).");
  if (contrast("#ffffff", full.accentColor) < 3) errors.push("Gestaltung: Die Akzentfarbe ist auf weißem Papier zu hell.");
  const diff: Partial<PayslipDesign> = {};
  for (const [k, v] of Object.entries(d)) if (DEFAULT_PAYSLIP_DESIGN[k as keyof PayslipDesign] !== v) (diff as Record<string, unknown>)[k] = v;
  return { template: { texts, message: rawLines.join("\n"), design: diff }, errors };
}

/** Zeichen der PDF-Standardschriften (WinAnsi / Windows-1252) */
export function isWinAnsi(s: string): boolean {
  for (const ch of s) {
    const c = ch.codePointAt(0)!;
    if ((c >= 0x20 && c <= 0x7e) || (c >= 0xa0 && c <= 0xff)) continue;
    if ("€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ".includes(ch)) continue;
    return false;
  }
  return true;
}

function luminance(hex: string): number {
  const v = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * v[0]! + 0.7152 * v[1]! + 0.0722 * v[2]!;
}
/** Kontrastverhältnis nach WCAG */
export function contrast(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p) as [number, number];
  return (x + 0.05) / (y + 0.05);
}
