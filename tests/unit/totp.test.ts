import { describe, expect, it } from "vitest";
import { base32Decode, base32Encode, generateRecoveryCodes, hashRecoveryCode, hotp, otpauthUri, totpAt, totpStep, verifyTotp } from "@/lib/auth/totp";

// RFC 6238, Anhang B (SHA-1, Schlüssel "12345678901234567890")
const RFC_SECRET = base32Encode(Buffer.from("12345678901234567890"));

describe("TOTP (RFC 6238)", () => {
  it("Testvektoren mit 8 Ziffern", () => {
    expect(totpAt(RFC_SECRET, 59_000, 8)).toBe("94287082");
    expect(totpAt(RFC_SECRET, 1_111_111_109_000, 8)).toBe("07081804");
    expect(totpAt(RFC_SECRET, 1_234_567_890_000, 8)).toBe("89005924");
    expect(totpAt(RFC_SECRET, 2_000_000_000_000, 8)).toBe("69279037");
  });
  it("HOTP-Testvektoren (RFC 4226)", () => {
    const key = Buffer.from("12345678901234567890");
    expect(hotp(key, 0)).toBe("755224");
    expect(hotp(key, 9)).toBe("520489");
  });
  it("Base32 Hin- und Rückweg", () => {
    const b = Buffer.from([0, 1, 2, 250, 251, 255, 17]);
    expect(base32Decode(base32Encode(b)).equals(b)).toBe(true);
  });
  it("Prüfung mit Zeitfenster und Schutz vor Wiederverwendung", () => {
    const now = 1_800_000_000_000;
    const code = totpAt(RFC_SECRET, now);
    const res = verifyTotp(RFC_SECRET, code, null, now);
    expect(res.ok).toBe(true);
    expect(verifyTotp(RFC_SECRET, code, res.step, now).ok).toBe(false);
    expect(verifyTotp(RFC_SECRET, totpAt(RFC_SECRET, now - 30_000), null, now).ok).toBe(true);
    expect(verifyTotp(RFC_SECRET, totpAt(RFC_SECRET, now - 90_000), null, now).ok).toBe(false);
    expect(verifyTotp(RFC_SECRET, "12345", null, now).ok).toBe(false);
    expect(totpStep(now)).toBe(60_000_000);
  });
  it("Wiederherstellungscodes und otpauth-URI", () => {
    const codes = generateRecoveryCodes();
    expect(codes).toHaveLength(10);
    expect(new Set(codes).size).toBe(10);
    expect(codes[0]).toMatch(/^[A-Z2-7]{5}-[A-Z2-7]{5}$/);
    expect(hashRecoveryCode(codes[0]!.toLowerCase())).toBe(hashRecoveryCode(codes[0]!));
    expect(otpauthUri("ABC", "max", "Lohnabrechnung")).toBe("otpauth://totp/Lohnabrechnung%3Amax?secret=ABC&issuer=Lohnabrechnung&algorithm=SHA1&digits=6&period=30");
  });
});
