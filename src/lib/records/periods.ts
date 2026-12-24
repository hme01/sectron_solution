/**
 * Stände mit Gültigkeitsdatum (Vergütung, Steuer, Sozialversicherung).
 * Regel wie in der Server-Version: Für einen Abrechnungsmonat gilt der letzte Stand, der spätestens
 * am Monatsende beginnt.
 */
import type { StoredEmployee } from "@/lib/import/employee-master";
import { isoDate, type BlockName, type Employee, type Period, type Store } from "./model";

export const BLOCKS: BlockName[] = ["employment", "tax", "sv"];
type Block = Employee[BlockName];

const same = (a: unknown, b: unknown) => canonical(a) === canonical(b);
/** Vergleichbare Form: Reihenfolge egal, leer = nicht vorhanden */
export function canonical(v: unknown): string {
  if (v === null || v === undefined || v === "") return "";
  if (typeof v !== "object") return JSON.stringify(v);
  return JSON.stringify(Object.entries(v as Record<string, unknown>).map(([k, x]) => [k, canonical(x)]).filter(([, x]) => x !== "").sort((a, b) => a[0]!.localeCompare(b[0]!)));
}
export const sameValue = same;

/** Alle Stände eines Bereichs, ältester zuerst (mindestens einer). */
export function blockPeriods(e: Employee, block: BlockName): Period<Block>[] {
  const list = e.periods?.[block] as Period<Block>[] | undefined;
  return list?.length ? list : [{ validFrom: e.entryDate || "", value: e[block] }];
}

export function periodAt(e: Employee, block: BlockName, date: string): Period<Block> {
  const list = blockPeriods(e, block);
  return [...list].reverse().find((p) => p.validFrom <= date) ?? list[0]!;
}

/** Personalakte mit den am Stichtag gültigen Ständen. */
export function asOf(e: Employee, date: string): Employee {
  if (!e.periods) return e;
  const copy = { ...e } as Employee;
  for (const b of BLOCKS) (copy as unknown as Record<BlockName, Block>)[b] = periodAt(e, b, date).value;
  return copy;
}

/** Aktualisiert die heute gültigen Werte (nach dem Laden und nach jeder Änderung). */
export function refreshCurrent(e: Employee, today: string): void {
  if (!e.periods) return;
  for (const b of BLOCKS) {
    const list = e.periods[b];
    if (list && list.length > 1) (e as unknown as Record<BlockName, Block>)[b] = structuredClone(periodAt(e, b, today).value);
  }
}

/**
 * Setzt einen Stand. Ohne `validFrom` (oder vor dem ersten Stand) ist es eine Korrektur des ersten
 * bzw. einzigen Stands, sonst entsteht ein neuer Stand ab diesem Datum. Frühere Stände bleiben.
 */
export function setBlock(e: Employee, block: BlockName, value: Block, validFrom: string, today: string): void {
  let list = blockPeriods(e, block).map((p) => ({ validFrom: p.validFrom, value: structuredClone(p.value) }));
  const first = list[0]!;
  const next = structuredClone(value);
  if (!validFrom || validFrom <= first.validFrom) {
    if (validFrom && validFrom < first.validFrom) first.validFrom = validFrom;
    first.value = next;
  } else {
    const hit = list.find((p) => p.validFrom === validFrom);
    if (hit) hit.value = next;
    else list.push({ validFrom, value: next });
    list.sort((a, b) => a.validFrom.localeCompare(b.validFrom));
  }
  // aufeinanderfolgende gleiche Stände zusammenfassen
  list = list.filter((p, i) => i === 0 || !same(p.value, list[i - 1]!.value));
  writePeriods(e, block, list, today);
}

/** Entfernt einen späteren Stand (der erste bleibt immer). */
export function removePeriod(e: Employee, block: BlockName, validFrom: string, today: string): boolean {
  const list = blockPeriods(e, block);
  const k = list.findIndex((p) => p.validFrom === validFrom);
  if (k <= 0) return false;
  writePeriods(e, block, list.filter((_, i) => i !== k), today);
  return true;
}

function writePeriods(e: Employee, block: BlockName, list: Period<Block>[], today: string): void {
  const target = e as unknown as Record<BlockName, Block>;
  if (list.length === 1) {
    target[block] = structuredClone(list[0]!.value);
    if (e.periods) {
      delete e.periods[block];
      if (!BLOCKS.some((b) => e.periods![b])) delete e.periods;
    }
    return;
  }
  e.periods = { ...(e.periods ?? {}), [block]: list };
  target[block] = structuredClone(periodAt(e, block, today).value);
}

/**
 * Vorgabe für „Gültig ab“: der Monat nach der letzten abgeschlossenen Abrechnung. Ohne
 * Abrechnungen leer – dann gilt die Änderung von Beginn an.
 */
export function defaultValidFrom(store: Store, employeeId: string): string {
  const last = store.payslips
    .filter((p) => p.employeeId === employeeId && p.status === "ABGESCHLOSSEN")
    .sort((a, b) => b.year - a.year || b.month - a.month)[0];
  if (!last) return "";
  return last.month === 12 ? isoDate(last.year + 1, 1, 1) : isoDate(last.year, last.month + 1, 1);
}

/** Nur die Stammdaten (ohne Kennung, Archiv-Kennzeichen, Stände) – Grundlage für Vergleiche. */
export function masterOnly(e: Employee): StoredEmployee {
  const copy: Partial<Employee> = structuredClone(e);
  delete copy.periods;
  delete copy.createdAt;
  delete copy.note;
  delete copy.vacationEntitlement;
  return copy as StoredEmployee;
}
