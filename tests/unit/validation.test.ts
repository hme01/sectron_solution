import { describe, expect, it } from "vitest";
import { isValidBic, isValidIban, isValidSvNumber, isValidTaxId, formatIban } from "@/lib/validation/identifiers";
import { parseDecimal } from "@/lib/validation/schemas";

describe("Kennzeichen-Prüfungen", () => {
  it("IBAN (Modulo 97)", () => {
    expect(isValidIban("DE89 3704 0044 0532 0130 00")).toBe(true);
    expect(isValidIban("DE89370400440532013001")).toBe(false);
    expect(isValidIban("DE8937040044053201300")).toBe(false);
    expect(formatIban("de89370400440532013000")).toBe("DE89 3704 0044 0532 0130 00");
  });
  it("BIC", () => {
    expect(isValidBic("COBADEFFXXX")).toBe(true);
    expect(isValidBic("BYLADEM1001")).toBe(true);
    expect(isValidBic("COBA")).toBe(false);
  });
  it("Steuer-ID (ISO 7064 MOD 11,10)", () => {
    expect(isValidTaxId("86095742719")).toBe(true);
    expect(isValidTaxId("65929970489")).toBe(true);
    expect(isValidTaxId("86095742718")).toBe(false);
    expect(isValidTaxId("12345678901")).toBe(false);
    expect(isValidTaxId("06095742719")).toBe(false);
  });
  it("Sozialversicherungsnummer (Prüfziffer)", () => {
    expect(isValidSvNumber("65170839J003")).toBe(true);
    expect(isValidSvNumber("12311295M014")).toBe(true);
    expect(isValidSvNumber("12311295M015")).toBe(false);
    expect(isValidSvNumber("1231129M014")).toBe(false);
  });
  it("Dezimalzahlen im deutschen Format", () => {
    expect(parseDecimal("1.234,56")).toBe(1234.56);
    expect(parseDecimal("15,04")).toBe(15.04);
    expect(parseDecimal("15.04")).toBe(15.04);
    expect(parseDecimal("")).toBeUndefined();
    expect(Number.isNaN(parseDecimal("abc"))).toBe(true);
  });
});
