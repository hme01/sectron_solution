import Decimal from "decimal.js";

/**
 * Minimale Nachbildung von java.math.BigDecimal auf Basis von decimal.js.
 *
 * Der amtliche Programmablaufplan (PAP) des BMF für die maschinelle
 * Lohnsteuerberechnung wird als Java-Pseudocode (XML) veröffentlicht. Damit der
 * daraus generierte TypeScript-Code exakt dieselbe Arithmetik verwendet, bildet
 * diese Klasse die im PAP verwendeten BigDecimal-Methoden nach.
 *
 * Rundungsmodi entsprechen den Java-Konstanten (identische Zahlenwerte wie decimal.js).
 */
const Exact = Decimal.clone({ precision: 60, rounding: Decimal.ROUND_DOWN, toExpNeg: -40, toExpPos: 60 });

export class BigDecimal {
  static readonly ROUND_UP = 0;
  static readonly ROUND_DOWN = 1;
  static readonly ROUND_CEILING = 2;
  static readonly ROUND_FLOOR = 3;
  static readonly ROUND_HALF_UP = 4;
  static readonly ROUND_HALF_DOWN = 5;
  static readonly ROUND_HALF_EVEN = 6;

  static readonly ZERO = new BigDecimal(new Exact(0));
  static readonly ONE = new BigDecimal(new Exact(1));
  static readonly TEN = new BigDecimal(new Exact(10));

  private constructor(private readonly d: Decimal) {}

  /** Entspricht BigDecimal.valueOf(long|double) bzw. new BigDecimal(String). */
  static valueOf(v: number | string | bigint | BigDecimal): BigDecimal {
    if (v instanceof BigDecimal) return v;
    if (typeof v === "number" && !Number.isFinite(v)) throw new Error("Ungültige Zahl");
    return new BigDecimal(new Exact(typeof v === "bigint" ? v.toString() : v));
  }

  static of(v: number | string | BigDecimal): BigDecimal {
    return BigDecimal.valueOf(v);
  }

  add(o: BigDecimal): BigDecimal {
    return new BigDecimal(this.d.plus(o.d));
  }

  subtract(o: BigDecimal): BigDecimal {
    return new BigDecimal(this.d.minus(o.d));
  }

  multiply(o: BigDecimal): BigDecimal {
    return new BigDecimal(this.d.times(o.d));
  }

  /**
   * divide(divisor) – exakte Division (Java wirft bei nicht abbrechenden Ergebnissen;
   * im PAP kommen nur abbrechende Divisionen ohne Skala vor).
   * divide(divisor, scale, roundingMode) – Division mit Rundung auf `scale` Nachkommastellen.
   */
  divide(o: BigDecimal, scale?: number, roundingMode?: number): BigDecimal {
    if (o.d.isZero()) throw new Error("Division durch Null");
    const q = this.d.div(o.d);
    if (scale === undefined) return new BigDecimal(q);
    return new BigDecimal(q.toDecimalPlaces(scale, (roundingMode ?? BigDecimal.ROUND_HALF_UP) as Decimal.Rounding));
  }

  setScale(scale: number, roundingMode: number = BigDecimal.ROUND_HALF_UP): BigDecimal {
    return new BigDecimal(this.d.toDecimalPlaces(scale, roundingMode as Decimal.Rounding));
  }

  compareTo(o: BigDecimal): number {
    return this.d.comparedTo(o.d);
  }

  negate(): BigDecimal {
    return new BigDecimal(this.d.negated());
  }

  abs(): BigDecimal {
    return new BigDecimal(this.d.abs());
  }

  max(o: BigDecimal): BigDecimal {
    return this.compareTo(o) >= 0 ? this : o;
  }

  min(o: BigDecimal): BigDecimal {
    return this.compareTo(o) <= 0 ? this : o;
  }

  signum(): number {
    return this.d.isZero() ? 0 : this.d.isNegative() ? -1 : 1;
  }

  /** Abschneiden der Nachkommastellen (wie Java longValue()). */
  longValue(): number {
    return this.d.trunc().toNumber();
  }

  intValue(): number {
    return this.longValue();
  }

  toNumber(): number {
    return this.d.toNumber();
  }

  toString(): string {
    return this.d.toString();
  }

  toFixed(dp: number): string {
    return this.d.toFixed(dp);
  }
}
