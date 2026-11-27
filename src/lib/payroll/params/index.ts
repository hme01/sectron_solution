import { legalParametersSchema, type LegalParameters } from "./types";
import { PARAMS_2025 } from "./y2025";
import { PARAMS_2026 } from "./y2026";

/** Im Code hinterlegte Ausgangswerte (werden beim Seed als Version 1 in die DB geschrieben). */
export const BUILTIN_PARAMETERS: Record<number, LegalParameters> = {
  2025: PARAMS_2025,
  2026: PARAMS_2026,
};

export function parseLegalParameters(data: unknown): LegalParameters {
  return legalParametersSchema.parse(data);
}

export * from "./types";
