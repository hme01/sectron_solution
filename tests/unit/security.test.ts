import { describe, expect, it } from "vitest";
import { decryptBuffer, decryptString, encryptBuffer, encryptString, maskValue, sha256Hex } from "@/lib/crypto";
import { __test as loggerTest } from "@/lib/logger";
import { maskDetails } from "@/server/audit";
import { validatePasswordPolicy } from "@/lib/auth/password";
import { effectivePermissions, DEFAULT_ROLES } from "@/lib/auth/permissions";

describe("Verschlüsselung", () => {
  it("AES-256-GCM: Roundtrip, zufälliger IV, Manipulationserkennung", () => {
    const a = encryptString("DE89370400440532013000")!;
    const b = encryptString("DE89370400440532013000")!;
    expect(a).not.toBe(b);
    expect(a).not.toContain("DE89");
    expect(decryptString(a)).toBe("DE89370400440532013000");
    const parts = a.split(".");
    parts[3] = Buffer.from("manipuliert").toString("base64url");
    expect(() => decryptString(parts.join("."))).toThrow();
    expect(encryptString("")).toBeNull();
    expect(decryptString(null)).toBeNull();
  });
  it("Binärdaten (Dokumente)", () => {
    const data = Buffer.from("%PDF-1.7 test");
    const enc = encryptBuffer(data);
    expect(enc.includes(data)).toBe(false);
    expect(decryptBuffer(enc).equals(data)).toBe(true);
  });
  it("Maskierung und Hash", () => {
    expect(maskValue("DE89370400440532013000")).toMatch(/•+3000$/);
    expect(sha256Hex("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  });
});

describe("Keine sensiblen Daten in Logs / Audit", () => {
  it("Logger schwärzt sensible Schlüssel", () => {
    const out = loggerTest.redact({ user: "x", password: "geheim", nested: { iban: "DE89", taxId: "123", ok: 1 }, sessionToken: "t" }) as Record<string, unknown>;
    expect(JSON.stringify(out)).not.toContain("geheim");
    expect(JSON.stringify(out)).not.toContain("DE89");
    expect((out.nested as Record<string, unknown>).ok).toBe(1);
  });
  it("Audit maskiert IBAN, Steuer-ID, SV-Nummer", () => {
    const m = JSON.stringify(maskDetails({ iban: "DE89", taxId: "860", svNumber: "123", city: "Mainz" }));
    expect(m).not.toContain("DE89");
    expect(m).not.toContain("860");
    expect(m).toContain("Mainz");
  });
});

describe("Passwortrichtlinie und Rechte", () => {
  it("Passwortrichtlinie", () => {
    expect(validatePasswordPolicy("kurz")).toMatch(/mindestens/);
    expect(validatePasswordPolicy("nurkleinbuchstaben12")).toMatch(/Groß/);
    expect(validatePasswordPolicy("Max.Mueller2026!", { username: "max.mueller" })).toMatch(/Benutzernamen/);
    expect(validatePasswordPolicy("SicheresPasswort2026")).toBeNull();
  });
  it("Standardrollen: Personalverwaltung ohne Gehalts-/Bankrechte", () => {
    const hr = effectivePermissions(DEFAULT_ROLES.HR.permissions, []);
    expect(hr.has("employees.salary.view")).toBe(false);
    expect(hr.has("employees.bank.view")).toBe(false);
    expect(hr.has("payroll.view")).toBe(false);
    expect(hr.has("employees.create")).toBe(true);
    const ro = effectivePermissions(DEFAULT_ROLES.READONLY.permissions, []);
    expect([...ro].some((p) => p.endsWith(".edit") || p.endsWith(".create"))).toBe(false);
    const payroll = effectivePermissions(DEFAULT_ROLES.PAYROLL.permissions, [{ permission: "payroll.finalize", granted: false }]);
    expect(payroll.has("payroll.finalize")).toBe(false);
    expect(payroll.has("payroll.create")).toBe(true);
  });
});
