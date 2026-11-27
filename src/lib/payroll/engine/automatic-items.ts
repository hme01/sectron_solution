import { d, round2 } from "../money";
import { SYSTEM_WAGE_CODES, type WageTypeDef } from "../wage-types";
import type { EmploymentData, PayItem, TimeInput } from "./types";

export interface CatalogEntry extends Pick<WageTypeDef, "code" | "name" | "category" | "unit" | "taxTreatment" | "svTreatment" | "sfnKind"> {
  id?: string;
  flatTaxRate?: number | null;
  defaultPercent?: number | null;
}

export interface AutomaticItemsResult {
  items: PayItem[];
  notes: string[];
}

/**
 * Stundenlohn, der für Überstunden und SFN-Zuschläge als Grundlohn dient.
 * Bei Gehaltsempfängern: Monatsgehalt / (Wochenstunden × 13 / 3).
 */
export function baseHourlyRate(employment: EmploymentData): number | null {
  if (employment.payType === "HOURLY") return employment.hourlyWage ?? null;
  if (employment.monthlySalary && employment.weeklyHours && employment.weeklyHours > 0) {
    return round2(d(employment.monthlySalary).times(3).div(d(employment.weeklyHours).times(13))).toNumber();
  }
  return null;
}

/**
 * Erzeugt aus Stammdaten und Zeiterfassung die automatischen Abrechnungspositionen
 * (Grundlohn/Gehalt, Mehrarbeit, Urlaubs-/Krankheitsentgelt, SFN-Zuschläge).
 */
export function buildAutomaticItems(args: {
  employment: EmploymentData;
  time: TimeInput;
  isMinijob: boolean;
  employedDays: number;
  calendarDays: number;
  catalog: Map<string, CatalogEntry>;
}): AutomaticItemsResult {
  const { employment, time, isMinijob, employedDays, calendarDays, catalog } = args;
  const items: PayItem[] = [];
  const notes: string[] = [];

  const make = (code: string, fields: Partial<PayItem>): PayItem => {
    const wt = catalog.get(code);
    if (!wt) throw new Error(`Systemlohnart ${code} fehlt im Lohnartenkatalog`);
    return {
      wageTypeId: wt.id ?? null,
      code: wt.code,
      name: wt.name,
      category: wt.category,
      unit: wt.unit,
      taxTreatment: wt.taxTreatment,
      svTreatment: wt.svTreatment,
      flatTaxRate: wt.flatTaxRate ?? null,
      sfnKind: wt.sfnKind ?? null,
      quantity: null,
      rate: null,
      percent: null,
      amount: null,
      isAutomatic: true,
      ...fields,
    };
  };

  const hourly = baseHourlyRate(employment);
  const dailyHours = employment.weeklyHours && employment.weeklyHours > 0 ? employment.weeklyHours / 5 : null;

  if (employment.payType === "HOURLY") {
    if (!employment.hourlyWage) notes.push("Kein Stundenlohn hinterlegt – Grundlohn kann nicht berechnet werden.");
    const rate = employment.hourlyWage ?? 0;
    if (time.regularHours > 0) {
      items.push(make(isMinijob ? SYSTEM_WAGE_CODES.HOURLY_MINIJOB : SYSTEM_WAGE_CODES.HOURLY, { quantity: time.regularHours, rate }));
    }
    if (time.vacationDays > 0) {
      if (dailyHours) {
        items.push(make(SYSTEM_WAGE_CODES.VACATION_PAY, { quantity: round2(time.vacationDays * dailyHours).toNumber(), rate }));
      } else {
        notes.push("Urlaubstage erfasst, aber keine Wochenstunden hinterlegt – Urlaubsentgelt bitte manuell erfassen.");
      }
    }
    if (time.sickDays > 0) {
      if (dailyHours) {
        items.push(make(SYSTEM_WAGE_CODES.SICK_PAY, { quantity: round2(time.sickDays * dailyHours).toNumber(), rate }));
      } else {
        notes.push("Krankheitstage erfasst, aber keine Wochenstunden hinterlegt – Entgeltfortzahlung bitte manuell erfassen.");
      }
    }
  } else {
    if (!employment.monthlySalary) notes.push("Kein Monatsgehalt hinterlegt.");
    const salary = d(employment.monthlySalary ?? 0);
    const partial = employedDays < calendarDays;
    const amount = partial ? round2(salary.times(employedDays).div(calendarDays)) : salary;
    if (salary.gt(0)) {
      items.push(
        make(SYSTEM_WAGE_CODES.SALARY, {
          amount: amount.toNumber(),
          quantity: partial ? employedDays : null,
          unit: partial ? "TAG" : "EUR",
        }),
      );
      if (partial) notes.push(`Teilmonat: Gehalt anteilig ${employedDays}/${calendarDays} Kalendertage.`);
    }
  }

  if (time.overtimeHours > 0) {
    if (hourly) {
      items.push(make(SYSTEM_WAGE_CODES.OVERTIME, { quantity: time.overtimeHours, rate: hourly }));
      if (time.overtimePercent > 0 && catalog.has("330")) {
        items.push(make("330", { quantity: time.overtimeHours, rate: hourly, percent: time.overtimePercent }));
      }
    } else {
      notes.push("Überstunden erfasst, aber kein Stundensatz ermittelbar (Wochenstunden fehlen).");
    }
  }

  const sfn: Array<[number, string, number]> = [
    [time.sundayHours, SYSTEM_WAGE_CODES.SUNDAY, time.sundayPercent],
    [time.holidayHours, SYSTEM_WAGE_CODES.HOLIDAY, time.holidayPercent],
    [time.nightHours, SYSTEM_WAGE_CODES.NIGHT, time.nightPercent],
  ];
  for (const [hours, code, percent] of sfn) {
    if (hours <= 0) continue;
    if (!hourly) {
      notes.push("SFN-Stunden erfasst, aber kein Grundlohn je Stunde ermittelbar.");
      continue;
    }
    items.push(make(code, { quantity: hours, rate: hourly, percent }));
  }

  return { items, notes };
}
