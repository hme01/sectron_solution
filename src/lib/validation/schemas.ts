import { z } from "zod";
import { isValidBic, isValidGermanZip, isValidIban, isValidSvNumber, isValidTaxId, normalizeIban, normalizeSvNumber } from "./identifiers";
import { FEDERAL_STATE_KEYS } from "@/lib/payroll/params/types";

/** Zentrale Validierungsbausteine für Formulare (FormData → typisierte Daten). */

const emptyToUndefined = (v: unknown) => (typeof v === "string" && v.trim() === "" ? undefined : v);

export const optionalText = (max = 200) => z.preprocess(emptyToUndefined, z.string().trim().max(max).optional());
export const requiredText = (label: string, max = 200) => z.string({ error: `${label} fehlt.` }).trim().min(1, `${label} fehlt.`).max(max);

export const dateString = (label: string) =>
  z.string({ error: `${label} fehlt.` }).regex(/^\d{4}-\d{2}-\d{2}$/, `${label}: ungültiges Datum.`);
export const optionalDateString = z.preprocess(emptyToUndefined, z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Ungültiges Datum.").optional());

/** Dezimalzahl aus deutschem oder englischem Format ("1.234,56" / "1234.56"). */
export function parseDecimal(v: unknown): number | undefined {
  if (v === null || v === undefined) return undefined;
  if (typeof v === "number") return v;
  const s = String(v).trim();
  if (s === "") return undefined;
  const normalized = s.includes(",") ? s.replace(/\./g, "").replace(",", ".") : s;
  const n = Number(normalized);
  return Number.isFinite(n) ? n : NaN;
}

export const decimal = (label: string, opts: { min?: number; max?: number } = {}) =>
  z.preprocess(
    parseDecimal,
    z
      .number({ error: `${label}: bitte eine Zahl eingeben.` })
      .min(opts.min ?? -1e9, `${label}: zu klein.`)
      .max(opts.max ?? 1e9, `${label}: zu groß.`),
  );
export const optionalDecimal = (label: string, opts: { min?: number; max?: number } = {}) =>
  z.preprocess(
    parseDecimal,
    z
      .number({ error: `${label}: bitte eine Zahl eingeben.` })
      .min(opts.min ?? -1e9, `${label}: zu klein.`)
      .max(opts.max ?? 1e9, `${label}: zu groß.`)
      .optional(),
  );

export const checkbox = z.preprocess((v) => v === "on" || v === "true" || v === true, z.boolean());

export const ibanSchema = z.preprocess(
  emptyToUndefined,
  z.string().transform(normalizeIban).refine(isValidIban, "Ungültige IBAN (Prüfsumme).").optional(),
);
export const bicSchema = z.preprocess(
  emptyToUndefined,
  z.string().transform((s) => s.replace(/\s+/g, "").toUpperCase()).refine(isValidBic, "Ungültige BIC.").optional(),
);
export const taxIdSchema = z.preprocess(
  emptyToUndefined,
  z.string().transform((s) => s.replace(/\s+/g, "")).refine(isValidTaxId, "Ungültige Steuer-ID (11 Ziffern mit Prüfziffer).").optional(),
);
export const svNumberSchema = z.preprocess(
  emptyToUndefined,
  z.string().transform(normalizeSvNumber).refine(isValidSvNumber, "Ungültige Sozialversicherungsnummer (Format/Prüfziffer).").optional(),
);
export const zipSchema = z.preprocess(emptyToUndefined, z.string().trim().refine(isValidGermanZip, "PLZ: 5 Ziffern.").optional());
export const federalStateSchema = z.enum(FEDERAL_STATE_KEYS as [string, ...string[]], { error: "Bitte ein Bundesland wählen." });
