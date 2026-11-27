/**
 * Prüfungen für deutsche Kennzeichen (zentral, für Formulare und Tests).
 */

/** IBAN-Prüfung nach ISO 13616 (Modulo 97). */
export function isValidIban(raw: string): boolean {
  const iban = raw.replace(/\s+/g, "").toUpperCase();
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(iban)) return false;
  if (iban.startsWith("DE") && iban.length !== 22) return false;
  const rearranged = iban.slice(4) + iban.slice(0, 4);
  let remainder = 0;
  for (const ch of rearranged) {
    const v = ch >= "A" && ch <= "Z" ? (ch.charCodeAt(0) - 55).toString() : ch;
    for (const digit of v) remainder = (remainder * 10 + Number(digit)) % 97;
  }
  return remainder === 1;
}

export function formatIban(raw: string): string {
  return raw.replace(/\s+/g, "").toUpperCase().replace(/(.{4})/g, "$1 ").trim();
}

export function normalizeIban(raw: string): string {
  return raw.replace(/\s+/g, "").toUpperCase();
}

export function isValidBic(raw: string): boolean {
  return /^[A-Z]{6}[A-Z0-9]{2}([A-Z0-9]{3})?$/.test(raw.replace(/\s+/g, "").toUpperCase());
}

/**
 * Steuerliche Identifikationsnummer (11 Ziffern, erste Ziffer ≠ 0,
 * Prüfziffer nach ISO/IEC 7064 MOD 11,10).
 */
export function isValidTaxId(raw: string): boolean {
  const id = raw.replace(/\s+/g, "");
  if (!/^[1-9]\d{10}$/.test(id)) return false;
  // In den ersten 10 Ziffern: genau eine Ziffer doppelt oder dreifach, mind. eine fehlt
  const counts = new Map<string, number>();
  for (const c of id.slice(0, 10)) counts.set(c, (counts.get(c) ?? 0) + 1);
  const multiples = [...counts.values()].filter((n) => n > 1);
  if (multiples.length !== 1 || multiples[0]! > 3) return false;
  let product = 10;
  for (let i = 0; i < 10; i++) {
    let sum = (Number(id[i]) + product) % 10;
    if (sum === 0) sum = 10;
    product = (sum * 2) % 11;
  }
  let check = 11 - product;
  if (check === 10) check = 0;
  return check === Number(id[10]);
}

/**
 * Versicherungsnummer der Rentenversicherung (12 Stellen):
 * 2 Ziffern Bereichsnummer, 6 Ziffern Geburtsdatum (TTMMJJ), 1 Buchstabe
 * (Geburtsname), 2 Ziffern Seriennummer, 1 Prüfziffer.
 */
export function isValidSvNumber(raw: string): boolean {
  const v = raw.replace(/\s+/g, "").toUpperCase();
  if (!/^\d{8}[A-Z]\d{3}$/.test(v)) return false;
  const letterValue = (v.charCodeAt(8) - 64).toString().padStart(2, "0");
  const digits = (v.slice(0, 8) + letterValue + v.slice(9, 11)).split("").map(Number);
  const weights = [2, 1, 2, 5, 7, 1, 2, 1, 2, 1, 2, 1];
  let sum = 0;
  digits.forEach((d, i) => {
    const p = d * weights[i]!;
    sum += Math.floor(p / 10) + (p % 10);
  });
  return sum % 10 === Number(v[11]);
}

export function normalizeSvNumber(raw: string): string {
  return raw.replace(/\s+/g, "").toUpperCase();
}

export function isValidGermanZip(raw: string): boolean {
  return /^\d{5}$/.test(raw.trim());
}

/** Betriebsnummer der Bundesagentur für Arbeit (8 Ziffern). */
export function isValidBetriebsnummer(raw: string): boolean {
  return /^\d{8}$/.test(raw.trim());
}
