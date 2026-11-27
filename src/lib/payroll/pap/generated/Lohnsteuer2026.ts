/* eslint-disable */
// @ts-nocheck – generierter Code, Ausdrücke 1:1 aus dem amtlichen PAP übernommen
/**
 * AUTOMATISCH GENERIERT aus Lohnsteuer2026.xml – NICHT MANUELL BEARBEITEN.
 * Quelle: Bundesministerium der Finanzen / ITZBund, Programmablaufplan Lohnsteuer2026 (Version 1.0, Stand 2025-10-23 12:40)
 * SHA-256 der XML-Quelle: 24df202e5176d7b8cfd9872fa7a4f54a20333277224cdc236c8ad069bcdcff34
 * Generator: scripts/pap/generate-pap.ts
 */
import { BigDecimal } from "../bigdecimal";

export const PAP_META = { name: "Lohnsteuer2026", version: "1.0", stand: "2025-10-23 12:40", sourceSha256: "24df202e5176d7b8cfd9872fa7a4f54a20333277224cdc236c8ad069bcdcff34" } as const;

export interface Lohnsteuer2026Input {
  /** 1, wenn die Anwendung des Faktorverfahrens gewählt wurden (nur in Steuerklasse IV) */
  af?: number;
  /** Auf die Vollendung des 64. Lebensjahres folgende Kalenderjahr (erforderlich, wenn ALTER1=1) */
  AJAHR?: number;
  /** 1, wenn das 64. Lebensjahr zu Beginn des Kalenderjahres vollendet wurde, in dem der Lohnzahlungszeitraum endet (§ 24 a EStG), sonst = 0 */
  ALTER1?: number;
  /** Merker für die Vorsorgepauschale 0 = der Arbeitnehmer ist in der Arbeitslosenversicherung pflichtversichert; es gilt die allgemeine Beitragsbemessungsgrenze 1 = wenn nicht 0 */
  ALV?: number;
  /** eingetragener Faktor mit drei Nachkommastellen */
  f?: number;
  /** Jahresfreibetrag für die Ermittlung der Lohnsteuer für die sonstigen Bezüge sowie für Vermögensbeteiligungen nach § 19a Absatz 1 und 4 EStG nach Maßgabe der elektronischen Lohnsteuerabzugsmerkmale nach § 39e EStG oder der Eintragung auf der Bescheinigung für den Lohnsteuerabzug 2026 in Cent (ggf. 0) */
  JFREIB?: BigDecimal;
  /** Jahreshinzurechnungsbetrag für die Ermittlung der Lohnsteuer für die sonstigen Bezüge sowie für Vermögensbeteiligungen nach § 19a Absatz 1 und 4 EStG nach Maßgabe der elektronischen Lohnsteuerabzugsmerkmale nach § 39e EStG oder der Eintragung auf der Bescheinigung für den Lohnsteuerabzug 2026 in Cent (ggf. 0) */
  JHINZU?: BigDecimal;
  /** Voraussichtlicher Jahresarbeitslohn ohne sonstige Bezüge (d.h. auch ohne die zu besteuernden Vorteile bei Vermögensbeteiligungen, § 19a Absatz 4 EStG) in Cent. Anmerkung: Die Eingabe dieses Feldes (ggf. 0) ist erforderlich bei Eingaben zu sonstigen Bezügen (Feld SONSTB). Sind in einem vorangegangenen Abrechnungszeitraum bereits sonstige Bezüge gezahlt worden, so sind sie dem voraussichtlichen Jahresarbeitslohn hinzuzurechnen. Gleiches gilt für zu besteuernde Vorteile bei Vermögensbeteiligungen (§ 19a Absatz 4 EStG). */
  JRE4?: BigDecimal;
  /** In JRE4 enthaltene Entschädigungen nach § 24 Nummer 1 EStG und zu besteuernde Vorteile bei Vermögensbeteiligungen (§ 19a Absatz 4 EStG) in Cent */
  JRE4ENT?: BigDecimal;
  /** In JRE4 enthaltene Versorgungsbezüge in Cent (ggf. 0) */
  JVBEZ?: BigDecimal;
  /** Merker für die Vorsorgepauschale 0 = der Arbeitnehmer ist in der gesetzlichen Rentenversicherung oder einer berufsständischen Versorgungseinrichtung pflichtversichert oder bei Befreiung von der Versicherungspflicht freiwillig versichert; es gilt die allgemeine Beitragsbemessungsgrenze 1 = wenn nicht 0 */
  KRV?: number;
  /** Kassenindividueller Zusatzbeitragssatz bei einem gesetzlich krankenversicherten Arbeitnehmer in Prozent (bspw. 2,50 für 2,50 %) mit 2 Dezimalstellen. Es ist der volle Zusatzbeitragssatz anzugeben. Die Aufteilung in Arbeitnehmer- und Arbeitgeber- anteil erfolgt im Programmablauf. */
  KVZ?: BigDecimal;
  /** Lohnzahlungszeitraum: 1 = Jahr 2 = Monat 3 = Woche 4 = Tag */
  LZZ?: number;
  /** Der als elektronisches Lohnsteuerabzugsmerkmal für den Arbeitgeber nach § 39e EStG festgestellte oder in der Bescheinigung für den Lohnsteuerabzug 2026 eingetragene Freibetrag für den Lohnzahlungszeitraum in Cent */
  LZZFREIB?: BigDecimal;
  /** Der als elektronisches Lohnsteuerabzugsmerkmal für den Arbeitgeber nach § 39e EStG festgestellte oder in der Bescheinigung für den Lohnsteuerabzug 2026 eingetragene Hinzurechnungsbetrag für den Lohnzahlungszeitraum in Cent */
  LZZHINZU?: BigDecimal;
  /** Nicht zu besteuernde Vorteile bei Vermögensbeteiligungen (§ 19a Absatz 1 Satz 4 EStG) in Cent */
  MBV?: BigDecimal;
  /** Dem Arbeitgeber mitgeteilte Beiträge des Arbeitnehmers für eine private Basiskranken- bzw. Pflege-Pflichtversicherung im Sinne des § 10 Absatz 1 Nummer 3 EStG in Cent; der Wert ist unabhängig vom Lohnzahlungszeitraum immer als Monatsbetrag anzugeben */
  PKPV?: BigDecimal;
  /** Arbeitgeberzuschuss für eine private Basiskranken- bzw. Pflege-Pflichtversicherung im Sinne des § 10 Absatz 1 Nummer 3 EStG in Cent; der Wert ist unabhängig vom Lohnzahlungszeitraum immer als Monatsbetrag anzugeben */
  PKPVAGZ?: BigDecimal;
  /** Krankenversicherung: 0 = gesetzlich krankenversicherte Arbeitnehmer 1 = ausschließlich privat krankenversicherte Arbeitnehmer */
  PKV?: number;
  /** Zahl der beim Arbeitnehmer zu berücksichtigenden Beitragsabschläge in der sozialen Pflegeversicherung bei mehr als einem Kind 0 = kein Abschlag 1 = Beitragsabschlag für das 2. Kind 2 = Beitragsabschläge für das 2. und 3. Kind 3 = Beitragsabschläge für 2. bis 4. Kinder 4 = Beitragsabschläge für 2. bis 5. oder mehr Kinder */
  PVA?: BigDecimal;
  /** 1, wenn bei der sozialen Pflegeversicherung die Besonderheiten in Sachsen zu berücksichtigen sind bzw. zu berücksichtigen wären */
  PVS?: number;
  /** 1, wenn er der Arbeitnehmer den Zuschlag zur sozialen Pflegeversicherung zu zahlen hat */
  PVZ?: number;
  /** Religionsgemeinschaft des Arbeitnehmers lt. elektronischer Lohnsteuerabzugsmerkmale oder der Bescheinigung für den Lohnsteuerabzug 2026 (bei keiner Religionszugehörigkeit = 0) */
  R?: number;
  /** Steuerpflichtiger Arbeitslohn für den Lohnzahlungszeitraum vor Berücksichtigung des Versorgungsfreibetrags und des Zuschlags zum Versorgungsfreibetrag, des Altersentlastungsbetrags und des als elektronisches Lohnsteuerabzugsmerkmal festgestellten oder in der Bescheinigung für den Lohnsteuerabzug 2026 für den Lohnzahlungszeitraum eingetragenen Freibetrags bzw. Hinzurechnungsbetrags in Cent */
  RE4?: BigDecimal;
  /** Sonstige Bezüge einschließlich zu besteuernde Vorteile bei Vermögensbeteiligungen und Sterbegeld bei Versorgungsbezügen sowie Kapitalauszahlungen/Abfindungen, in Cent (ggf. 0) */
  SONSTB?: BigDecimal;
  /** In SONSTB enthaltene Entschädigungen nach § 24 Nummer 1 EStG sowie zu besteuernde Vorteile bei Vermögensbeteiligungen (§ 19a Absatz 4 EStG), in Cent */
  SONSTENT?: BigDecimal;
  /** Sterbegeld bei Versorgungsbezügen sowie Kapitalauszahlungen/Abfindungen (in SONSTB enthalten), in Cent */
  STERBE?: BigDecimal;
  /** Steuerklasse: 1 = I 2 = II 3 = III 4 = IV 5 = V 6 = VI */
  STKL?: number;
  /** In RE4 enthaltene Versorgungsbezüge in Cent (ggf. 0) ggf. unter Berücksichtigung einer geänderten Bemessungsgrundlage nach § 19 Absatz 2 Satz 10 und 11 EStG */
  VBEZ?: BigDecimal;
  /** Versorgungsbezug im Januar 2005 bzw. für den ersten vollen Monat, wenn der Versorgungsbezug erstmalig nach Januar 2005 gewährt wurde, in Cent */
  VBEZM?: BigDecimal;
  /** Voraussichtliche Sonderzahlungen von Versorgungsbezügen im Kalenderjahr des Versorgungsbeginns bei Versorgungsempfängern ohne Sterbegeld, Kapitalauszahlungen/Abfindungen in Cent */
  VBEZS?: BigDecimal;
  /** In SONSTB enthaltene Versorgungsbezüge einschließlich Sterbegeld in Cent (ggf. 0) */
  VBS?: BigDecimal;
  /** Jahr, in dem der Versorgungsbezug erstmalig gewährt wurde; werden mehrere Versorgungsbezüge gezahlt, wird aus Vereinfachungsgründen für die Berechnung das Jahr des ältesten erstmaligen Bezugs herangezogen; auf die Möglichkeit der getrennten Abrechnung verschiedenartiger Bezüge (§ 39e Absatz 5a EStG) wird im Übrigen verwiesen */
  VJAHR?: number;
  /** Zahl der Freibeträge für Kinder (eine Dezimalstelle, nur bei Steuerklassen I, II, III und IV) */
  ZKF?: BigDecimal;
  /** Zahl der Monate, für die Versorgungsbezüge gezahlt werden [nur erforderlich bei Jahresberechnung (LZZ = 1)] */
  ZMVB?: number;
}

export interface Lohnsteuer2026Output {
  /** Bemessungsgrundlage für die Kirchenlohnsteuer in Cent */
  BK: BigDecimal;
  /** Bemessungsgrundlage der sonstigen Bezüge für die Kirchenlohnsteuer in Cent. Hinweis: Negativbeträge, die aus nicht zu besteuernden Vorteilen bei Vermögensbeteiligungen (§ 19a Absatz 1 Satz 4 EStG) resultieren, mindern BK (maximal bis 0). Der Sonderausgabenabzug für tatsächlich erbrachte Vorsorgeaufwendungen im Rahmen der Veranlagung zur Einkommensteuer bleibt unberührt. */
  BKS: BigDecimal;
  /** Für den Lohnzahlungszeitraum einzubehaltende Lohnsteuer in Cent */
  LSTLZZ: BigDecimal;
  /** Für den Lohnzahlungszeitraum einzubehaltender Solidaritätszuschlag in Cent */
  SOLZLZZ: BigDecimal;
  /** Solidaritätszuschlag für sonstige Bezüge in Cent. Hinweis: Negativbeträge, die aus nicht zu besteuernden Vorteilen bei Vermögensbeteiligungen (§ 19a Absatz 1 Satz 4 EStG) resultieren, mindern SOLZLZZ (maximal bis 0). Der Sonderausgabenabzug für tatsächlich erbrachte Vorsorgeaufwendungen im Rahmen der Veranlagung zur Einkommensteuer bleibt unberührt. */
  SOLZS: BigDecimal;
  /** Lohnsteuer für sonstige Bezüge in Cent Hinweis: Negativbeträge, die aus nicht zu besteuernden Vorteilen bei Vermögensbeteiligungen (§ 19a Absatz 1 Satz 4 EStG) resultieren, mindern LSTLZZ (maximal bis 0). Der Sonderausgabenabzug für tatsächlich erbrachte Vorsorgeaufwendungen im Rahmen der Veranlagung zur Einkommensteuer bleibt unberührt. */
  STS: BigDecimal;
  /** Verbrauchter Freibetrag bei Berechnung des laufenden Arbeitslohns, in Cent */
  VFRB: BigDecimal;
  /** Verbrauchter Freibetrag bei Berechnung des voraussichtlichen Jahresarbeitslohns, in Cent */
  VFRBS1: BigDecimal;
  /** Verbrauchter Freibetrag bei Berechnung der sonstigen Bezüge, in Cent */
  VFRBS2: BigDecimal;
  /** Für die weitergehende Berücksichtigung des Steuerfreibetrags nach dem DBA Türkei verfügbares ZVE über dem Grundfreibetrag bei der Berechnung des laufenden Arbeitslohns, in Cent */
  WVFRB: BigDecimal;
  /** Für die weitergehende Berücksichtigung des Steuerfreibetrags nach dem DBA Türkei verfügbares ZVE über dem Grundfreibetrag bei der Berechnung des voraussichtlichen Jahresarbeitslohns, in Cent */
  WVFRBO: BigDecimal;
  /** Für die weitergehende Berücksichtigung des Steuerfreibetrags nach dem DBA Türkei verfügbares ZVE über dem Grundfreibetrag bei der Berechnung der sonstigen Bezüge, in Cent */
  WVFRBM: BigDecimal;
}

const TAB1: BigDecimal[] = [BigDecimal.ZERO, BigDecimal.valueOf( 0.4), BigDecimal.valueOf( 0.384), BigDecimal.valueOf( 0.368), BigDecimal.valueOf( 0.352), BigDecimal.valueOf( 0.336), BigDecimal.valueOf( 0.32), BigDecimal.valueOf( 0.304), BigDecimal.valueOf( 0.288), BigDecimal.valueOf( 0.272), BigDecimal.valueOf( 0.256), BigDecimal.valueOf( 0.24), BigDecimal.valueOf( 0.224), BigDecimal.valueOf( 0.208), BigDecimal.valueOf( 0.192), BigDecimal.valueOf( 0.176), BigDecimal.valueOf( 0.16), BigDecimal.valueOf( 0.152), BigDecimal.valueOf( 0.144), BigDecimal.valueOf( 0.14), BigDecimal.valueOf( 0.136), BigDecimal.valueOf( 0.132), BigDecimal.valueOf( 0.128), BigDecimal.valueOf( 0.124), BigDecimal.valueOf( 0.12), BigDecimal.valueOf( 0.116), BigDecimal.valueOf( 0.112), BigDecimal.valueOf( 0.108), BigDecimal.valueOf( 0.104), BigDecimal.valueOf( 0.1), BigDecimal.valueOf( 0.096), BigDecimal.valueOf( 0.092), BigDecimal.valueOf( 0.088), BigDecimal.valueOf( 0.084), BigDecimal.valueOf( 0.08), BigDecimal.valueOf( 0.076), BigDecimal.valueOf( 0.072), BigDecimal.valueOf( 0.068), BigDecimal.valueOf( 0.064), BigDecimal.valueOf( 0.06), BigDecimal.valueOf( 0.056), BigDecimal.valueOf( 0.052), BigDecimal.valueOf( 0.048), BigDecimal.valueOf( 0.044), BigDecimal.valueOf( 0.04), BigDecimal.valueOf( 0.036), BigDecimal.valueOf( 0.032), BigDecimal.valueOf( 0.028), BigDecimal.valueOf( 0.024), BigDecimal.valueOf( 0.02), BigDecimal.valueOf( 0.016), BigDecimal.valueOf( 0.012), BigDecimal.valueOf( 0.008), BigDecimal.valueOf( 0.004), BigDecimal.valueOf( 0)];
const TAB2: BigDecimal[] = [BigDecimal.ZERO, BigDecimal.valueOf( 3000), BigDecimal.valueOf( 2880), BigDecimal.valueOf( 2760), BigDecimal.valueOf( 2640), BigDecimal.valueOf( 2520), BigDecimal.valueOf( 2400), BigDecimal.valueOf( 2280), BigDecimal.valueOf( 2160), BigDecimal.valueOf( 2040), BigDecimal.valueOf( 1920), BigDecimal.valueOf( 1800), BigDecimal.valueOf( 1680), BigDecimal.valueOf( 1560), BigDecimal.valueOf( 1440), BigDecimal.valueOf( 1320), BigDecimal.valueOf( 1200), BigDecimal.valueOf( 1140), BigDecimal.valueOf( 1080), BigDecimal.valueOf( 1050), BigDecimal.valueOf( 1020), BigDecimal.valueOf( 990), BigDecimal.valueOf( 960), BigDecimal.valueOf( 930), BigDecimal.valueOf( 900), BigDecimal.valueOf( 870), BigDecimal.valueOf( 840), BigDecimal.valueOf( 810), BigDecimal.valueOf( 780), BigDecimal.valueOf( 750), BigDecimal.valueOf( 720), BigDecimal.valueOf( 690), BigDecimal.valueOf( 660), BigDecimal.valueOf( 630), BigDecimal.valueOf( 600), BigDecimal.valueOf( 570), BigDecimal.valueOf( 540), BigDecimal.valueOf( 510), BigDecimal.valueOf( 480), BigDecimal.valueOf( 450), BigDecimal.valueOf( 420), BigDecimal.valueOf( 390), BigDecimal.valueOf( 360), BigDecimal.valueOf( 330), BigDecimal.valueOf( 300), BigDecimal.valueOf( 270), BigDecimal.valueOf( 240), BigDecimal.valueOf( 210), BigDecimal.valueOf( 180), BigDecimal.valueOf( 150), BigDecimal.valueOf( 120), BigDecimal.valueOf( 90), BigDecimal.valueOf( 60), BigDecimal.valueOf( 30), BigDecimal.valueOf( 0) ];
const TAB3: BigDecimal[] = [BigDecimal.ZERO, BigDecimal.valueOf( 900), BigDecimal.valueOf( 864), BigDecimal.valueOf( 828), BigDecimal.valueOf( 792), BigDecimal.valueOf( 756), BigDecimal.valueOf( 720), BigDecimal.valueOf( 684), BigDecimal.valueOf( 648), BigDecimal.valueOf( 612), BigDecimal.valueOf( 576), BigDecimal.valueOf( 540), BigDecimal.valueOf( 504), BigDecimal.valueOf( 468), BigDecimal.valueOf( 432), BigDecimal.valueOf( 396), BigDecimal.valueOf( 360), BigDecimal.valueOf( 342), BigDecimal.valueOf( 324), BigDecimal.valueOf( 315), BigDecimal.valueOf( 306), BigDecimal.valueOf( 297), BigDecimal.valueOf( 288), BigDecimal.valueOf( 279), BigDecimal.valueOf( 270), BigDecimal.valueOf( 261), BigDecimal.valueOf( 252), BigDecimal.valueOf( 243), BigDecimal.valueOf( 234), BigDecimal.valueOf( 225), BigDecimal.valueOf( 216), BigDecimal.valueOf( 207), BigDecimal.valueOf( 198), BigDecimal.valueOf( 189), BigDecimal.valueOf( 180), BigDecimal.valueOf( 171), BigDecimal.valueOf( 162), BigDecimal.valueOf( 153), BigDecimal.valueOf( 144), BigDecimal.valueOf( 135), BigDecimal.valueOf( 126), BigDecimal.valueOf( 117), BigDecimal.valueOf( 108), BigDecimal.valueOf( 99), BigDecimal.valueOf( 90), BigDecimal.valueOf( 81), BigDecimal.valueOf( 72), BigDecimal.valueOf( 63), BigDecimal.valueOf( 54), BigDecimal.valueOf( 45), BigDecimal.valueOf( 36), BigDecimal.valueOf( 27), BigDecimal.valueOf( 18), BigDecimal.valueOf( 9), BigDecimal.valueOf( 0)];
const TAB4: BigDecimal[] = [BigDecimal.ZERO, BigDecimal.valueOf( 0.4), BigDecimal.valueOf( 0.384), BigDecimal.valueOf( 0.368), BigDecimal.valueOf( 0.352), BigDecimal.valueOf( 0.336), BigDecimal.valueOf( 0.32), BigDecimal.valueOf( 0.304), BigDecimal.valueOf( 0.288), BigDecimal.valueOf( 0.272), BigDecimal.valueOf( 0.256), BigDecimal.valueOf( 0.24), BigDecimal.valueOf( 0.224), BigDecimal.valueOf( 0.208), BigDecimal.valueOf( 0.192), BigDecimal.valueOf( 0.176), BigDecimal.valueOf( 0.16), BigDecimal.valueOf( 0.152), BigDecimal.valueOf( 0.144), BigDecimal.valueOf( 0.14), BigDecimal.valueOf( 0.136), BigDecimal.valueOf( 0.132), BigDecimal.valueOf( 0.128), BigDecimal.valueOf( 0.124), BigDecimal.valueOf( 0.12), BigDecimal.valueOf( 0.116), BigDecimal.valueOf( 0.112), BigDecimal.valueOf( 0.108), BigDecimal.valueOf( 0.104), BigDecimal.valueOf( 0.1), BigDecimal.valueOf( 0.096), BigDecimal.valueOf( 0.092), BigDecimal.valueOf( 0.088), BigDecimal.valueOf( 0.084), BigDecimal.valueOf( 0.08), BigDecimal.valueOf( 0.076), BigDecimal.valueOf( 0.072), BigDecimal.valueOf( 0.068), BigDecimal.valueOf( 0.064), BigDecimal.valueOf( 0.06), BigDecimal.valueOf( 0.056), BigDecimal.valueOf( 0.052), BigDecimal.valueOf( 0.048), BigDecimal.valueOf( 0.044), BigDecimal.valueOf( 0.04), BigDecimal.valueOf( 0.036), BigDecimal.valueOf( 0.032), BigDecimal.valueOf( 0.028), BigDecimal.valueOf( 0.024), BigDecimal.valueOf( 0.02), BigDecimal.valueOf( 0.016), BigDecimal.valueOf( 0.012), BigDecimal.valueOf( 0.008), BigDecimal.valueOf( 0.004), BigDecimal.valueOf( 0)];
const TAB5: BigDecimal[] = [BigDecimal.ZERO, BigDecimal.valueOf( 1900), BigDecimal.valueOf( 1824), BigDecimal.valueOf( 1748), BigDecimal.valueOf( 1672), BigDecimal.valueOf( 1596), BigDecimal.valueOf( 1520), BigDecimal.valueOf( 1444), BigDecimal.valueOf( 1368), BigDecimal.valueOf( 1292), BigDecimal.valueOf( 1216), BigDecimal.valueOf( 1140), BigDecimal.valueOf( 1064), BigDecimal.valueOf( 988), BigDecimal.valueOf( 912), BigDecimal.valueOf( 836), BigDecimal.valueOf( 760), BigDecimal.valueOf( 722), BigDecimal.valueOf( 684), BigDecimal.valueOf( 665), BigDecimal.valueOf( 646), BigDecimal.valueOf( 627), BigDecimal.valueOf( 608), BigDecimal.valueOf( 589), BigDecimal.valueOf( 570), BigDecimal.valueOf( 551), BigDecimal.valueOf( 532), BigDecimal.valueOf( 513), BigDecimal.valueOf( 494), BigDecimal.valueOf( 475), BigDecimal.valueOf( 456), BigDecimal.valueOf( 437), BigDecimal.valueOf( 418), BigDecimal.valueOf( 399), BigDecimal.valueOf( 380), BigDecimal.valueOf( 361), BigDecimal.valueOf( 342), BigDecimal.valueOf( 323), BigDecimal.valueOf( 304), BigDecimal.valueOf( 285), BigDecimal.valueOf( 266), BigDecimal.valueOf( 247), BigDecimal.valueOf( 228), BigDecimal.valueOf( 209), BigDecimal.valueOf( 190), BigDecimal.valueOf( 171), BigDecimal.valueOf( 152), BigDecimal.valueOf( 133), BigDecimal.valueOf( 114), BigDecimal.valueOf( 95), BigDecimal.valueOf( 76), BigDecimal.valueOf( 57), BigDecimal.valueOf( 38), BigDecimal.valueOf( 19), BigDecimal.valueOf( 0)];
const ZAHL1: BigDecimal = BigDecimal.ONE;
const ZAHL2: BigDecimal = BigDecimal.valueOf(2);
const ZAHL5: BigDecimal = BigDecimal.valueOf(5);
const ZAHL7: BigDecimal = BigDecimal.valueOf(7);
const ZAHL12: BigDecimal = BigDecimal.valueOf(12);
const ZAHL100: BigDecimal = BigDecimal.valueOf(100);
const ZAHL360: BigDecimal = BigDecimal.valueOf(360);
const ZAHL500: BigDecimal = BigDecimal.valueOf(500);
const ZAHL700: BigDecimal = BigDecimal.valueOf(700);
const ZAHL1000: BigDecimal = BigDecimal.valueOf(1000);
const ZAHL10000: BigDecimal = BigDecimal.valueOf(10000);

export function lohnsteuer2026(input: Lohnsteuer2026Input): Lohnsteuer2026Output {
  let af: number = input.af ?? 1;
  let AJAHR: number = input.AJAHR ?? 0;
  let ALTER1: number = input.ALTER1 ?? 0;
  let ALV: number = input.ALV ?? 0;
  let f: number = input.f ?? 1.0;
  let JFREIB: BigDecimal = input.JFREIB ?? BigDecimal.ZERO;
  let JHINZU: BigDecimal = input.JHINZU ?? BigDecimal.ZERO;
  let JRE4: BigDecimal = input.JRE4 ?? BigDecimal.ZERO;
  let JRE4ENT: BigDecimal = input.JRE4ENT ?? BigDecimal.ZERO;
  let JVBEZ: BigDecimal = input.JVBEZ ?? BigDecimal.ZERO;
  let KRV: number = input.KRV ?? 0;
  let KVZ: BigDecimal = input.KVZ ?? BigDecimal.ZERO;
  let LZZ: number = input.LZZ ?? 1;
  let LZZFREIB: BigDecimal = input.LZZFREIB ?? BigDecimal.ZERO;
  let LZZHINZU: BigDecimal = input.LZZHINZU ?? BigDecimal.ZERO;
  let MBV: BigDecimal = input.MBV ?? BigDecimal.ZERO;
  let PKPV: BigDecimal = input.PKPV ?? BigDecimal.ZERO;
  let PKPVAGZ: BigDecimal = input.PKPVAGZ ?? BigDecimal.ZERO;
  let PKV: number = input.PKV ?? 0;
  let PVA: BigDecimal = input.PVA ?? BigDecimal.ZERO;
  let PVS: number = input.PVS ?? 0;
  let PVZ: number = input.PVZ ?? 0;
  let R: number = input.R ?? 0;
  let RE4: BigDecimal = input.RE4 ?? BigDecimal.ZERO;
  let SONSTB: BigDecimal = input.SONSTB ?? BigDecimal.ZERO;
  let SONSTENT: BigDecimal = input.SONSTENT ?? BigDecimal.ZERO;
  let STERBE: BigDecimal = input.STERBE ?? BigDecimal.ZERO;
  let STKL: number = input.STKL ?? 1;
  let VBEZ: BigDecimal = input.VBEZ ?? BigDecimal.ZERO;
  let VBEZM: BigDecimal = input.VBEZM ?? BigDecimal.ZERO;
  let VBEZS: BigDecimal = input.VBEZS ?? BigDecimal.ZERO;
  let VBS: BigDecimal = input.VBS ?? BigDecimal.ZERO;
  let VJAHR: number = input.VJAHR ?? 0;
  let ZKF: BigDecimal = input.ZKF ?? BigDecimal.ZERO;
  let ZMVB: number = input.ZMVB ?? 0;
  let BK: BigDecimal = BigDecimal.ZERO;
  let BKS: BigDecimal = BigDecimal.ZERO;
  let LSTLZZ: BigDecimal = BigDecimal.ZERO;
  let SOLZLZZ: BigDecimal = BigDecimal.ZERO;
  let SOLZS: BigDecimal = BigDecimal.ZERO;
  let STS: BigDecimal = BigDecimal.ZERO;
  let VFRB: BigDecimal = BigDecimal.ZERO;
  let VFRBS1: BigDecimal = BigDecimal.ZERO;
  let VFRBS2: BigDecimal = BigDecimal.ZERO;
  let WVFRB: BigDecimal = BigDecimal.ZERO;
  let WVFRBO: BigDecimal = BigDecimal.ZERO;
  let WVFRBM: BigDecimal = BigDecimal.ZERO;
  let ALTE: BigDecimal = BigDecimal.ZERO;
  let ANP: BigDecimal = BigDecimal.ZERO;
  let ANTEIL1: BigDecimal = BigDecimal.ZERO;
  let AVSATZAN: BigDecimal = BigDecimal.ZERO;
  let BBGKVPV: BigDecimal = BigDecimal.ZERO;
  let BBGRVALV: BigDecimal = BigDecimal.ZERO;
  let BMG: BigDecimal = BigDecimal.ZERO;
  let DIFF: BigDecimal = BigDecimal.ZERO;
  let EFA: BigDecimal = BigDecimal.ZERO;
  let FVB: BigDecimal = BigDecimal.ZERO;
  let FVBSO: BigDecimal = BigDecimal.ZERO;
  let FVBZ: BigDecimal = BigDecimal.ZERO;
  let FVBZSO: BigDecimal = BigDecimal.ZERO;
  let GFB: BigDecimal = BigDecimal.ZERO;
  let HBALTE: BigDecimal = BigDecimal.ZERO;
  let HFVB: BigDecimal = BigDecimal.ZERO;
  let HFVBZ: BigDecimal = BigDecimal.ZERO;
  let HFVBZSO: BigDecimal = BigDecimal.ZERO;
  let HOCH: BigDecimal = BigDecimal.ZERO;
  let J: number = 0;
  let JBMG: BigDecimal = BigDecimal.ZERO;
  let JLFREIB: BigDecimal = BigDecimal.ZERO;
  let JLHINZU: BigDecimal = BigDecimal.ZERO;
  let JW: BigDecimal = BigDecimal.ZERO;
  let K: number = 0;
  let KFB: BigDecimal = BigDecimal.ZERO;
  let KVSATZAN: BigDecimal = BigDecimal.ZERO;
  let KZTAB: number = 0;
  let LSTJAHR: BigDecimal = BigDecimal.ZERO;
  let LSTOSO: BigDecimal = BigDecimal.ZERO;
  let LSTSO: BigDecimal = BigDecimal.ZERO;
  let MIST: BigDecimal = BigDecimal.ZERO;
  let PKPVAGZJ: BigDecimal = BigDecimal.ZERO;
  let PVSATZAN: BigDecimal = BigDecimal.ZERO;
  let RVSATZAN: BigDecimal = BigDecimal.ZERO;
  let RW: BigDecimal = BigDecimal.ZERO;
  let SAP: BigDecimal = BigDecimal.ZERO;
  let SOLZFREI: BigDecimal = BigDecimal.ZERO;
  let SOLZJ: BigDecimal = BigDecimal.ZERO;
  let SOLZMIN: BigDecimal = BigDecimal.ZERO;
  let SOLZSBMG: BigDecimal = BigDecimal.ZERO;
  let SOLZSZVE: BigDecimal = BigDecimal.ZERO;
  let ST: BigDecimal = BigDecimal.ZERO;
  let ST1: BigDecimal = BigDecimal.ZERO;
  let ST2: BigDecimal = BigDecimal.ZERO;
  let VBEZB: BigDecimal = BigDecimal.ZERO;
  let VBEZBSO: BigDecimal = BigDecimal.ZERO;
  let VERGL: BigDecimal = BigDecimal.ZERO;
  let VSPHB: BigDecimal = BigDecimal.ZERO;
  let VSP: BigDecimal = BigDecimal.ZERO;
  let VSPN: BigDecimal = BigDecimal.ZERO;
  let VSPALV: BigDecimal = BigDecimal.ZERO;
  let VSPKVPV: BigDecimal = BigDecimal.ZERO;
  let VSPR: BigDecimal = BigDecimal.ZERO;
  let W1STKL5: BigDecimal = BigDecimal.ZERO;
  let W2STKL5: BigDecimal = BigDecimal.ZERO;
  let W3STKL5: BigDecimal = BigDecimal.ZERO;
  let X: BigDecimal = BigDecimal.ZERO;
  let Y: BigDecimal = BigDecimal.ZERO;
  let ZRE4: BigDecimal = BigDecimal.ZERO;
  let ZRE4J: BigDecimal = BigDecimal.ZERO;
  let ZRE4VP: BigDecimal = BigDecimal.ZERO;
  let ZRE4VPR: BigDecimal = BigDecimal.ZERO;
  let ZTABFB: BigDecimal = BigDecimal.ZERO;
  let ZVBEZ: BigDecimal = BigDecimal.ZERO;
  let ZVBEZJ: BigDecimal = BigDecimal.ZERO;
  let ZVE: BigDecimal = BigDecimal.ZERO;
  let ZX: BigDecimal = BigDecimal.ZERO;
  let ZZX: BigDecimal = BigDecimal.ZERO;

  function MPARA(): void {
    BBGRVALV = BigDecimal.valueOf(101400);
    AVSATZAN = BigDecimal.valueOf(0.013);
    RVSATZAN = BigDecimal.valueOf(0.093);
    BBGKVPV = BigDecimal.valueOf(69750);
    KVSATZAN = (KVZ.divide(ZAHL2).divide(ZAHL100)).add(BigDecimal.valueOf(0.07));
    if (PVS == 1) {
      PVSATZAN = BigDecimal.valueOf(0.023);
    } else {
      PVSATZAN =  BigDecimal.valueOf(0.018);
    }
    if (PVZ == 1) {
      PVSATZAN = PVSATZAN.add(BigDecimal.valueOf(0.006));
    } else {
      PVSATZAN = PVSATZAN.subtract(PVA.multiply(BigDecimal.valueOf(0.0025)));
    }
    W1STKL5 = BigDecimal.valueOf(14071);
    W2STKL5 = BigDecimal.valueOf(34939);
    W3STKL5 = BigDecimal.valueOf(222260);
    GFB = BigDecimal.valueOf(12348);
    SOLZFREI = BigDecimal.valueOf(20350);
  }

  function MRE4JL(): void {
    if (LZZ == 1) {
      ZRE4J= RE4.divide (ZAHL100, 2, BigDecimal.ROUND_DOWN);
      ZVBEZJ= VBEZ.divide (ZAHL100, 2, BigDecimal.ROUND_DOWN);
      JLFREIB= LZZFREIB.divide (ZAHL100, 2, BigDecimal.ROUND_DOWN);
      JLHINZU= LZZHINZU.divide (ZAHL100, 2, BigDecimal.ROUND_DOWN);
    } else {
      if (LZZ == 2) {
        ZRE4J= (RE4.multiply (ZAHL12)).divide (ZAHL100, 2, BigDecimal.ROUND_DOWN);
        ZVBEZJ= (VBEZ.multiply (ZAHL12)).divide (ZAHL100, 2, BigDecimal.ROUND_DOWN);
        JLFREIB= (LZZFREIB.multiply (ZAHL12)).divide (ZAHL100, 2, BigDecimal.ROUND_DOWN);
        JLHINZU= (LZZHINZU.multiply (ZAHL12)).divide (ZAHL100, 2, BigDecimal.ROUND_DOWN);
      } else {
        if (LZZ == 3) {
          ZRE4J= (RE4.multiply (ZAHL360)).divide (ZAHL700, 2, BigDecimal.ROUND_DOWN);
          ZVBEZJ= (VBEZ.multiply (ZAHL360)).divide (ZAHL700, 2, BigDecimal.ROUND_DOWN);
          JLFREIB= (LZZFREIB.multiply (ZAHL360)).divide (ZAHL700, 2, BigDecimal.ROUND_DOWN);
          JLHINZU= (LZZHINZU.multiply (ZAHL360)).divide (ZAHL700, 2, BigDecimal.ROUND_DOWN);
        } else {
          ZRE4J= (RE4.multiply (ZAHL360)).divide (ZAHL100, 2, BigDecimal.ROUND_DOWN);
          ZVBEZJ= (VBEZ.multiply (ZAHL360)).divide (ZAHL100, 2, BigDecimal.ROUND_DOWN);
          JLFREIB= (LZZFREIB.multiply (ZAHL360)).divide (ZAHL100, 2, BigDecimal.ROUND_DOWN);
          JLHINZU= (LZZHINZU.multiply (ZAHL360)).divide (ZAHL100, 2, BigDecimal.ROUND_DOWN);
        }
      }
    }
    if (af == 0) {
      f= 1;
    }
  }

  function MRE4(): void {
    if (ZVBEZJ.compareTo (BigDecimal.ZERO) == 0) {
      FVBZ= BigDecimal.ZERO;
      FVB= BigDecimal.ZERO;
      FVBZSO= BigDecimal.ZERO;
      FVBSO= BigDecimal.ZERO;
    } else {
      if (VJAHR < 2006) {
        J= 1;
      } else {
        if (VJAHR < 2058) {
          J= VJAHR - 2004;
        } else {
          J= 54;
        }
      }
      if (LZZ == 1) {
        VBEZB= (VBEZM.multiply (BigDecimal.valueOf(ZMVB))).add (VBEZS);
        HFVB= TAB2[J].divide (ZAHL12).multiply (BigDecimal.valueOf(ZMVB)).setScale (0, BigDecimal.ROUND_UP);
        FVBZ= TAB3[J].divide (ZAHL12).multiply (BigDecimal.valueOf(ZMVB)).setScale (0, BigDecimal.ROUND_UP);
      } else {
        VBEZB= ((VBEZM.multiply (ZAHL12)).add (VBEZS)).setScale (2, BigDecimal.ROUND_DOWN);
        HFVB= TAB2[J];
        FVBZ= TAB3[J];
      }
      FVB= ((VBEZB.multiply (TAB1[J]))).divide (ZAHL100).setScale (2, BigDecimal.ROUND_UP);
      if (FVB.compareTo (HFVB) == 1) {
        FVB = HFVB;
      }
      if (FVB.compareTo (ZVBEZJ) == 1) {
        FVB = ZVBEZJ;
      }
      FVBSO= (FVB.add((VBEZBSO.multiply (TAB1[J])).divide (ZAHL100))).setScale (2, BigDecimal.ROUND_UP);
      if (FVBSO.compareTo (TAB2[J]) == 1) {
        FVBSO = TAB2[J];
      }
      HFVBZSO= (((VBEZB.add(VBEZBSO)).divide (ZAHL100)).subtract (FVBSO)).setScale (2, BigDecimal.ROUND_DOWN);
      FVBZSO= (FVBZ.add((VBEZBSO).divide (ZAHL100))).setScale (0, BigDecimal.ROUND_UP);
      if (FVBZSO.compareTo (HFVBZSO) == 1) {
        FVBZSO = HFVBZSO.setScale(0, BigDecimal.ROUND_UP);
      }
      if (FVBZSO.compareTo (TAB3[J]) == 1) {
        FVBZSO = TAB3[J];
      }
      HFVBZ= ((VBEZB.divide (ZAHL100)).subtract (FVB)).setScale (2, BigDecimal.ROUND_DOWN);
      if (FVBZ.compareTo (HFVBZ) == 1) {
        FVBZ = HFVBZ.setScale (0, BigDecimal.ROUND_UP);
      }
    }
    MRE4ALTE();
  }

  function MRE4ALTE(): void {
    if (ALTER1 == 0) {
      ALTE= BigDecimal.ZERO;
    } else {
      if (AJAHR < 2006) {
        K= 1;
      } else {
        if (AJAHR < 2058) {
          K= AJAHR - 2004;
        } else {
          K= 54;
        }
      }
      BMG= ZRE4J.subtract (ZVBEZJ);
      ALTE = (BMG.multiply(TAB4[K])).setScale(0, BigDecimal.ROUND_UP);
      HBALTE= TAB5[K];
      if (ALTE.compareTo (HBALTE) == 1) {
        ALTE= HBALTE;
      }
    }
  }

  function MRE4ABZ(): void {
    ZRE4= (ZRE4J.subtract (FVB).subtract   (ALTE).subtract (JLFREIB).add (JLHINZU)).setScale (2, BigDecimal.ROUND_DOWN);
    if (ZRE4.compareTo (BigDecimal.ZERO) == -1) {
      ZRE4= BigDecimal.ZERO;
    }
    ZRE4VP= ZRE4J;
    ZVBEZ = ZVBEZJ.subtract(FVB).setScale(2, BigDecimal.ROUND_DOWN);
    if (ZVBEZ.compareTo(BigDecimal.ZERO) == -1) {
      ZVBEZ = BigDecimal.ZERO;
    }
  }

  function MBERECH(): void {
    MZTABFB();
    VFRB = ((ANP.add(FVB.add(FVBZ))).multiply(ZAHL100)).setScale(0, BigDecimal.ROUND_DOWN);
    MLSTJAHR();
    WVFRB = ((ZVE.subtract(GFB)).multiply(ZAHL100)).setScale(0, BigDecimal.ROUND_DOWN);
    if (WVFRB.compareTo(BigDecimal.ZERO) == -1) {
      WVFRB = BigDecimal.ZERO;
    }
    LSTJAHR = (ST.multiply(BigDecimal.valueOf(f))).setScale(0,BigDecimal.ROUND_DOWN);
    UPLSTLZZ();
    if (ZKF.compareTo(BigDecimal.ZERO) == 1) {
      ZTABFB = ZTABFB.add(KFB);
      MRE4ABZ();
      MLSTJAHR();
      JBMG = (ST.multiply(BigDecimal.valueOf(f))).setScale(0,BigDecimal.ROUND_DOWN);
    } else {
      JBMG = LSTJAHR;
    }
    MSOLZ();
  }

  function MZTABFB(): void {
    ANP= BigDecimal.ZERO;
    if (ZVBEZ.compareTo (BigDecimal.ZERO) >= 0 && ZVBEZ.compareTo(FVBZ) == -1) {
      FVBZ = BigDecimal.valueOf(ZVBEZ.longValue());
    }
    if (STKL < 6) {
      if (ZVBEZ.compareTo (BigDecimal.ZERO) == 1) {
        if ((ZVBEZ.subtract (FVBZ)).compareTo (BigDecimal.valueOf(102)) == -1) {
          ANP= (ZVBEZ.subtract (FVBZ)).setScale (0, BigDecimal.ROUND_UP);
        } else {
          ANP= BigDecimal.valueOf(102);
        }
      }
    } else {
      FVBZ= BigDecimal.ZERO;
      FVBZSO= BigDecimal.ZERO;
    }
    if (STKL < 6) {
      if (ZRE4.compareTo(ZVBEZ) == 1) {
        if (ZRE4.subtract(ZVBEZ).compareTo(BigDecimal.valueOf(1230)) == -1) {
          ANP = ANP.add(ZRE4).subtract(ZVBEZ).setScale(0,BigDecimal.ROUND_UP);
        } else {
          ANP = ANP.add(BigDecimal.valueOf(1230));
        }
      }
    }
    KZTAB= 1;
    if (STKL == 1) {
      SAP= BigDecimal.valueOf(36);
      KFB= (ZKF.multiply (BigDecimal.valueOf(9756))).setScale (0, BigDecimal.ROUND_DOWN);
    } else {
      if (STKL == 2) {
        EFA= BigDecimal.valueOf(4260);
        SAP= BigDecimal.valueOf(36);
        KFB= (ZKF.multiply (BigDecimal.valueOf(9756))).setScale (0, BigDecimal.ROUND_DOWN);
      } else {
        if (STKL == 3) {
          KZTAB= 2;
          SAP= BigDecimal.valueOf(36);
          KFB= (ZKF.multiply (BigDecimal.valueOf(9756))).setScale (0, BigDecimal.ROUND_DOWN);
        } else {
          if (STKL == 4) {
            SAP= BigDecimal.valueOf(36);
            KFB= (ZKF.multiply (BigDecimal.valueOf(4878))).setScale (0, BigDecimal.ROUND_DOWN);
          } else {
            if (STKL == 5) {
              SAP= BigDecimal.valueOf(36);
              KFB= BigDecimal.ZERO;
            } else {
              KFB= BigDecimal.ZERO;
            }
          }
        }
      }
    }
    ZTABFB= (EFA.add (ANP).add (SAP).add (FVBZ)).setScale (2, BigDecimal.ROUND_DOWN);
  }

  function MLSTJAHR(): void {
    UPEVP();
    ZVE= ZRE4.subtract (ZTABFB).subtract(VSP);
    UPMLST();
  }

  function UPLSTLZZ(): void {
    JW = LSTJAHR.multiply(ZAHL100);
    UPANTEIL();
    LSTLZZ = ANTEIL1;
  }

  function UPMLST(): void {
    if (ZVE.compareTo (ZAHL1) == -1) {
      ZVE= BigDecimal.ZERO;
      X= BigDecimal.ZERO;
    } else {
      X= (ZVE.divide (BigDecimal.valueOf(KZTAB))).setScale (0, BigDecimal.ROUND_DOWN);
    }
    if (STKL < 5) {
      UPTAB26();
    } else {
      MST5_6();
    }
  }

  function UPEVP(): void {
    if (KRV == 1) {
      VSPR = BigDecimal.ZERO;
    } else {
      if (ZRE4VP.compareTo(BBGRVALV) == 1) {
        ZRE4VPR = BBGRVALV;
      } else {
        ZRE4VPR = ZRE4VP;
      }
      VSPR = (ZRE4VPR.multiply(RVSATZAN)).setScale(2,BigDecimal.ROUND_DOWN);
    }
    MVSPKVPV();
    if (ALV == 1) {
    } else {
      if (STKL == 6) {
      } else {
        MVSPHB();
      }
    }
  }

  function MVSPKVPV(): void {
    if (ZRE4VP.compareTo(BBGKVPV) == 1) {
      ZRE4VPR = BBGKVPV;
    } else {
      ZRE4VPR = ZRE4VP;
    }
    if (PKV > 0) {
      if (STKL == 6) {
        VSPKVPV = BigDecimal.ZERO;
      } else {
        PKPVAGZJ = PKPVAGZ.multiply(ZAHL12).divide(ZAHL100).setScale(2,BigDecimal.ROUND_DOWN);
        VSPKVPV = PKPV.multiply(ZAHL12).divide(ZAHL100).setScale(2, BigDecimal.ROUND_DOWN);
        VSPKVPV = VSPKVPV.subtract(PKPVAGZJ);
        if (VSPKVPV.compareTo(BigDecimal.ZERO) == -1) {
          VSPKVPV = BigDecimal.ZERO;
        }
      }
    } else {
      VSPKVPV = ZRE4VPR.multiply(KVSATZAN.add(PVSATZAN)).setScale(2, BigDecimal.ROUND_DOWN);
    }
    VSP = VSPKVPV.add(VSPR).setScale(0, BigDecimal.ROUND_UP);
  }

  function MVSPHB(): void {
    if (ZRE4VP.compareTo(BBGRVALV) == 1) {
      ZRE4VPR = BBGRVALV;
    } else {
      ZRE4VPR = ZRE4VP;
    }
    VSPALV = AVSATZAN.multiply(ZRE4VPR).setScale(2, BigDecimal.ROUND_DOWN);
    VSPHB = VSPALV.add(VSPKVPV).setScale(2, BigDecimal.ROUND_DOWN);
    if (VSPHB.compareTo(BigDecimal.valueOf(1900)) == 1) {
      VSPHB = BigDecimal.valueOf(1900);
    }
    VSPN = VSPR.add(VSPHB).setScale(0, BigDecimal.ROUND_UP);
    if (VSPN.compareTo(VSP) == 1) {
      VSP = VSPN;
    }
  }

  function MST5_6(): void {
    ZZX= X;
    if (ZZX.compareTo(W2STKL5) == 1) {
      ZX= W2STKL5;
      UP5_6();
      if (ZZX.compareTo (W3STKL5) == 1) {
        ST= (ST.add ((W3STKL5.subtract (W2STKL5)).multiply (BigDecimal.valueOf(0.42)))).setScale (0, BigDecimal.ROUND_DOWN);
        ST= (ST.add ((ZZX.subtract (W3STKL5)).multiply (BigDecimal.valueOf(0.45)))).setScale (0, BigDecimal.ROUND_DOWN);
      } else {
        ST= (ST.add ((ZZX.subtract (W2STKL5)).multiply (BigDecimal.valueOf(0.42)))).setScale (0, BigDecimal.ROUND_DOWN);
      }
    } else {
      ZX= ZZX;
      UP5_6();
      if (ZZX.compareTo (W1STKL5) == 1) {
        VERGL= ST;
        ZX= W1STKL5;
        UP5_6();
        HOCH= (ST.add ((ZZX.subtract (W1STKL5)).multiply (BigDecimal.valueOf(0.42)))).setScale (0, BigDecimal.ROUND_DOWN);
        if (HOCH.compareTo (VERGL) == -1) {
          ST= HOCH;
        } else {
          ST= VERGL;
        }
      }
    }
  }

  function UP5_6(): void {
    X= (ZX.multiply (BigDecimal.valueOf(1.25))).setScale (0, BigDecimal.ROUND_DOWN);
    UPTAB26();
    ST1= ST;
    X= (ZX.multiply (BigDecimal.valueOf(0.75))).setScale (0, BigDecimal.ROUND_DOWN);
    UPTAB26();
    ST2= ST;
    DIFF= (ST1.subtract (ST2)).multiply (ZAHL2);
    MIST= (ZX.multiply (BigDecimal.valueOf(0.14))).setScale (0, BigDecimal.ROUND_DOWN);
    if (MIST.compareTo (DIFF) == 1) {
      ST= MIST;
    } else {
      ST= DIFF;
    }
  }

  function MSOLZ(): void {
    SOLZFREI = (SOLZFREI.multiply(BigDecimal.valueOf(KZTAB)));
    if (JBMG.compareTo (SOLZFREI) == 1) {
      SOLZJ= (JBMG.multiply (BigDecimal.valueOf(5.5))).divide(ZAHL100).setScale(2, BigDecimal.ROUND_DOWN);
      SOLZMIN= (JBMG.subtract (SOLZFREI)).multiply (BigDecimal.valueOf(11.9)).divide (ZAHL100).setScale (2, BigDecimal.ROUND_DOWN);
      if (SOLZMIN.compareTo (SOLZJ) == -1) {
        SOLZJ= SOLZMIN;
      }
      JW= SOLZJ.multiply (ZAHL100).setScale (0, BigDecimal.ROUND_DOWN);
      UPANTEIL();
      SOLZLZZ= ANTEIL1;
    } else {
      SOLZLZZ= BigDecimal.ZERO;
    }
    if (R > 0) {
      JW= JBMG.multiply (ZAHL100);
      UPANTEIL();
      BK= ANTEIL1;
    } else {
      BK= BigDecimal.ZERO;
    }
  }

  function UPANTEIL(): void {
    if (LZZ == 1) {
      ANTEIL1= JW;
    } else {
      if (LZZ == 2) {
        ANTEIL1= JW.divide (ZAHL12, 0, BigDecimal.ROUND_DOWN);
      } else {
        if (LZZ == 3) {
          ANTEIL1= (JW.multiply (ZAHL7)).divide (ZAHL360, 0, BigDecimal.ROUND_DOWN);
        } else {
          ANTEIL1= JW.divide (ZAHL360, 0, BigDecimal.ROUND_DOWN);
        }
      }
    }
  }

  function MSONST(): void {
    LZZ = 1;
    if (ZMVB == 0) {
      ZMVB = 12;
    }
    if (SONSTB.compareTo (BigDecimal.ZERO) == 0 && MBV.compareTo (BigDecimal.ZERO) == 0) {
      LSTSO= BigDecimal.ZERO;
      STS= BigDecimal.ZERO;
      SOLZS= BigDecimal.ZERO;
      BKS= BigDecimal.ZERO;
    } else {
      MOSONST();
      ZRE4J= ((JRE4.add (SONSTB)).divide (ZAHL100)).setScale (2, BigDecimal.ROUND_DOWN);
      ZVBEZJ= ((JVBEZ.add (VBS)).divide (ZAHL100)).setScale (2, BigDecimal.ROUND_DOWN);
      VBEZBSO= STERBE;
      MRE4SONST();
      MLSTJAHR();
      WVFRBM = (ZVE.subtract(GFB)).multiply(ZAHL100).setScale(2,BigDecimal.ROUND_DOWN);
      if (WVFRBM.compareTo(BigDecimal.ZERO) == -1) {
        WVFRBM = BigDecimal.ZERO;
      }
      LSTSO= ST.multiply (ZAHL100);
      STS = LSTSO.subtract(LSTOSO).multiply(BigDecimal.valueOf(f)).divide(ZAHL100, 0, BigDecimal.ROUND_DOWN).multiply(ZAHL100);
      STSMIN();
    }
  }

  function STSMIN(): void {
    if (STS.compareTo(BigDecimal.ZERO) == -1) {
      if (MBV.compareTo(BigDecimal.ZERO) == 0) {
      } else {
        LSTLZZ = LSTLZZ.add(STS);
        if (LSTLZZ.compareTo(BigDecimal.ZERO) == -1) {
          LSTLZZ = BigDecimal.ZERO;
        }
        SOLZLZZ = SOLZLZZ.add(STS.multiply(BigDecimal.valueOf(5.5).divide(ZAHL100))).setScale(0, BigDecimal.ROUND_DOWN);
        if (SOLZLZZ.compareTo(BigDecimal.ZERO) == -1) {
          SOLZLZZ = BigDecimal.ZERO;
        }
        BK = BK.add(STS);
        if (BK.compareTo(BigDecimal.ZERO) == -1) {
          BK = BigDecimal.ZERO;
        }
      }
      STS = BigDecimal.ZERO;
      SOLZS = BigDecimal.ZERO;
    } else {
      MSOLZSTS();
    }
    if (R > 0) {
      BKS = STS;
    } else {
      BKS = BigDecimal.ZERO;
    }
  }

  function MSOLZSTS(): void {
    if (ZKF.compareTo(BigDecimal.ZERO) == 1) {
      SOLZSZVE= ZVE.subtract(KFB);
    } else {
      SOLZSZVE= ZVE;
    }
    if (SOLZSZVE.compareTo(BigDecimal.ONE) == -1) {
      SOLZSZVE= BigDecimal.ZERO;
      X= BigDecimal.ZERO;
    } else {
      X= SOLZSZVE.divide(BigDecimal.valueOf(KZTAB), 0, BigDecimal.ROUND_DOWN);
    }
    if (STKL < 5) {
      UPTAB26();
    } else {
      MST5_6();
    }
    SOLZSBMG= ST.multiply(BigDecimal.valueOf(f)).setScale(0,BigDecimal.ROUND_DOWN);
    if (SOLZSBMG.compareTo(SOLZFREI) == 1) {
      SOLZS= STS.multiply(BigDecimal.valueOf(5.5)).divide(ZAHL100, 0, BigDecimal.ROUND_DOWN);
    } else {
      SOLZS= BigDecimal.ZERO;
    }
  }

  function MOSONST(): void {
    ZRE4J= (JRE4.divide (ZAHL100)).setScale (2, BigDecimal.ROUND_DOWN);
    ZVBEZJ= (JVBEZ.divide (ZAHL100)).setScale (2, BigDecimal.ROUND_DOWN);
    JLFREIB= JFREIB.divide (ZAHL100, 2, BigDecimal.ROUND_DOWN);
    JLHINZU= JHINZU.divide (ZAHL100, 2, BigDecimal.ROUND_DOWN);
    MRE4();
    MRE4ABZ();
    ZRE4VP = ZRE4VP.subtract(JRE4ENT.divide(ZAHL100));
    MZTABFB();
    VFRBS1 = ((ANP.add(FVB.add(FVBZ))).multiply(ZAHL100)).setScale(2,BigDecimal.ROUND_DOWN);
    MLSTJAHR();
    WVFRBO = ((ZVE.subtract(GFB)).multiply(ZAHL100)).setScale(2, BigDecimal.ROUND_DOWN);
    if (WVFRBO.compareTo(BigDecimal.ZERO) == -1) {
      WVFRBO = BigDecimal.ZERO;
    }
    LSTOSO= ST.multiply (ZAHL100);
  }

  function MRE4SONST(): void {
    MRE4();
    FVB= FVBSO;
    MRE4ABZ();
    ZRE4VP = ZRE4VP.add(MBV.divide(ZAHL100)).subtract(JRE4ENT.divide(ZAHL100)).subtract(SONSTENT.divide(ZAHL100));
    FVBZ= FVBZSO;
    MZTABFB();
    VFRBS2 = ((((ANP.add(FVB).add(FVBZ))).multiply(ZAHL100))).subtract(VFRBS1);
  }

  function UPTAB26(): void {
    if (X.compareTo(GFB.add(ZAHL1)) == -1) {
      ST= BigDecimal.ZERO;
    } else {
      if (X.compareTo (BigDecimal.valueOf(17800)) == -1) {
        Y = (X.subtract(GFB)).divide(ZAHL10000, 6,BigDecimal.ROUND_DOWN);
        RW= Y.multiply (BigDecimal.valueOf(914.51));
        RW= RW.add (BigDecimal.valueOf(1400));
        ST= (RW.multiply (Y)).setScale (0, BigDecimal.ROUND_DOWN);
      } else {
        if (X.compareTo (BigDecimal.valueOf(69879)) == -1) {
          Y= (X.subtract (BigDecimal.valueOf(17799))).divide (ZAHL10000, 6, BigDecimal.ROUND_DOWN);
          RW= Y.multiply (BigDecimal.valueOf(173.1));
          RW= RW.add (BigDecimal.valueOf(2397));
          RW= RW.multiply (Y);
          ST= (RW.add (BigDecimal.valueOf(1034.87))).setScale (0, BigDecimal.ROUND_DOWN);
        } else {
          if (X.compareTo (BigDecimal.valueOf(277826)) == -1) {
            ST= ((X.multiply (BigDecimal.valueOf(0.42))).subtract (BigDecimal.valueOf(11135.63))).setScale (0, BigDecimal.ROUND_DOWN);
          } else {
            ST= ((X.multiply (BigDecimal.valueOf(0.45))).subtract (BigDecimal.valueOf(19470.38))).setScale (0, BigDecimal.ROUND_DOWN);
          }
        }
      }
    }
    ST= ST.multiply (BigDecimal.valueOf(KZTAB));
  }

  // MAIN
  MPARA();
  MRE4JL();
  VBEZBSO= BigDecimal.ZERO;
  MRE4();
  MRE4ABZ();
  MBERECH();
  MSONST();

  return { BK, BKS, LSTLZZ, SOLZLZZ, SOLZS, STS, VFRB, VFRBS1, VFRBS2, WVFRB, WVFRBO, WVFRBM };
}
