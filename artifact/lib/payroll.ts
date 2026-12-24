/** PDF der Abrechnung in der Artefakt-Version; gerechnet wird in `src/lib/records/calculate.ts`. */
import { payslipCumulative } from "@/lib/payroll/cumulative";
import { renderPayslipPdf } from "@/lib/pdf/payslip";
import type { PayslipTemplateInput } from "@/lib/pdf/payslip-template";
import { UserError, type Payslip, type Store } from "@/lib/records/model";
import { finalizedPayslips as finalized, vacationSummary } from "@/lib/records/snapshot";
import { setLogos } from "../shims/logo";

export * from "@/lib/records/calculate";

/**
 * PDF einer Abrechnung. Vorlage: Entwürfe nutzen die aktuelle Vorlage der Firma, abgeschlossene
 * Abrechnungen ihre beim Abschließen eingefrorene (reproduzierbar). `opts.template` überschreibt
 * beides (Vorschau im Vorlagen-Editor).
 */
export async function renderPdf(store: Store, p: Payslip, opts: { draft: boolean; finalizedAt?: string | null; template?: PayslipTemplateInput | null }): Promise<Uint8Array> {
  if (!p.result || !p.master || !p.company) throw new UserError("Die Abrechnung wurde noch nicht berechnet.");
  setLogos(store.logos);
  const previous = finalized(store, p.employeeId, p.year, p.month).map((x) => x.result!);
  const out = await renderPayslipPdf({
    payslip: { id: p.id, year: p.year, month: p.month, version: p.version, correctionReason: p.correctionReason ?? null, finalizedAt: opts.finalizedAt ? new Date(opts.finalizedAt) : null },
    result: p.result,
    master: p.master,
    company: p.company,
    vacation: vacationSummary(store, p),
    cumulative: payslipCumulative(previous, p.result),
    draft: opts.draft,
    template: opts.template !== undefined ? opts.template : opts.draft ? store.template ?? null : p.template ?? null,
  });
  return out as unknown as Uint8Array;
}
