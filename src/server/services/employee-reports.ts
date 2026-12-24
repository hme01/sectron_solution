import "server-only";
import { WITH_TRASH, prisma } from "@/lib/db";
import { decryptString } from "@/lib/crypto";
import { assertCan, type CurrentUser } from "@/lib/auth/guard";
import { UserError } from "@/server/action";
import { audit } from "@/server/audit";
import { renderLohnkontoPdf } from "@/lib/pdf/lohnkonto";
import { contributionGroupKey } from "@/lib/payroll/sv-keys";
import type { PayrollResult } from "@/lib/payroll/engine/types";
import { historyFromRow, openMaster } from "@/server/records/mapping";
import { getCompany } from "./company";

const iso = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null);

/** Lohnkonto (Jahresübersicht) als PDF. */
export async function lohnkontoPdf(actor: CurrentUser, employeeId: string, year: number, ip: string | null) {
  assertCan(actor, "payroll.view", "employees.tax.view", "employees.sv.view");
  const { pdf, personnelNumber } = await buildLohnkonto(employeeId, year);
  await audit({ userId: actor.id, username: actor.username, action: "LOHNKONTO_PDF", entityType: "Employee", entityId: employeeId, summary: `Lohnkonto ${year} für ${personnelNumber} erstellt`, ipAddress: ip });
  return { pdf, filename: `Lohnkonto_${year}_${personnelNumber}.pdf` };
}

/** Ohne Rechteprüfung – nur für Dienste, die selbst geprüft haben. */
export async function buildLohnkonto(employeeId: string, year: number) {
  const e = await prisma.employee.findUnique({ where: { id: employeeId, ...WITH_TRASH }, include: { taxData: true, socialInsurance: { include: { healthInsurer: true } } } });
  if (!e) throw new UserError("Mitarbeiter nicht gefunden.");
  const slips = await prisma.payslip.findMany({ where: { employeeId, year, status: "FINALIZED" }, orderBy: { month: "asc" } });
  const company = await getCompany();
  // Personalakte endgültig gelöscht: Angaben aus der letzten aufbewahrten Abrechnung
  const kept = e.erasedAt ? openMaster(slips.at(-1)?.masterDataSnapshot ?? (await prisma.payslip.findFirst({ where: { employeeId, status: "FINALIZED" }, orderBy: [{ year: "desc" }, { month: "desc" }] }))?.masterDataSnapshot) : null;
  const pdf = await renderLohnkontoPdf({
    year,
    company,
    employee: kept ? {
      personnelNumber: kept.employee.personnelNumber, firstName: kept.employee.firstName, lastName: kept.employee.lastName, birthDate: kept.employee.birthDate, street: kept.employee.street, zip: kept.employee.zip, city: kept.employee.city,
      entryDate: kept.employee.entryDate, exitDate: kept.employee.exitDate, taxId: kept.tax.taxIdEnc, taxClass: kept.tax.taxClass, childAllowances: kept.tax.childAllowances, denomination: kept.tax.denomination,
      svNumber: kept.sv.svNumberEnc, healthInsurer: kept.sv.healthInsurerName, contributionGroupKey: contributionGroupKey(kept.sv), personGroup: kept.sv.personGroup,
    } : {
      personnelNumber: e.personnelNumber, firstName: e.firstName, lastName: e.lastName, birthDate: iso(e.birthDate) ?? "", street: e.street, zip: e.zip, city: e.city,
      entryDate: iso(e.entryDate) ?? "", exitDate: iso(e.exitDate), taxId: decryptString(e.taxData?.taxIdEnc), taxClass: e.taxData?.taxClass ?? null,
      childAllowances: e.taxData ? Number(e.taxData.childAllowances) : null, denomination: e.taxData?.denomination ?? null,
      svNumber: decryptString(e.socialInsurance?.svNumberEnc), healthInsurer: e.socialInsurance?.healthInsurer?.name ?? null,
      contributionGroupKey: e.socialInsurance ? contributionGroupKey(e.socialInsurance) : null, personGroup: e.socialInsurance?.personGroup ?? null,
    },
    months: slips.map((s) => ({ month: s.month, version: s.version, finalizedAt: s.finalizedAt, result: s.result as unknown as PayrollResult })),
    createdAt: new Date(),
  });
  return { pdf, personnelNumber: e.personnelNumber };
}

/**
 * Datenauskunft (Art. 15 DSGVO) bzw. Datenübertragbarkeit (Art. 20 DSGVO):
 * alle zu einer Person gespeicherten Daten als strukturierte JSON-Datei.
 * Nur Administratoren mit Exportrecht; der Abruf wird protokolliert.
 */
export async function employeeDataExport(actor: CurrentUser, employeeId: string, ip: string | null) {
  assertCan(actor, "data.export", "employees.view", "employees.salary.view", "employees.bank.view", "employees.tax.view", "employees.sv.view", "payroll.view");
  if (actor.roleKey !== "ADMIN") throw new UserError("Die vollständige Datenauskunft ist Administratoren vorbehalten.");
  const { data, personnelNumber } = await employeeRecord(employeeId);
  await audit({ userId: actor.id, username: actor.username, action: "DSGVO_EXPORT", entityType: "Employee", entityId: employeeId, summary: `Datenauskunft für ${personnelNumber} exportiert`, ipAddress: ip });
  return { json: JSON.stringify(data, null, 2), filename: `Datenauskunft_${personnelNumber}_${new Date().toISOString().slice(0, 10)}.json` };
}

/** Alle zu einer Person gespeicherten Daten (entschlüsselt). Ohne Rechteprüfung. */
export async function employeeRecord(employeeId: string) {
  const e = await prisma.employee.findUnique({
    where: { id: employeeId, ...WITH_TRASH },
    include: {
      taxData: true, socialInsurance: { include: { healthInsurer: true } }, bankAccount: true, employments: { orderBy: { validFrom: "asc" } }, dataPeriods: { orderBy: { validFrom: "asc" } }, changes: { orderBy: { at: "asc" } },
      vacationYears: { orderBy: { year: "asc" } }, vacationEntries: { orderBy: { startDate: "asc" } }, yearTotals: { orderBy: { year: "asc" } },
      payslips: { orderBy: [{ year: "asc" }, { month: "asc" }, { version: "asc" }] },
      documents: { select: { id: true, kind: true, filename: true, mimeType: true, sizeBytes: true, sha256: true, createdAt: true, trashId: true } },
    },
  });
  if (!e) throw new UserError("Mitarbeiter nicht gefunden.");
  const auditEntries = await prisma.auditLog.findMany({ where: { entityId: employeeId }, orderBy: { createdAt: "asc" }, select: { createdAt: true, username: true, action: true, summary: true } });
  const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));
  const data = {
    exportiertAm: new Date().toISOString(),
    hinweis: "Datenauskunft gemäß Art. 15 DSGVO – alle in der Lohnabrechnungssoftware zu dieser Person gespeicherten Daten.",
    person: {
      personalnummer: e.personnelNumber, anrede: e.salutation, vorname: e.firstName, nachname: e.lastName, geburtsdatum: iso(e.birthDate),
      anschrift: { strasse: e.street, plz: e.zip, ort: e.city, land: e.country }, email: e.email, telefon: e.phone, abteilung: e.department, kostenstelle: e.costCenter,
      taetigkeit: e.jobTitle, eintritt: iso(e.entryDate), austritt: iso(e.exitDate), status: e.status, notizen: e.notes, angelegtAm: e.createdAt,
    },
    steuer: e.taxData && {
      steuerId: decryptString(e.taxData.taxIdEnc), steuerklasse: e.taxData.taxClass, faktor: num(e.taxData.factor), kinderfreibetraege: num(e.taxData.childAllowances),
      konfession: e.taxData.denomination, bundesland: e.taxData.federalState, freibetragMonatlich: num(e.taxData.monthlyAllowance),
      hinzurechnungMonatlich: num(e.taxData.monthlyAddition), pauschsteuerMinijob: e.taxData.minijobFlatTax, pauschsteuerKurzfristig: e.taxData.shortTermFlatTax,
    },
    sozialversicherung: e.socialInsurance && {
      svNummer: decryptString(e.socialInsurance.svNumberEnc), krankenkasse: e.socialInsurance.healthInsurer?.name ?? null,
      zusatzbeitrag: num(e.socialInsurance.kvAdditionalRate), beitragsgruppe: contributionGroupKey(e.socialInsurance), personengruppe: e.socialInsurance.personGroup,
      kinder: e.socialInsurance.numberOfChildren, kinderUnter25: e.socialInsurance.childrenUnder25, midijob: e.socialInsurance.midijob, mehrfachbeschaeftigung: e.socialInsurance.multipleEmployment,
      privateKv: num(e.socialInsurance.privateKvPremium), privatePv: num(e.socialInsurance.privatePvPremium), basisbeitrag: num(e.socialInsurance.privateBasisPremium),
    },
    bankverbindung: e.bankAccount && { kontoinhaber: e.bankAccount.accountHolder, iban: decryptString(e.bankAccount.ibanEnc), bic: e.bankAccount.bic, bank: e.bankAccount.bankName },
    fruehereStaende: e.dataPeriods.map((p) => ({ bereich: p.block === "tax" ? "Steuer" : "Sozialversicherung", gueltigAb: iso(p.validFrom), angaben: JSON.parse(decryptString(p.dataEnc) ?? "{}") as unknown })),
    beschaeftigung: e.employments.map((x) => ({ gueltigAb: iso(x.validFrom), art: x.employmentType, verguetung: x.payType, stundenlohn: num(x.hourlyWage), monatsgehalt: num(x.monthlySalary), wochenstunden: num(x.weeklyHours), urlaubstage: num(x.vacationDaysPerYear) })),
    urlaub: {
      ansprueche: e.vacationYears.map((v) => ({ jahr: v.year, anspruch: num(v.entitlementDays), restVorjahr: num(v.carryOverDays) })),
      eintraege: e.vacationEntries.map((v) => ({ von: iso(v.startDate), bis: iso(v.endDate), tage: num(v.days), art: v.type, notiz: v.note })),
    },
    abrechnungen: e.payslips.map((p) => {
      const r = p.result as unknown as PayrollResult | null;
      return {
        jahr: p.year, monat: p.month, version: p.version, status: p.status, abgeschlossenAm: p.finalizedAt, korrekturgrund: p.correctionReason,
        gesamtbrutto: num(p.grossTotal), lohnsteuer: num(p.incomeTax), soli: num(p.solidarity), kirchensteuer: num(p.churchTax), svArbeitnehmer: num(p.svEmployee),
        netto: num(p.netPay), auszahlung: num(p.payout), positionen: r?.lines.map((l) => ({ lohnart: l.code, bezeichnung: l.name, menge: l.quantity, satz: l.rate, betrag: l.amount })) ?? [],
        pdfPruefsumme: p.pdfSha256,
      };
    }),
    jahreswerte: e.yearTotals.map((t) => ({ jahr: t.year, brutto: num(t.grossTotal), lohnsteuer: num(t.incomeTax), svArbeitnehmer: num(t.svEmployee), netto: num(t.netPay), auszahlung: num(t.payout) })),
    dokumente: e.documents.map(({ trashId, ...d }) => ({ ...d, imPapierkorb: !!trashId })),
    aenderungen: e.changes.map(historyFromRow).map((h) => ({ zeitpunkt: h.at, benutzer: h.user, angabe: h.header, bisher: h.from, neu: h.to, herkunft: h.source, gueltigAb: h.validFrom })),
    protokoll: auditEntries,
  };
  return { data, personnelNumber: e.personnelNumber };
}
