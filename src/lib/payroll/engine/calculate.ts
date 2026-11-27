/**
 * Brutto-Netto-Berechnungsengine (rein funktional, ohne Datenbankzugriff).
 *
 * Ablauf:
 *  1. Zeitraum (Teilmonat, SV-Tage, Steuertage)
 *  2. Positionen bewerten und steuer-/SV-rechtlich aufteilen (inkl. SFN § 3b EStG,
 *     50-€-Sachbezugsfreigrenze, Pauschalierung)
 *  3. Sozialversicherung (regulär / Minijob / Midijob, BBG, Einmalzahlungen)
 *  4. Lohnsteuer, Solidaritätszuschlag, Kirchensteuer über den amtlichen PAP
 *  5. Arbeitgeberkosten (Umlagen, Pauschsteuern)
 *  6. Netto und Auszahlung, Jahreswerte
 *
 * Alle nicht unterstützten Konstellationen werden als BLOCKING-Hinweis gemeldet;
 * eine solche Abrechnung kann nicht geprüft/abgeschlossen werden.
 */
import { calculateLohnsteuer, supportedTaxYears, type PapResult } from "../pap";
import { d, floor2, max, min, num, pct, round2, sum, type Dec } from "../money";
import { contributionGroupKey } from "../sv-keys";
import type { FederalState, LegalParameters } from "../params/types";
import {
  ENGINE_VERSION,
  type Contribution,
  type Issue,
  type PayItem,
  type PayrollInput,
  type PayrollResult,
  type ResultLine,
  type YearToDate,
} from "./types";

// ---------------------------------------------------------------------------
// Hilfsfunktionen Datum
// ---------------------------------------------------------------------------

function parseDate(s: string): Date {
  const [y, m, dd] = s.slice(0, 10).split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, dd));
}
function iso(dt: Date): string {
  return dt.toISOString().slice(0, 10);
}
function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}
function dayDiffInclusive(a: Date, b: Date): number {
  return Math.round((b.getTime() - a.getTime()) / 86400000) + 1;
}
/** Datum der Vollendung des n-ten Lebensjahres (Tag vor dem Geburtstag, § 187 Abs. 2 BGB). */
function completionOfAge(birth: Date, years: number): Date {
  const bd = new Date(Date.UTC(birth.getUTCFullYear() + years, birth.getUTCMonth(), birth.getUTCDate()));
  return new Date(bd.getTime() - 86400000);
}

const zeroContribution = (): Contribution => ({ gross: 0, employee: 0, employer: 0, employeeRate: 0, employerRate: 0 });

// ---------------------------------------------------------------------------
// Hauptfunktion
// ---------------------------------------------------------------------------

export function calculatePayroll(input: PayrollInput): PayrollResult {
  const { year, month, params: P, employee, employment, tax, sv, company, ytd } = input;
  const issues: Issue[] = [];
  const explain: string[] = [];
  const block = (code: string, message: string) => issues.push({ level: "BLOCKING", code, message });
  const warn = (code: string, message: string) => issues.push({ level: "WARNING", code, message });
  const info = (code: string, message: string) => issues.push({ level: "INFO", code, message });

  if (P.year !== year) block("PARAM_YEAR", `Parametersatz ${P.year} passt nicht zum Abrechnungsjahr ${year}.`);
  if (!supportedTaxYears().includes(year)) block("PAP_YEAR", `Für ${year} ist kein amtlicher Lohnsteuer-PAP hinterlegt.`);

  // ------------------------------------------------------------------ Zeitraum
  const calendarDays = daysInMonth(year, month);
  const monthStart = new Date(Date.UTC(year, month - 1, 1));
  const monthEnd = new Date(Date.UTC(year, month - 1, calendarDays));
  const entry = parseDate(employee.entryDate);
  const exit = employee.exitDate ? parseDate(employee.exitDate) : null;
  const from = entry > monthStart ? entry : monthStart;
  const to = exit && exit < monthEnd ? exit : monthEnd;
  let employedDays = from <= to ? dayDiffInclusive(from, to) : 0;
  if (employedDays <= 0) {
    block("NOT_EMPLOYED", "Der Mitarbeiter ist im Abrechnungsmonat laut Ein-/Austrittsdatum nicht beschäftigt.");
    employedDays = 0;
  }
  const partial = employedDays > 0 && employedDays < calendarDays;
  const svDays = partial ? Math.min(employedDays, 30) : employedDays > 0 ? 30 : 0;
  const taxDays = partial ? employedDays : 30;
  if (partial) explain.push(`Teilmonat ${iso(from)} bis ${iso(to)}: ${employedDays} Kalendertage, ${svDays} SV-Tage, Lohnsteuer nach Tagestabelle.`);

  // ------------------------------------------------------------------ Regime
  const isShortTerm = sv.personGroup === "110" || employment.employmentType === "KURZFRISTIG";
  const isMinijob = !isShortTerm && (employment.employmentType === "MINIJOB" || sv.personGroup === "109" || sv.kvKey === "6" || sv.rvKey === "5");
  const isMidijob = !isMinijob && !isShortTerm && (sv.midijob || employment.employmentType === "MIDIJOB");
  let regime: PayrollResult["regime"] = isShortTerm ? "SHORT_TERM" : isMinijob ? "MINIJOB" : isMidijob ? "MIDIJOB" : "REGULAR";
  const kvPremium = d(sv.privateKvPremium ?? 0);
  const pvPremium = d(sv.privatePvPremium ?? 0);
  const isPrivateInsured = !isMinijob && !isShortTerm && sv.kvKey === "0" && sv.pvKey === "0" && (kvPremium.gt(0) || pvPremium.gt(0));

  // Unterstützte Beitragsgruppen prüfen
  const supported = isShortTerm
    ? { kv: ["0"], rv: ["0"], av: ["0"], pv: ["0"] }
    : {
        kv: isMinijob ? ["0", "6"] : ["0", "1", "3", "9"],
        rv: isMinijob ? ["1", "5"] : ["0", "1", "3"],
        av: isMinijob ? ["0"] : ["0", "1", "2"],
        pv: isMinijob ? ["0"] : ["0", "1"],
      };
  for (const [branch, key] of [["kv", sv.kvKey], ["rv", sv.rvKey], ["av", sv.avKey], ["pv", sv.pvKey]] as const) {
    if (!supported[branch].includes(key)) {
      block("SV_KEY", isShortTerm
        ? `Kurzfristig Beschäftigte sind versicherungsfrei – Beitragsgruppe 0000 erwartet (${branch.toUpperCase()} = ${key}).`
        : `Beitragsgruppe ${branch.toUpperCase()} = ${key} wird ${isMinijob ? "bei Minijobs " : ""}nicht unterstützt.`);
    }
  }
  if (!isMinijob && !isShortTerm && !isPrivateInsured && sv.kvKey === "0" && sv.pvKey === "0" && employment.employmentType !== "WERKSTUDENT" && sv.personGroup !== "106") {
    block("PKV", "KV/PV-Beitragsgruppe 0: Für privat Versicherte bitte die Monatsbeiträge zur privaten Kranken- und Pflegeversicherung in der Personalakte hinterlegen (sonst Beitragsgruppen prüfen).");
  }
  if (isPrivateInsured && !(sv.privateBasisPremium && sv.privateBasisPremium > 0)) {
    warn("PKV_BASIS", "Beitrag zur Basiskranken-/Pflegepflichtversicherung (laut Bescheinigung/ELStAM) fehlt – für die Lohnsteuer werden die vollen PKV/PPV-Beiträge angesetzt.");
  }
  if (isMinijob && !tax.minijobFlatTax) {
    block("MINIJOB_INDIVIDUAL_TAX", "Minijob mit individueller Besteuerung nach ELStAM ist noch nicht implementiert (nur Pauschsteuer 2 %).");
  }
  if (tax.taxClass < 1 || tax.taxClass > 6) block("TAX_CLASS", "Ungültige Steuerklasse.");
  if (!tax.hasTaxId && !(isMinijob && tax.minijobFlatTax)) {
    warn("TAX_ID", "Keine Steuer-ID hinterlegt. Ohne ELStAM-Abruf ist ggf. Steuerklasse VI anzuwenden.");
  }
  if (tax.factor && tax.taxClass !== 4) info("FACTOR_IGNORED", "Faktor wird nur in Steuerklasse IV angewendet.");

  // Mindestlohn
  if (employment.payType === "HOURLY" && employment.hourlyWage && employment.hourlyWage < P.minimumWage && employment.employmentType !== "AUSZUBILDENDER") {
    warn("MIN_WAGE", `Stundenlohn ${employment.hourlyWage.toFixed(2)} € liegt unter dem gesetzlichen Mindestlohn ${P.minimumWage.toFixed(2)} €.`);
  }

  // ------------------------------------------------------------------ Positionen
  const lines: ResultLine[] = [];
  const freigrenzeItems: { item: PayItem; amount: Dec }[] = [];
  const flatItems: { amount: Dec; rate: number }[] = [];

  for (const item of input.items) {
    let amount: Dec;
    if (item.amount !== null && item.amount !== undefined) {
      amount = round2(item.amount);
    } else {
      const q = d(item.quantity ?? 0);
      const r = d(item.rate ?? 0);
      amount = item.percent !== null && item.percent !== undefined ? round2(q.times(r).times(item.percent).div(100)) : round2(q.times(r));
    }
    const line: ResultLine = {
      code: item.code,
      name: item.name,
      category: item.category,
      unit: item.unit ?? null,
      quantity: item.quantity ?? null,
      rate: item.rate ?? null,
      percent: item.percent ?? null,
      amount: amount.toNumber(),
      taxTreatment: item.taxTreatment,
      svTreatment: item.svTreatment,
      taxFlag: "",
      svFlag: "",
      taxLaufend: 0,
      taxSonstig: 0,
      taxFree: 0,
      taxFlat: 0,
      svLaufend: 0,
      svEinmal: 0,
      svFree: 0,
      inGross: !["NETTOBEZUG", "NETTOABZUG"].includes(item.category),
      isAutomatic: item.isAutomatic ?? false,
    };

    if (item.taxTreatment === "FREIGRENZE_50" || item.svTreatment === "FREIGRENZE_50") {
      freigrenzeItems.push({ item, amount });
      continue;
    }

    if (item.category === "NETTOBEZUG" || item.category === "NETTOABZUG" || item.taxTreatment === "NETTO") {
      line.inGross = false;
      line.taxFlag = "N";
      line.svFlag = "N";
      lines.push(line);
      continue;
    }

    // --- Steuer
    switch (item.taxTreatment) {
      case "LAUFEND":
        line.taxLaufend = line.amount;
        line.taxFlag = "L";
        break;
      case "SONSTIGER_BEZUG":
        line.taxSonstig = line.amount;
        line.taxFlag = "S";
        break;
      case "STEUERFREI":
        line.taxFree = line.amount;
        line.taxFlag = "F";
        break;
      case "PAUSCHAL":
        line.taxFlat = line.amount;
        line.taxFlag = "P";
        if (!item.flatTaxRate) block("FLAT_RATE", `Lohnart ${item.code}: Pauschsteuersatz fehlt.`);
        else flatItems.push({ amount, rate: item.flatTaxRate });
        break;
      case "SFN": {
        if (!item.sfnKind || item.quantity == null || item.rate == null || item.percent == null) {
          block("SFN_INPUT", `Lohnart ${item.code}: SFN-Zuschlag benötigt Stunden, Grundlohn und Prozentsatz.`);
          line.taxLaufend = line.amount;
          break;
        }
        const maxPct = P.sfn.maxPercent[item.sfnKind];
        const freePct = Math.min(item.percent, maxPct);
        const baseTax = min(item.rate, P.sfn.taxBaseMaxHourly);
        const taxFree = min(amount, round2(d(item.quantity).times(baseTax).times(freePct).div(100)));
        line.taxFree = taxFree.toNumber();
        line.taxLaufend = amount.minus(taxFree).toNumber();
        line.taxFlag = line.taxLaufend > 0 ? "F/L" : "F";
        if (item.percent > maxPct) info("SFN_OVER", `${item.name}: ${item.percent} % übersteigt den steuerfreien Höchstsatz ${maxPct} % – Mehrbetrag steuerpflichtig.`);
        if (item.rate > P.sfn.taxBaseMaxHourly) info("SFN_BASE", `${item.name}: Grundlohn über ${P.sfn.taxBaseMaxHourly} €/Std. – nur bis zur Höchstgrenze steuerfrei.`);
        break;
      }
    }

    // --- Sozialversicherung
    switch (item.svTreatment) {
      case "LAUFEND":
        line.svLaufend = line.amount;
        line.svFlag = "L";
        break;
      case "EINMALIG":
        line.svEinmal = line.amount;
        line.svFlag = "E";
        break;
      case "FREI":
        line.svFree = line.amount;
        line.svFlag = "F";
        break;
      case "SFN": {
        if (!item.sfnKind || item.quantity == null || item.rate == null || item.percent == null) {
          line.svLaufend = line.amount;
          break;
        }
        const maxPct = P.sfn.maxPercent[item.sfnKind];
        const freePct = Math.min(item.percent, maxPct);
        const baseSv = min(item.rate, P.sfn.svBaseMaxHourly);
        const svFree = min(amount, round2(d(item.quantity).times(baseSv).times(freePct).div(100)));
        line.svFree = svFree.toNumber();
        line.svLaufend = amount.minus(svFree).toNumber();
        line.svFlag = line.svLaufend > 0 ? "F/L" : "F";
        break;
      }
    }
    if (item.svTreatment === "EINMALIG" && item.taxTreatment === "LAUFEND") {
      warn("MIXED_TREATMENT", `Lohnart ${item.code}: steuerlich laufend, SV-rechtlich einmalig – bitte prüfen.`);
    }
    lines.push(line);
  }

  // 50-€-Freigrenze: alle Sachbezüge dieser Art zusammen ≤ 50 € → steuer- und SV-frei, sonst voll pflichtig
  if (freigrenzeItems.length) {
    const total = sum(freigrenzeItems.map((f) => f.amount));
    const exempt = total.lte(P.tax.benefitInKindExemptionMonth);
    for (const f of freigrenzeItems) {
      const line: ResultLine = {
        code: f.item.code,
        name: f.item.name,
        category: f.item.category,
        unit: f.item.unit ?? null,
        quantity: f.item.quantity ?? null,
        rate: f.item.rate ?? null,
        percent: f.item.percent ?? null,
        amount: f.amount.toNumber(),
        taxTreatment: f.item.taxTreatment,
        svTreatment: f.item.svTreatment,
        taxFlag: exempt ? "F" : "L",
        svFlag: exempt ? "F" : "L",
        taxLaufend: exempt ? 0 : f.amount.toNumber(),
        taxSonstig: 0,
        taxFree: exempt ? f.amount.toNumber() : 0,
        taxFlat: 0,
        svLaufend: exempt ? 0 : f.amount.toNumber(),
        svEinmal: 0,
        svFree: exempt ? f.amount.toNumber() : 0,
        inGross: true,
        isAutomatic: f.item.isAutomatic ?? false,
      };
      lines.push(line);
    }
    explain.push(
      exempt
        ? `Sachbezüge mit Freigrenze: ${total.toFixed(2)} € ≤ ${P.tax.benefitInKindExemptionMonth} € → steuer- und beitragsfrei.`
        : `Sachbezüge mit Freigrenze: ${total.toFixed(2)} € > ${P.tax.benefitInKindExemptionMonth} € → Freigrenze überschritten, voll steuer- und beitragspflichtig.`,
    );
  }

  // Arbeitgeberzuschuss zur privaten Kranken-/Pflegeversicherung (§ 257 SGB V, § 61 SGB XI; steuerfrei § 3 Nr. 62 EStG)
  let privateInsurance: PayrollResult["sv"]["privateInsurance"] = null;
  let pkvSubsidyMonthly = d(0);
  if (isPrivateInsured) {
    const saxonyPv = (tax.federalState as FederalState) === "SN";
    const svDaysPkv = employedDays < calendarDays ? Math.min(employedDays, 30) : 30;
    const share = d(svDaysPkv).div(30);
    const kvBase = min(sum(lines.map((l) => l.svLaufend)), d(P.sv.bbgKvPvMonth).times(share));
    const kvCap = round2(pct(kvBase, P.sv.kvGeneralRate / 2 + P.sv.kvAverageAdditionalRate / 2));
    const pvCap = round2(pct(kvBase, saxonyPv ? P.sv.pvEmployerRateSaxony : P.sv.pvEmployerRate));
    const kvSubsidy = min(kvCap, round2(kvPremium.div(2).times(share)));
    const pvSubsidy = min(pvCap, round2(pvPremium.div(2).times(share)));
    // Für die Lohnsteuer (PKPVAGZ) ist der Zuschuss als Monatsbetrag anzugeben
    const kvBaseFull = min(sum(lines.map((l) => l.svLaufend)).div(share), P.sv.bbgKvPvMonth);
    pkvSubsidyMonthly = min(round2(pct(kvBaseFull, P.sv.kvGeneralRate / 2 + P.sv.kvAverageAdditionalRate / 2)), round2(kvPremium.div(2)))
      .plus(min(round2(pct(kvBaseFull, saxonyPv ? P.sv.pvEmployerRateSaxony : P.sv.pvEmployerRate)), round2(pvPremium.div(2))));
    const basis = d(sv.privateBasisPremium && sv.privateBasisPremium > 0 ? sv.privateBasisPremium : kvPremium.plus(pvPremium));
    privateInsurance = { kvPremium: num(kvPremium), pvPremium: num(pvPremium), kvSubsidy: num(kvSubsidy), pvSubsidy: num(pvSubsidy), basisPremium: num(basis) };
    const subsidyLine = (code: string, name: string, amount: Dec): ResultLine => ({
      code, name, category: "SONSTIGES", unit: "EUR", quantity: null, rate: null, percent: null, amount: num(amount),
      taxTreatment: "STEUERFREI", svTreatment: "FREI", taxFlag: "F", svFlag: "F", taxLaufend: 0, taxSonstig: 0, taxFree: num(amount), taxFlat: 0,
      svLaufend: 0, svEinmal: 0, svFree: num(amount), inGross: true, isAutomatic: true,
    });
    if (kvSubsidy.gt(0)) lines.push(subsidyLine("450", "AG-Zuschuss Krankenversicherung", kvSubsidy));
    if (pvSubsidy.gt(0)) lines.push(subsidyLine("451", "AG-Zuschuss Pflegeversicherung", pvSubsidy));
    explain.push(`Private KV/PV: Zuschuss KV ${kvSubsidy.toFixed(2)} € (max. ${kvCap.toFixed(2)} € bzw. ½ Beitrag), PV ${pvSubsidy.toFixed(2)} € (max. ${pvCap.toFixed(2)} €) – steuer- und beitragsfrei.`);
  }

  const inGross = lines.filter((l) => l.inGross);
  const grossTotal = sum(inGross.map((l) => l.amount));
  const taxLaufend = sum(lines.map((l) => l.taxLaufend));
  const taxSonstig = sum(lines.map((l) => l.taxSonstig));
  const taxFree = sum(lines.map((l) => l.taxFree));
  const flatTaxedGross = sum(lines.map((l) => l.taxFlat));
  const svLaufend = sum(lines.map((l) => l.svLaufend));
  const svEinmal = sum(lines.map((l) => l.svEinmal));
  const nonCash = sum(lines.filter((l) => l.category === "SACHBEZUG").map((l) => l.amount));
  const netAdditions = sum(lines.filter((l) => l.category === "NETTOBEZUG").map((l) => l.amount));
  const netDeductions = sum(lines.filter((l) => l.category === "NETTOABZUG").map((l) => l.amount));
  const hoursPaid = sum(lines.filter((l) => l.unit === "STD" && l.percent === null).map((l) => l.quantity ?? 0));

  if (grossTotal.lte(0)) warn("NO_GROSS", "Kein Bruttoentgelt im Abrechnungsmonat.");
  if (lines.some((l) => l.amount < 0 && l.inGross)) warn("NEGATIVE_LINE", "Negative Bruttopositionen vorhanden – bitte prüfen.");

  // ------------------------------------------------------------------ Merkmale PV
  const birth = parseDate(employee.birthDate);
  const age23 = completionOfAge(birth, 23);
  const pvChildlessApplies =
    sv.pvKey === "1" && sv.numberOfChildren === 0 &&
    (age23.getUTCFullYear() < year || (age23.getUTCFullYear() === year && age23.getUTCMonth() + 1 < month));
  const pvReductionChildren = sv.numberOfChildren > 0 ? Math.max(0, Math.min(sv.childrenUnder25, P.sv.pvReductionMaxChildren) - 1) : 0;
  if (sv.childrenUnder25 > sv.numberOfChildren) warn("CHILDREN", "Kinder unter 25 größer als Kinderanzahl – bitte Stammdaten prüfen.");
  const saxony = (tax.federalState as FederalState) === "SN";

  // ------------------------------------------------------------------ Sozialversicherung
  const kv = zeroContribution();
  const rv = zeroContribution();
  const av = zeroContribution();
  const pv = zeroContribution();
  let midijobInfo: PayrollResult["sv"]["midijob"] = null;
  let oneTime: PayrollResult["sv"]["oneTimePayment"] = null;
  let u1 = d(0), u2 = d(0), insolvency = d(0), flatTaxMinijob = d(0), flatTaxShortTerm = d(0);
  let insoBase = d(0);
  let marchClause: { kvE: Dec; rvE: Dec; params: LegalParameters; zb: number } | null = null;

  const kvAddRate = sv.kvAdditionalRate;
  const kvRateFor = (key: string) => (key === "3" ? P.sv.kvReducedRate : P.sv.kvGeneralRate);
  const pvEmployerRate = saxony ? P.sv.pvEmployerRateSaxony : P.sv.pvEmployerRate;
  const pvEmployeeBase = P.sv.pvRate - pvEmployerRate;
  const pvEmployeeRate = pvEmployeeBase + (pvChildlessApplies ? P.sv.pvChildlessSurcharge : 0) - pvReductionChildren * P.sv.pvReductionPerChild;

  if (["1", "3", "9"].includes(sv.kvKey) && !isMinijob && kvAddRate <= 0) {
    warn("KV_ZB", "KV-Zusatzbeitrag ist 0 % – bitte Satz der Krankenkasse hinterlegen.");
  }

  const svBase = svLaufend.plus(svEinmal); // Entgelt für Minijob/Midijob-Prüfung
  const prorate = (monthly: number) => round2(d(monthly).times(svDays).div(30));

  if (regime === "SHORT_TERM") {
    // Versicherungsfrei; Umlagen an die Minijob-Zentrale (U1 nur bei Beschäftigung > 4 Wochen)
    const ST = P.shortTerm;
    if (!exit) {
      warn("SHORT_TERM_NO_END", `Kurzfristige Beschäftigung ohne Austrittsdatum: Die Befristung auf ${ST.maxMonths} Monate bzw. ${ST.maxWorkingDays} Arbeitstage im Kalenderjahr muss im Voraus feststehen.`);
    } else {
      const limitDate = new Date(Date.UTC(entry.getUTCFullYear(), entry.getUTCMonth() + ST.maxMonths, entry.getUTCDate() - 1));
      if (exit > limitDate) warn("SHORT_TERM_DURATION", `Beschäftigungsdauer überschreitet ${ST.maxMonths} Monate – kurzfristige Beschäftigung prüfen (ggf. ${ST.maxWorkingDays}-Arbeitstage-Regel).`);
    }
    const durationDays = exit ? dayDiffInclusive(entry, exit) : Infinity;
    if (company.u1Participation && durationDays >= ST.u1MinDays) u1 = round2(pct(svBase, P.minijob.u1Rate));
    u2 = round2(pct(svBase, P.minijob.u2Rate));
    insolvency = round2(pct(min(svBase, prorate(P.sv.bbgRvAvMonth)), P.sv.insolvencyRate));
    explain.push(`Kurzfristige Beschäftigung: sozialversicherungsfrei; Umlagen U1${durationDays >= ST.u1MinDays ? "" : " (entfällt, ≤ 4 Wochen)"}/U2/Insolvenzgeld nach Sätzen der Minijob-Zentrale.`);
    info("SHORT_TERM_CHECK", "Kurzfristige Beschäftigung: Vorbeschäftigungen im Kalenderjahr (Zeitgrenzen) und fehlende Berufsmäßigkeit sind zu prüfen und zu dokumentieren.");
  } else if (regime === "MINIJOB") {
    const limit = prorate(P.minijob.limitMonth);
    if (svBase.gt(limit)) {
      warn("MINIJOB_LIMIT", `Entgelt ${svBase.toFixed(2)} € überschreitet die Geringfügigkeitsgrenze ${limit.toFixed(2)} € – nur bei gelegentlichem, unvorhersehbarem Überschreiten zulässig.`);
    }
    const base = svBase;
    if (sv.kvKey === "6") {
      kv.gross = num(base);
      kv.employer = num(pct(base, P.minijob.kvFlatRate));
      kv.employerRate = P.minijob.kvFlatRate;
    }
    rv.gross = num(base);
    const rvAg = round2(pct(base, P.minijob.rvEmployerRate));
    rv.employer = rvAg.toNumber();
    rv.employerRate = P.minijob.rvEmployerRate;
    if (sv.rvKey === "1") {
      const minBase = prorate(P.minijob.rvMinimumBase);
      const rvBase = max(base, minBase);
      const totalRv = round2(pct(rvBase, P.sv.rvRate));
      rv.employee = num(totalRv.minus(rvAg));
      rv.employeeRate = Number((P.sv.rvRate - P.minijob.rvEmployerRate).toFixed(2));
      if (base.lt(minBase)) info("RV_MIN_BASE", `RV-Mindestbeitragsbemessungsgrundlage ${minBase.toFixed(2)} € angewendet.`);
      explain.push(`Minijob RV: Gesamtbeitrag ${P.sv.rvRate} % von ${rvBase.toFixed(2)} € = ${totalRv.toFixed(2)} €, AG-Pauschale ${P.minijob.rvEmployerRate} % = ${rvAg.toFixed(2)} €, AN-Aufstockung ${rv.employee.toFixed(2)} €.`);
    }
    if (company.u1Participation) u1 = round2(pct(base, P.minijob.u1Rate));
    u2 = round2(pct(base, P.minijob.u2Rate));
    insolvency = round2(pct(base, P.sv.insolvencyRate));
  } else if (regime === "MIDIJOB" || regime === "REGULAR") {
    // Midijob-Prüfung
    const G = prorate(P.minijob.limitMonth);
    const O = prorate(P.midijob.upperLimitMonth);
    if (regime === "MIDIJOB") {
      if (svBase.lte(G)) {
        block("MIDIJOB_RANGE", `Entgelt ${svBase.toFixed(2)} € liegt nicht über der Geringfügigkeitsgrenze – Midijob-Formel nicht anwendbar (Minijob prüfen).`);
      } else if (svBase.gt(O)) {
        warn("MIDIJOB_ABOVE", `Entgelt ${svBase.toFixed(2)} € liegt über ${O.toFixed(2)} € – reguläre Beitragsberechnung angewendet.`);
        regime = "REGULAR";
      }
    }

    if (regime === "MIDIJOB") {
      const F = d(P.midijob.factorF);
      const AE = svBase;
      const span = O.minus(G);
      const be = round2(F.times(G).plus(O.div(span).minus(G.div(span).times(F)).times(AE.minus(G))));
      const beAn = round2(O.div(span).times(AE.minus(G)));
      midijobInfo = { ae: num(AE), be: be.toNumber(), beEmployee: beAn.toNumber(), factorF: P.midijob.factorF, lowerLimit: G.toNumber(), upperLimit: O.toNumber() };
      explain.push(`Übergangsbereich: AE ${AE.toFixed(2)} €, F ${P.midijob.factorF}, BE gesamt ${be.toFixed(2)} €, BE Arbeitnehmer ${beAn.toFixed(2)} €.`);
      warn("MIDIJOB_UNVALIDATED", "Midijob-Berechnung nach § 20 Abs. 2a SGB IV implementiert, aber noch nicht gegen eine amtliche Beispielrechnung validiert – Ergebnis bitte prüfen.");

      // Gesamtbeitrag aus BE, Arbeitnehmeranteil aus BE_AN, Arbeitgeber trägt die Differenz
      const midi = (c: Contribution, totalRate: number, anRateBase: number, anExtra: number) => {
        c.gross = be.toNumber();
        const anBase = round2(pct(beAn, anRateBase));
        const total = round2(pct(be, totalRate));
        c.employee = num(pct(beAn, anRateBase + anExtra));
        c.employer = num(total.minus(anBase));
        c.employeeRate = Number((anRateBase + anExtra).toFixed(3));
        c.employerRate = Number((totalRate - anRateBase).toFixed(3));
      };
      if (["1", "3", "9"].includes(sv.kvKey)) midi(kv, kvRateFor(sv.kvKey) + kvAddRate, kvRateFor(sv.kvKey) / 2 + kvAddRate / 2, 0);
      if (sv.rvKey === "1") midi(rv, P.sv.rvRate, P.sv.rvRate / 2, 0);
      if (sv.avKey === "1") midi(av, P.sv.avRate, P.sv.avRate / 2, 0);
      if (sv.pvKey === "1") midi(pv, P.sv.pvRate, pvEmployeeBase, pvEmployeeRate - pvEmployeeBase);
      insoBase = min(svBase, prorate(P.sv.bbgRvAvMonth));
      if (svEinmal.gt(0)) info("MIDIJOB_ONE_TIME", "Einmalzahlung im Übergangsbereich dem Monatsentgelt zugerechnet.");
    } else {
      // ---------------- Regulär: BBG, Einmalzahlungen
      const bbgKv = prorate(P.sv.bbgKvPvMonth);
      const bbgRv = prorate(P.sv.bbgRvAvMonth);
      const kvL = min(svLaufend, bbgKv);
      const rvL = min(svLaufend, bbgRv);
      let kvE = d(0), rvE = d(0);
      if (svEinmal.gt(0)) {
        if (!ytd.complete) {
          warn("YTD_INCOMPLETE", "Für die Einmalzahlung fehlen Vorwerte des Jahres (nicht alle Vormonate in diesem Programm abgerechnet). Anteilige Jahres-BBG ggf. ungenau.");
        }
        const days = ytd.svDays + svDays;
        const roomKv = max(0, d(P.sv.bbgKvPvMonth).times(days).div(30).minus(ytd.kvGross).minus(kvL));
        const roomRv = max(0, d(P.sv.bbgRvAvMonth).times(days).div(30).minus(ytd.rvGross).minus(rvL));
        kvE = round2(min(svEinmal, roomKv));
        rvE = round2(min(svEinmal, roomRv));
        oneTime = { amount: num(svEinmal), kv: kvE.toNumber(), rv: rvE.toNumber(), av: rvE.toNumber(), pv: kvE.toNumber() };
        explain.push(`Einmalzahlung ${svEinmal.toFixed(2)} €: anteilige Jahres-BBG (${days} SV-Tage) – beitragspflichtig KV/PV ${kvE.toFixed(2)} €, RV/AV ${rvE.toFixed(2)} €.`);
        // Märzklausel (§ 23a Abs. 4 SGB IV): maßgeblich ist die KV-BBG, bei KV-Freiheit die RV-BBG
        const kvInsured = ["1", "3", "9"].includes(sv.kvKey);
        const decisiveExceeded = kvInsured ? kvE.lt(svEinmal) : ["1", "3"].includes(sv.rvKey) && rvE.lt(svEinmal);
        if (month <= 3 && decisiveExceeded && entry < new Date(Date.UTC(year, 0, 1))) {
          const prev = input.previousYear;
          if (!prev || !prev.params || prev.ytd.months === 0 || !prev.ytd.complete) {
            block("MAERZKLAUSEL", "Märzklausel: Die Einmalzahlung ist dem Vorjahr zuzuordnen, aber vollständige Vorjahreswerte (abgeschlossene Abrechnungen des Vorjahres in diesem Programm) bzw. Vorjahresparameter fehlen.");
          } else {
            const PP = prev.params;
            const roomKvP = max(0, d(PP.sv.bbgKvPvMonth).times(prev.ytd.svDays).div(30).minus(prev.ytd.kvGross));
            const roomRvP = max(0, d(PP.sv.bbgRvAvMonth).times(prev.ytd.svDays).div(30).minus(prev.ytd.rvGross));
            marchClause = { kvE: round2(min(svEinmal, roomKvP)), rvE: round2(min(svEinmal, roomRvP)), params: PP, zb: prev.kvAdditionalRate ?? kvAddRate };
            kvE = d(0);
            rvE = d(0);
            oneTime = { amount: num(svEinmal), kv: marchClause.kvE.toNumber(), rv: marchClause.rvE.toNumber(), av: marchClause.rvE.toNumber(), pv: marchClause.kvE.toNumber(), assignedToPreviousYear: true };
            explain.push(`Märzklausel: Einmalzahlung ${svEinmal.toFixed(2)} € wird beitragsrechtlich dem Dezember ${year - 1} zugeordnet (anteilige Vorjahres-BBG, ${prev.ytd.svDays} SV-Tage): beitragspflichtig KV/PV ${marchClause.kvE.toFixed(2)} €, RV/AV ${marchClause.rvE.toFixed(2)} € mit Beitragssätzen ${year - 1}.`);
            info("MAERZKLAUSEL_APPLIED", `Märzklausel angewendet – Beiträge der Einmalzahlung sind als Beiträge für Dezember ${year - 1} nachzuweisen (Beitragsnachweis Vorjahr).`);
          }
        }
      }
      const kvGross = kvL.plus(kvE);
      const rvGross = rvL.plus(rvE);
      insoBase = rvGross.plus(marchClause ? marchClause.rvE : 0);
      const reg = (c: Contribution, base: Dec, anRate: number, agRate: number) => {
        c.gross = num(base);
        c.employee = num(pct(base, anRate));
        c.employer = num(pct(base, agRate));
        c.employeeRate = Number(anRate.toFixed(3));
        c.employerRate = Number(agRate.toFixed(3));
      };
      if (["1", "3", "9"].includes(sv.kvKey)) {
        const half = kvRateFor(sv.kvKey) / 2 + kvAddRate / 2;
        reg(kv, kvGross, half, half);
      }
      if (sv.rvKey === "1") reg(rv, rvGross, P.sv.rvRate / 2, P.sv.rvRate / 2);
      if (sv.rvKey === "3") reg(rv, rvGross, 0, P.sv.rvRate / 2);
      if (sv.avKey === "1") reg(av, rvGross, P.sv.avRate / 2, P.sv.avRate / 2);
      if (sv.avKey === "2") reg(av, rvGross, 0, P.sv.avRate / 2);
      if (sv.pvKey === "1") reg(pv, kvGross, pvEmployeeRate, pvEmployerRate);
      if (marchClause) {
        // Beiträge auf die Einmalzahlung mit den Sätzen des Vorjahres
        const PP = marchClause.params;
        const pvAgPrev = saxony ? PP.sv.pvEmployerRateSaxony : PP.sv.pvEmployerRate;
        const age23Prev = age23.getUTCFullYear() < year - 1 || (age23.getUTCFullYear() === year - 1 && age23.getUTCMonth() + 1 < 12);
        const pvAnPrev = PP.sv.pvRate - pvAgPrev + (sv.pvKey === "1" && sv.numberOfChildren === 0 && age23Prev ? PP.sv.pvChildlessSurcharge : 0) - pvReductionChildren * PP.sv.pvReductionPerChild;
        const addTo = (c: Contribution, base: Dec, anRate: number, agRate: number) => {
          c.employee = num(d(c.employee).plus(pct(base, anRate)));
          c.employer = num(d(c.employer).plus(pct(base, agRate)));
        };
        if (["1", "3", "9"].includes(sv.kvKey)) {
          const half = (sv.kvKey === "3" ? PP.sv.kvReducedRate : PP.sv.kvGeneralRate) / 2 + marchClause.zb / 2;
          addTo(kv, round2(marchClause.kvE), half, half);
        }
        if (sv.rvKey === "1") addTo(rv, marchClause.rvE, PP.sv.rvRate / 2, PP.sv.rvRate / 2);
        if (sv.rvKey === "3") addTo(rv, marchClause.rvE, 0, PP.sv.rvRate / 2);
        if (sv.avKey === "1") addTo(av, marchClause.rvE, PP.sv.avRate / 2, PP.sv.avRate / 2);
        if (sv.avKey === "2") addTo(av, marchClause.rvE, 0, PP.sv.avRate / 2);
        if (sv.pvKey === "1") addTo(pv, marchClause.kvE, pvAnPrev, pvAgPrev);
      }
      if (svLaufend.gt(bbgKv)) explain.push(`KV/PV-Entgelt auf Beitragsbemessungsgrenze ${bbgKv.toFixed(2)} € begrenzt.`);
      if (svLaufend.gt(bbgRv)) explain.push(`RV/AV-Entgelt auf Beitragsbemessungsgrenze ${bbgRv.toFixed(2)} € begrenzt.`);
    }

    // Umlagen (Basis: tatsächliches Entgelt bis RV-BBG; U1/U2 ohne Einmalzahlungen)
    const bbgRvMonth = prorate(P.sv.bbgRvAvMonth);
    const uBase = min(svLaufend, bbgRvMonth);
    if (company.u1Participation) u1 = round2(pct(uBase, sv.u1Rate));
    u2 = round2(pct(uBase, sv.u2Rate));
    insolvency = round2(pct(insoBase, P.sv.insolvencyRate));
    if (sv.u2Rate <= 0) warn("U2_RATE", "Kein U2-Umlagesatz der Krankenkasse hinterlegt.");
  }

  if (pvChildlessApplies) explain.push(`PV-Beitragszuschlag für Kinderlose ${P.sv.pvChildlessSurcharge} % (AN).`);
  if (pvReductionChildren > 0) explain.push(`PV-Beitragsabschlag ${pvReductionChildren} × ${P.sv.pvReductionPerChild} % (AN).`);

  const svEmployee = sum([kv.employee, rv.employee, av.employee, pv.employee]);
  const svEmployer = sum([kv.employer, rv.employer, av.employer, pv.employer]);

  // ------------------------------------------------------------------ Lohnsteuer
  let incomeTax = d(0), solidarity = d(0), churchTax = d(0);
  let incomeTaxOther = d(0), solidarityOther = d(0), churchTaxOther = d(0);
  let papResult: PapResult | null = null;
  let jre4: number | null = null;
  const church = tax.denomination !== "--" && tax.denomination !== "";
  const churchRate = church ? P.tax.churchRate[tax.federalState as FederalState] ?? 9 : 0;
  const taxMethod: PayrollResult["taxMethod"] =
    isMinijob && tax.minijobFlatTax ? "MINIJOB_FLAT" : isShortTerm && tax.shortTermFlatTax ? "SHORT_TERM_FLAT" : "INDIVIDUAL";
  let shortTermFlatSoli = d(0), shortTermFlatChurch = d(0);

  if (taxMethod === "SHORT_TERM_FLAT") {
    const ST = P.shortTerm;
    const flatBase = taxLaufend.plus(taxSonstig);
    if (employment.payType === "HOURLY" && employment.hourlyWage && employment.hourlyWage > ST.flatTaxMaxHourlyWage) {
      block("SHORT_TERM_FLAT_HOURLY", `Pauschsteuer 25 % unzulässig: Stundenlohn ${employment.hourlyWage.toFixed(2)} € übersteigt ${ST.flatTaxMaxHourlyWage.toFixed(2)} € (§ 40a Abs. 4 EStG). Bitte nach ELStAM besteuern.`);
    }
    warn("SHORT_TERM_FLAT_CONDITIONS", `Pauschsteuer 25 %: nur zulässig bei gelegentlicher Beschäftigung von höchstens ${ST.flatTaxMaxConsecutiveDays} zusammenhängenden Arbeitstagen und durchschnittlich höchstens ${ST.flatTaxMaxDailyWage} € je Arbeitstag (oder unvorhersehbar sofort erforderlicher Beschäftigung) – bitte bestätigen.`);
    flatTaxShortTerm = floor2(pct(flatBase, ST.flatTaxRate));
    shortTermFlatSoli = floor2(pct(flatTaxShortTerm, P.tax.soliRateFlat));
    shortTermFlatChurch = floor2(pct(flatTaxShortTerm, P.tax.churchRateFlat[tax.federalState as FederalState] ?? 7));
    explain.push(`Pauschale Lohnsteuer kurzfristige Beschäftigung ${ST.flatTaxRate} % von ${flatBase.toFixed(2)} € = ${flatTaxShortTerm.toFixed(2)} €, Soli ${shortTermFlatSoli.toFixed(2)} €, pauschale KiSt ${shortTermFlatChurch.toFixed(2)} € (trägt der Arbeitgeber).`);
  } else if (taxMethod === "MINIJOB_FLAT") {
    const flatBase = taxLaufend.plus(taxSonstig);
    flatTaxMinijob = floor2(pct(flatBase, P.minijob.flatTaxRate));
    explain.push(`Einheitliche Pauschsteuer ${P.minijob.flatTaxRate} % (§ 40a Abs. 2 EStG) von ${flatBase.toFixed(2)} € = ${flatTaxMinijob.toFixed(2)} € (trägt der Arbeitgeber).`);
  } else if (supportedTaxYears().includes(year) && employedDays > 0) {
    // Altersentlastungsbetrag
    const age64 = completionOfAge(birth, 64);
    const alter1 = age64 < new Date(Date.UTC(year, 0, 1)) ? 1 : 0;
    const ajahr = alter1 ? age64.getUTCFullYear() + 1 : 0;
    if (alter1) info("ALTER", "Altersentlastungsbetrag wird gemäß PAP berücksichtigt.");

    const common = {
      year,
      taxClass: tax.taxClass as 1 | 2 | 3 | 4 | 5 | 6,
      childAllowances: tax.childAllowances,
      church,
      kvAdditionalRate: ["1", "3", "9"].includes(sv.kvKey) ? kvAddRate : P.sv.kvAverageAdditionalRate,
      pkv: (isPrivateInsured ? 1 : 0) as 0 | 1,
      pkpv: privateInsurance?.basisPremium ?? 0,
      pkpvagz: isPrivateInsured ? Math.min(num(pkvSubsidyMonthly), privateInsurance?.basisPremium ?? 0) : 0,
      pvSaxony: saxony,
      pvChildless: pvChildlessApplies,
      pvReductionChildren,
      krv: (sv.rvKey === "1" ? 0 : 1) as 0 | 1,
      alv: (sv.avKey === "1" ? 0 : 1) as 0 | 1,
      factor: tax.factor ?? null,
      alter1: alter1 as 0 | 1,
      ajahr,
    };

    if (taxSonstig.gt(0)) {
      const monthsAfter = (() => {
        const lastMonth = exit && exit.getUTCFullYear() === year ? exit.getUTCMonth() + 1 : 12;
        return Math.max(0, lastMonth - month);
      })();
      const fullMonthEq = partial ? taxLaufend.times(30).div(taxDays) : taxLaufend;
      const j = round2(d(ytd.taxLaufend).plus(taxLaufend).plus(fullMonthEq.times(monthsAfter)).plus(ytd.taxSonstig));
      jre4 = j.toNumber();
      explain.push(`Sonstiger Bezug ${taxSonstig.toFixed(2)} €: voraussichtlicher Jahresarbeitslohn ${j.toFixed(2)} € (Vorwerte ${(ytd.taxLaufend + ytd.taxSonstig).toFixed(2)} € + laufend hochgerechnet).`);
      if (!ytd.complete) warn("YTD_INCOMPLETE_TAX", "Vorwerte des Jahres unvollständig – voraussichtlicher Jahresarbeitslohn für den sonstigen Bezug ggf. ungenau.");
    }

    if (!partial) {
      papResult = calculateLohnsteuer({
        ...common,
        lzz: 2,
        re4: taxLaufend.toNumber(),
        lzzFreibetrag: tax.monthlyAllowance,
        lzzHinzurechnung: tax.monthlyAddition,
        sonstb: taxSonstig.toNumber(),
        jre4: jre4 ?? 0,
        jfreib: tax.monthlyAllowance * 12,
        jhinzu: tax.monthlyAddition * 12,
      });
      incomeTax = d(papResult.lst);
      solidarity = d(papResult.soli);
      churchTax = church ? floor2(pct(papResult.bk, churchRate)) : d(0);
      explain.push(`Lohnsteuer (Monatstabelle, StKl ${tax.taxClass}, ZKF ${tax.childAllowances}) auf ${taxLaufend.toFixed(2)} € = ${papResult.lst.toFixed(2)} €.`);
    } else {
      // Teilmonat: Tageslohnsteuer × Kalendertage
      const perDay = floor2(taxLaufend.div(taxDays));
      papResult = calculateLohnsteuer({
        ...common,
        lzz: 4,
        re4: perDay.toNumber(),
        lzzFreibetrag: floor2(d(tax.monthlyAllowance).times(12).div(360)).toNumber(),
        lzzHinzurechnung: floor2(d(tax.monthlyAddition).times(12).div(360)).toNumber(),
        sonstb: taxSonstig.toNumber(),
        jre4: jre4 ?? 0,
        jfreib: tax.monthlyAllowance * 12,
        jhinzu: tax.monthlyAddition * 12,
      });
      incomeTax = round2(d(papResult.lst).times(taxDays));
      solidarity = round2(d(papResult.soli).times(taxDays));
      churchTax = church ? floor2(pct(d(papResult.bk).times(taxDays), churchRate)) : d(0);
      explain.push(`Lohnsteuer Teilmonat: Tageslohn ${perDay.toFixed(2)} € → ${papResult.lst.toFixed(2)} € × ${taxDays} Tage = ${incomeTax.toFixed(2)} €.`);
    }
    if (taxSonstig.gt(0)) {
      incomeTaxOther = d(papResult.sts);
      solidarityOther = d(papResult.solzs);
      churchTaxOther = church ? floor2(pct(papResult.bks, churchRate)) : d(0);
      explain.push(`Lohnsteuer auf sonstigen Bezug: ${papResult.sts.toFixed(2)} €, Soli ${papResult.solzs.toFixed(2)} €.`);
    }
    if (church) explain.push(`Kirchensteuer ${churchRate} % (${tax.federalState}) auf Bemessungsgrundlage ${(papResult.bk * (partial ? taxDays : 1)).toFixed(2)} €.`);
  }

  // Pauschal versteuerte Bezüge (z. B. Fahrtkostenzuschuss 15 %) – Arbeitgeber
  let flatTaxOther = d(0), flatSoli = d(0), flatChurch = d(0);
  for (const f of flatItems) {
    const lst = floor2(pct(f.amount, f.rate));
    flatTaxOther = flatTaxOther.plus(lst);
    flatSoli = flatSoli.plus(floor2(pct(lst, P.tax.soliRateFlat)));
    flatChurch = flatChurch.plus(floor2(pct(lst, P.tax.churchRateFlat[tax.federalState as FederalState] ?? 7)));
  }
  if (flatTaxOther.gt(0)) explain.push(`Pauschale Lohnsteuer (AG) ${flatTaxOther.toFixed(2)} €, Soli ${flatSoli.toFixed(2)} €, pauschale KiSt ${flatChurch.toFixed(2)} €.`);

  // ------------------------------------------------------------------ Netto
  const taxTotal = sum([incomeTax, solidarity, churchTax, incomeTaxOther, solidarityOther, churchTaxOther]);
  const netEarnings = grossTotal.minus(taxTotal).minus(svEmployee);
  const payout = netEarnings.minus(nonCash).plus(netAdditions).minus(netDeductions);
  if (payout.lt(0)) block("NEGATIVE_PAYOUT", "Der Auszahlungsbetrag ist negativ.");
  if (nonCash.gt(0)) explain.push(`Sachbezüge ${nonCash.toFixed(2)} € werden nicht ausgezahlt (Abzug vom Netto).`);

  flatSoli = flatSoli.plus(shortTermFlatSoli);
  flatChurch = flatChurch.plus(shortTermFlatChurch);
  const additional = sum([u1, u2, insolvency, flatTaxMinijob, flatTaxShortTerm, flatTaxOther, flatSoli, flatChurch]);
  const totalCost = grossTotal.plus(svEmployer).plus(additional);

  // ------------------------------------------------------------------ Jahreswerte
  const ytdAfter: YearToDate = {
    months: ytd.months + 1,
    svDays: ytd.svDays + svDays,
    grossTotal: num(d(ytd.grossTotal).plus(grossTotal)),
    taxLaufend: num(d(ytd.taxLaufend).plus(taxMethod === "INDIVIDUAL" ? taxLaufend : 0)),
    taxSonstig: num(d(ytd.taxSonstig).plus(taxMethod === "INDIVIDUAL" ? taxSonstig : 0)),
    kvGross: num(d(ytd.kvGross).plus(kv.gross)),
    rvGross: num(d(ytd.rvGross).plus(rv.gross)),
    avGross: num(d(ytd.avGross).plus(av.gross)),
    pvGross: num(d(ytd.pvGross).plus(pv.gross)),
    incomeTax: num(d(ytd.incomeTax).plus(incomeTax).plus(incomeTaxOther)),
    solidarity: num(d(ytd.solidarity).plus(solidarity).plus(solidarityOther)),
    churchTax: num(d(ytd.churchTax).plus(churchTax).plus(churchTaxOther)),
    flatTax: num(d(ytd.flatTax).plus(flatTaxMinijob).plus(flatTaxShortTerm).plus(flatTaxOther)),
    svEmployee: num(d(ytd.svEmployee).plus(svEmployee)),
    svEmployer: num(d(ytd.svEmployer).plus(svEmployer)),
    taxFree: num(d(ytd.taxFree).plus(taxFree)),
    netPay: num(d(ytd.netPay).plus(netEarnings)),
    payout: num(d(ytd.payout).plus(payout)),
    employerCost: num(d(ytd.employerCost).plus(totalCost)),
    complete: ytd.complete,
  };

  for (const r of P.reviewNotes) info("PARAM_REVIEW", r);

  return {
    engineVersion: ENGINE_VERSION,
    regime,
    taxMethod,
    period: { year, month, from: iso(from), to: iso(to), calendarDays, employedDays, svDays, taxDays, partial },
    lines,
    totals: {
      grossTotal: num(grossTotal),
      taxGross: num(taxMethod === "INDIVIDUAL" ? taxLaufend.plus(taxSonstig) : 0),
      taxLaufend: num(taxLaufend),
      taxSonstig: num(taxSonstig),
      taxFree: num(taxFree),
      flatTaxedGross: num(taxMethod !== "INDIVIDUAL" ? taxLaufend.plus(taxSonstig).plus(flatTaxedGross) : flatTaxedGross),
      svLaufend: num(svLaufend),
      svEinmal: num(svEinmal),
      nonCashBenefits: num(nonCash),
      netAdditions: num(netAdditions),
      netDeductions: num(netDeductions),
      hoursPaid: hoursPaid.toNumber(),
    },
    tax: {
      taxClass: tax.taxClass,
      childAllowances: tax.childAllowances,
      denomination: tax.denomination,
      churchRate,
      incomeTax: num(incomeTax),
      solidarity: num(solidarity),
      churchTax: num(churchTax),
      incomeTaxOther: num(incomeTaxOther),
      solidarityOther: num(solidarityOther),
      churchTaxOther: num(churchTaxOther),
      total: num(taxTotal),
      papName: papResult?.papName ?? null,
      papVersion: papResult?.papVersion ?? null,
      jre4,
    },
    sv: {
      contributionGroupKey: contributionGroupKey(sv),
      personGroup: sv.personGroup,
      kv,
      rv,
      av,
      pv,
      employeeTotal: num(svEmployee),
      employerTotal: num(svEmployer),
      pvChildless: pvChildlessApplies,
      pvReductionChildren,
      midijob: midijobInfo,
      oneTimePayment: oneTime,
      privateInsurance,
    },
    employer: {
      svEmployer: num(svEmployer),
      u1: num(u1),
      u2: num(u2),
      insolvency: num(insolvency),
      flatTaxMinijob: num(flatTaxMinijob),
      flatTaxShortTerm: num(flatTaxShortTerm),
      flatTaxOther: num(flatTaxOther),
      flatSoli: num(flatSoli),
      flatChurchTax: num(flatChurch),
      additionalCosts: num(additional),
      totalCost: num(totalCost),
    },
    net: { netEarnings: num(netEarnings), payout: num(payout) },
    ytdAfter,
    issues,
    explanation: explain,
  };
}

/** Darf eine Abrechnung mit diesem Ergebnis geprüft/abgeschlossen werden? */
export function hasBlockingIssues(result: Pick<PayrollResult, "issues">): boolean {
  return result.issues.some((i) => i.level === "BLOCKING");
}
