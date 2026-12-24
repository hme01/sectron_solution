import "server-only";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { decryptString, encryptString } from "@/lib/crypto";
import { assertCan, type CurrentUser } from "@/lib/auth/guard";
import { saveCompany } from "@/lib/records/changes";
import { emptyStore } from "@/lib/records/model";
import { COMPANY_PLACEHOLDER, companyFromRow, historyRow } from "@/server/records/mapping";
import { addHistory } from "@/server/records/store";
import { audit, diff } from "@/server/audit";
import { ConflictError, UserError } from "@/server/action";
import { bicSchema, checkbox, federalStateSchema, ibanSchema, optionalText, requiredText, zipSchema } from "@/lib/validation/schemas";
import { isValidBetriebsnummer } from "@/lib/validation/identifiers";
import { readDocument, storeDocument } from "./documents";

export const companySchema = z.object({
  name: requiredText("Firmenname"),
  legalForm: optionalText(60),
  managingDirector: optionalText(200),
  street: optionalText(),
  zip: zipSchema,
  city: optionalText(),
  federalState: federalStateSchema,
  taxNumber: optionalText(40),
  betriebsnummer: z.preprocess((v) => (v === "" ? undefined : v), z.string().refine(isValidBetriebsnummer, "Betriebsnummer: 8 Ziffern.").optional()),
  taxOffice: optionalText(),
  phone: optionalText(40),
  email: z.preprocess((v) => (v === "" ? undefined : v), z.string().email("Ungültige E-Mail-Adresse.").optional()),
  iban: ibanSchema,
  bic: bicSchema,
  bankName: optionalText(),
  u1Participation: checkbox,
});

export async function getCompany() {
  const company = await prisma.company.findFirst({ orderBy: { createdAt: "asc" } });
  if (company) return company;
  return prisma.company.create({ data: { name: COMPANY_PLACEHOLDER } });
}

export async function getCompanyView() {
  const c = await getCompany();
  return { ...c, iban: decryptString(c.ibanEnc) };
}

export async function updateCompany(actor: CurrentUser, input: unknown, expectedVersion: number, ip: string | null) {
  assertCan(actor, "company.edit");
  const data = companySchema.parse(input);
  const before = await getCompanyView();
  const { iban, ...rest } = data;
  const nullify = Object.fromEntries(Object.entries(rest).map(([k, v]) => [k, v === undefined ? null : v]));
  await prisma.$transaction(async (tx) => {
    const res = await tx.company.updateMany({
      where: { id: before.id, version: expectedVersion },
      data: { ...nullify, ibanEnc: encryptString(iban ?? null), version: { increment: 1 } },
    });
    if (res.count !== 1) throw new ConflictError();
    // Verlauf: dieselbe Gegenüberstellung wie in der Fachlogik
    const store = emptyStore();
    store.company = companyFromRow(before);
    saveCompany(store, companyFromRow(await tx.company.findUniqueOrThrow({ where: { id: before.id } }))!, { user: actor.displayName || actor.username, source: "MANUELL" });
    await tx.changeRecord.createMany({ data: store.history.map(historyRow) });
    await audit({
      userId: actor.id, username: actor.username, action: "COMPANY_UPDATED", entityType: "Company", entityId: before.id,
      summary: "Firmendaten geändert", details: diff({ ...before, iban: before.iban }, { ...rest, iban }), ipAddress: ip,
    }, tx);
  });
}

const logLogo = (actor: CurrentUser, name: string, to: string) =>
  prisma.$transaction((tx) => addHistory(tx, actor, { entity: "company", entityId: "firma", label: name, field: "logoId", header: "Logo", from: "", to }));

const LOGO_TYPES = ["image/png", "image/jpeg"];

export async function setCompanyLogo(actor: CurrentUser, file: File | null, ip: string | null) {
  if (!file || file.size === 0) throw new UserError("Bitte eine Bilddatei auswählen.");
  if (!LOGO_TYPES.includes(file.type)) throw new UserError("Nur PNG oder JPEG erlaubt.");
  if (file.size > 1024 * 1024) throw new UserError("Das Logo darf höchstens 1 MB groß sein.");
  const buf = Buffer.from(await file.arrayBuffer());
  // Magic Bytes prüfen (nicht nur den vom Browser gemeldeten Typ)
  const isPng = buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  const isJpeg = buf[0] === 0xff && buf[1] === 0xd8;
  if (!isPng && !isJpeg) throw new UserError("Die Datei ist kein gültiges PNG/JPEG-Bild.");
  const company = await getCompany();
  // Alte Logos bleiben erhalten (Nachvollziehbarkeit früherer Abrechnungen)
  const doc = await storeDocument({ kind: "COMPANY_LOGO", filename: file.name.slice(0, 100), mimeType: isPng ? "image/png" : "image/jpeg", data: buf, createdById: actor.id });
  await prisma.company.update({ where: { id: company.id }, data: { logoDocumentId: doc.id, version: { increment: 1 } } });
  await logLogo(actor, company.name, "neu");
  await audit({ userId: actor.id, username: actor.username, action: "COMPANY_LOGO", entityType: "Company", entityId: company.id, summary: "Firmenlogo geändert", ipAddress: ip });
}

export async function removeCompanyLogo(actor: CurrentUser, ip: string | null) {
  const company = await getCompany();
  await prisma.company.update({ where: { id: company.id }, data: { logoDocumentId: null, version: { increment: 1 } } });
  await logLogo(actor, company.name, "entfernt");
  await audit({ userId: actor.id, username: actor.username, action: "COMPANY_LOGO", entityType: "Company", entityId: company.id, summary: "Firmenlogo entfernt", ipAddress: ip });
}

export async function getCompanyLogo() {
  const c = await getCompany();
  if (!c.logoDocumentId) return null;
  return readDocument(c.logoDocumentId);
}

/** Momentaufnahme der Firmendaten für eine Abrechnung (IBAN bleibt verschlüsselt). */
export async function companySnapshot() {
  const c = await getCompany();
  return {
    id: c.id, name: c.name, legalForm: c.legalForm, managingDirector: c.managingDirector, street: c.street, zip: c.zip, city: c.city,
    federalState: c.federalState, taxNumber: c.taxNumber, betriebsnummer: c.betriebsnummer, taxOffice: c.taxOffice, phone: c.phone,
    email: c.email, ibanEnc: c.ibanEnc, bic: c.bic, bankName: c.bankName, u1Participation: c.u1Participation,
    logoDocumentId: c.logoDocumentId, version: c.version,
  };
}
export type CompanySnapshot = Awaited<ReturnType<typeof companySnapshot>>;
