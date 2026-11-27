import "server-only";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { assertCan, type CurrentUser } from "@/lib/auth/guard";
import { audit } from "@/server/audit";
import { UserError } from "@/server/action";
import { SFN_KINDS, SV_TREATMENTS, TAX_TREATMENTS, UNITS, WAGE_CATEGORIES } from "@/lib/payroll/wage-types";
import { checkbox, optionalDecimal, optionalText, requiredText } from "@/lib/validation/schemas";

const keys = <T extends Record<string, string>>(o: T) => Object.keys(o) as [keyof T & string, ...(keyof T & string)[]];

export const wageTypeSchema = z
  .object({
    code: requiredText("Nummer", 6).regex(/^\d{3,6}$/, "3–6 Ziffern."),
    name: requiredText("Bezeichnung", 120),
    category: z.enum(keys(WAGE_CATEGORIES)),
    unit: z.enum(keys(UNITS)),
    taxTreatment: z.enum(keys(TAX_TREATMENTS)),
    svTreatment: z.enum(keys(SV_TREATMENTS)),
    flatTaxRate: optionalDecimal("Pauschsteuersatz", { min: 0, max: 50 }),
    sfnKind: z.preprocess((v) => (v === "" ? undefined : v), z.enum(keys(SFN_KINDS)).optional()),
    defaultPercent: optionalDecimal("Prozentsatz", { min: 0, max: 500 }),
    description: optionalText(300),
    active: checkbox,
    sortOrder: z.coerce.number().int().min(0).max(9999).default(100),
  })
  .superRefine((d, ctx) => {
    const add = (path: string, message: string) => ctx.addIssue({ code: "custom", path: [path], message });
    if ((d.taxTreatment === "SFN") !== (d.svTreatment === "SFN")) add("svTreatment", "SFN-Zuschläge: Steuer und SV jeweils „SFN“.");
    if (d.taxTreatment === "SFN" && !d.sfnKind) add("sfnKind", "Art des SFN-Zuschlags wählen.");
    if (d.taxTreatment === "SFN" && (d.unit !== "STD" || d.category !== "ZUSCHLAG")) add("unit", "SFN-Zuschläge: Kategorie Zuschlag, Einheit Stunden.");
    if (d.taxTreatment === "PAUSCHAL" && !d.flatTaxRate) add("flatTaxRate", "Pauschsteuersatz angeben.");
    if ((d.taxTreatment === "FREIGRENZE_50") !== (d.svTreatment === "FREIGRENZE_50")) add("svTreatment", "Freigrenze: Steuer und SV jeweils „Freigrenze“.");
    if (d.taxTreatment === "FREIGRENZE_50" && d.category !== "SACHBEZUG") add("category", "Freigrenze nur für Sachbezüge.");
    const netCat = d.category === "NETTOBEZUG" || d.category === "NETTOABZUG";
    if (netCat !== (d.taxTreatment === "NETTO") || netCat !== (d.svTreatment === "NETTO")) add("taxTreatment", "Netto-Kategorien erfordern Steuer/SV „Netto“ (und umgekehrt).");
    if (d.taxTreatment === "SONSTIGER_BEZUG" && d.svTreatment === "LAUFEND") add("svTreatment", "Sonstige Bezüge sind SV-rechtlich in der Regel Einmalzahlungen.");
  });

export async function saveWageType(actor: CurrentUser, id: string | null, raw: unknown, ip: string | null) {
  assertCan(actor, "wagetypes.manage");
  const d = wageTypeSchema.parse(raw);
  const existing = id ? await prisma.wageType.findUniqueOrThrow({ where: { id } }) : null;
  const clash = await prisma.wageType.findFirst({ where: { code: d.code, ...(id ? { NOT: { id } } : {}) } });
  if (clash) throw new UserError("Lohnartnummer bereits vergeben.", { code: "Bereits vergeben." });
  const data = { ...d, flatTaxRate: d.flatTaxRate ?? null, sfnKind: d.sfnKind ?? null, defaultPercent: d.defaultPercent ?? null, description: d.description ?? null };
  if (existing?.isSystem) {
    // Systemlohnarten: nur Bezeichnung, Prozentsatz, Beschreibung, Reihenfolge änderbar
    await prisma.wageType.update({ where: { id: existing.id }, data: { name: d.name, defaultPercent: data.defaultPercent, description: data.description, sortOrder: d.sortOrder, active: true } });
  } else if (existing) {
    await prisma.wageType.update({ where: { id: existing.id }, data });
  } else {
    await prisma.wageType.create({ data: { ...data, isSystem: false } });
  }
  await audit({ userId: actor.id, username: actor.username, action: existing ? "WAGETYPE_UPDATED" : "WAGETYPE_CREATED", entityType: "WageType", entityId: id ?? d.code, summary: `Lohnart ${d.code} ${d.name} gespeichert`, details: data, ipAddress: ip });
}
