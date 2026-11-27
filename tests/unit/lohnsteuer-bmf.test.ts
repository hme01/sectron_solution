/**
 * Validierung der Lohnsteuer-Engine gegen amtliche Ergebnisse der externen
 * Prüfschnittstelle des BMF-Lohnsteuerrechners (Fixtures in tests/fixtures,
 * erzeugt mit `npm run pap:fetch-testcases`).
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { BigDecimal } from "@/lib/payroll/pap/bigdecimal";
import { lohnsteuer2026 } from "@/lib/payroll/pap/generated/Lohnsteuer2026";

interface Fixture {
  cases: Array<{ year: number; label: string; params: Record<string, string | number>; expected: Record<string, number> }>;
}

const fixture: Fixture = JSON.parse(readFileSync("tests/fixtures/bmf-lohnsteuer-2026.json", "utf8"));

const INT_PARAMS = new Set(["LZZ", "STKL", "R", "PVS", "PVZ", "PKV", "KRV", "ALV", "af", "ALTER1", "AJAHR", "VJAHR", "ZMVB"]);

function toInput(params: Record<string, string | number>) {
  const input: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(params)) {
    if (k === "f") input.f = Number(v);
    else if (INT_PARAMS.has(k)) input[k] = Number(v);
    else input[k] = BigDecimal.valueOf(String(v));
  }
  return input;
}

describe("Lohnsteuer 2026 – Abgleich mit BMF-Prüfschnittstelle", () => {
  it("enthält ausreichend Testfälle", () => {
    expect(fixture.cases.length).toBeGreaterThan(90);
  });

  for (const c of fixture.cases) {
    it(c.label, () => {
      const out = lohnsteuer2026(toInput(c.params));
      for (const key of ["LSTLZZ", "SOLZLZZ", "BK", "STS", "SOLZS", "BKS"] as const) {
        expect(Number(out[key].toString()), `${key}`).toBe(c.expected[key]);
      }
    });
  }
});
