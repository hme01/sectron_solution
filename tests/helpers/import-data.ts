import { spawnSync } from "node:child_process";

/** Gültige (erfundene) Steuer-ID aus 10 Ziffern: Prüfziffer nach ISO 7064 ergänzt. */
export function taxId(ten: string): string {
  // Genau eine Ziffer muss doppelt vorkommen: die letzte durch die erste ersetzen
  const digits = ten.slice(0, 9) + ten[0];
  let product = 10;
  for (const c of digits) {
    let sum = (Number(c) + product) % 10;
    if (sum === 0) sum = 10;
    product = (sum * 2) % 11;
  }
  const check = 11 - product;
  return digits + String(check === 10 ? 0 : check);
}

/** Texterkennung verfügbar? (Im Docker-Image enthalten.) */
export const hasOcr = () => spawnSync("tesseract", ["--version"]).status === 0 && spawnSync("pdftoppm", ["-v"]).status === 0;

/** Gültige (erfundene) Versicherungsnummer: Bereich 12, Geburtsdatum (TT.MM.JJJJ), Buchstabe, Serie. */
export function svNumber(birthDate: string, letter: string, area = 12, serial = "00"): string {
  const [d, m, y] = birthDate.split(".") as [string, string, string];
  const head = `${area}${d}${m}${y.slice(2)}`;
  const digits = (head + String(letter.charCodeAt(0) - 64).padStart(2, "0") + serial).split("").map(Number);
  const weights = [2, 1, 2, 5, 7, 1, 2, 1, 2, 1, 2, 1];
  const sum = digits.reduce((s, x, i) => s + Math.floor((x * weights[i]!) / 10) + ((x * weights[i]!) % 10), 0);
  return `${head}${letter}${serial}${sum % 10}`;
}
