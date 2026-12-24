import "server-only";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { assertCan, can, type CurrentUser } from "@/lib/auth/guard";
import { MONTH_NAMES } from "@/lib/utils";
import { payslipCumulative } from "@/lib/payroll/cumulative";
import { PdfError, renderPdfImage } from "@/lib/pdf/extract";
import { renderPayslipPdf } from "@/lib/pdf/payslip";
import { validatePayslipTemplate, type PayslipTemplateInput } from "@/lib/pdf/payslip-template";
import { samplePayslip } from "@/lib/records/calculate";
import { emptyStore } from "@/lib/records/model";
import { vacationSummary } from "@/lib/records/snapshot";
import { ConflictError, UserError } from "@/server/action";
import { audit } from "@/server/audit";
import { companyFromRow, sealCompany, sealMaster } from "@/server/records/mapping";
import { getPayslipTemplate, writePayslipTemplate } from "@/server/settings";
import { todayIso } from "./periods";
import { renderPayslipFromSnapshots } from "./payroll";

/** Vorlage der PDF-Abrechnung: Texte und Gestaltung lesen, prüfen, speichern und als Vorschau zeigen. */

const templateSchema = z.object({
  texts: z.record(z.string().max(40), z.string().max(1000)).default({}),
  message: z.string().max(2000).default(""),
  design: z.record(z.string().max(40), z.union([z.string().max(40), z.number(), z.boolean()])).default({}),
});

export async function templateEditorData(actor: CurrentUser) {
  assertCan(actor, "settings.manage");
  const [template, company, slips] = await Promise.all([
    getPayslipTemplate(),
    prisma.company.findFirst({ orderBy: { createdAt: "asc" }, select: { logoDocumentId: true } }),
    can(actor, "payroll.view", "payroll.pdf") ? prisma.payslip.findMany({
      where: { calculatedAt: { not: null }, employee: { erasedAt: null } }, orderBy: [{ year: "desc" }, { month: "desc" }, { version: "desc" }], take: 30,
      select: { id: true, year: true, month: true, version: true, status: true, employee: { select: { firstName: true, lastName: true } } },
    }) : [],
  ]);
  return {
    template, hasLogo: !!company?.logoDocumentId,
    slips: slips.map((p) => ({ id: p.id, label: `${MONTH_NAMES[p.month - 1]} ${p.year} · ${p.employee.lastName}, ${p.employee.firstName}${p.version > 1 ? ` · V${p.version}` : ""}${p.status === "FINALIZED" || p.status === "CORRECTED" ? "" : " (Entwurf)"}` })),
  };
}

/** Speichert die Vorlage; `null` stellt den Standard wieder her. Abgeschlossene Abrechnungen behalten ihre PDF. */
export async function savePayslipTemplate(actor: CurrentUser, input: unknown, expected: string | null, ip: string | null): Promise<{ standard: boolean }> {
  assertCan(actor, "settings.manage");
  const { template, errors } = validatePayslipTemplate(templateSchema.parse(input) as PayslipTemplateInput);
  if (errors.length) throw new UserError(errors.join(" "));
  const standard = !Object.keys(template.texts ?? {}).length && !template.message && !Object.keys(template.design ?? {}).length;
  await prisma.$transaction(async (tx) => {
    if (((await getPayslipTemplate(tx))?.updatedAt ?? null) !== expected) throw new ConflictError();
    await writePayslipTemplate(tx, standard ? null : template, actor.id);
    await audit({ userId: actor.id, username: actor.username, action: "PAYSLIP_TEMPLATE_SAVED", entityType: "AppSetting", entityId: "payslipTemplate", summary: standard ? "PDF-Vorlage auf Standard zurückgesetzt" : "PDF-Vorlage geändert", details: { texte: Object.keys(template.texts ?? {}), gestaltung: Object.keys(template.design ?? {}) }, ipAddress: ip }, tx);
  });
  return { standard };
}

const previewSchema = z.object({ template: templateSchema, payslipId: z.string().max(100).nullable().default(null), draft: z.boolean().default(false), format: z.enum(["PNG", "PDF"]).default("PNG") });

/** Vorschau mit der noch nicht gespeicherten Vorlage – nichts wird abgelegt. */
export async function previewPayslipTemplate(actor: CurrentUser, body: unknown): Promise<{ data: Buffer; filename: string; mime: string }> {
  assertCan(actor, "settings.manage");
  const input = previewSchema.parse(body), { template } = validatePayslipTemplate(input.template as PayslipTemplateInput);
  const pdf = input.payslipId ? await existingPreview(actor, input.payslipId, template, input.draft) : await samplePreview(template, input.draft);
  if (input.format === "PDF") return { data: pdf, filename: "Vorschau Lohnabrechnung.pdf", mime: "application/pdf" };
  try {
    return { data: await renderPdfImage(pdf, 130), filename: "Vorschau.png", mime: "image/png" };
  } catch (e) {
    if (e instanceof PdfError) throw new UserError("Die Bildvorschau ist hier nicht verfügbar. Bitte „Als PDF ansehen“ verwenden.");
    throw e;
  }
}

async function existingPreview(actor: CurrentUser, id: string, template: PayslipTemplateInput, draft: boolean): Promise<Buffer> {
  assertCan(actor, "payroll.view");
  assertCan(actor, "payroll.pdf");
  const p = await prisma.payslip.findUnique({ where: { id } });
  if (!p?.result || !p.masterDataSnapshot || !p.companySnapshot) throw new UserError("Diese Abrechnung ist noch nicht berechnet.");
  return renderPayslipFromSnapshots(p, { finalizedAt: draft ? null : p.finalizedAt, draft: draft || !p.finalizedAt, template });
}

/** Erfundene Beispielperson, echte Berechnung, eigene Firmendaten */
async function samplePreview(template: PayslipTemplateInput, draft: boolean): Promise<Buffer> {
  const today = todayIso(), company = companyFromRow(await prisma.company.findFirst({ orderBy: { createdAt: "asc" } }));
  const { store, payslip } = samplePayslip({ ...emptyStore(), company }, Number(today.slice(0, 4)), Number(today.slice(5, 7)));
  return renderPayslipPdf({
    payslip: { id: payslip.id, year: payslip.year, month: payslip.month, version: 1, correctionReason: null, finalizedAt: draft ? null : new Date() },
    result: payslip.result!, master: sealMaster(payslip.master!), company: sealCompany(payslip.company!),
    vacation: vacationSummary(store, payslip), cumulative: payslipCumulative([], payslip.result!), draft, template,
  });
}
