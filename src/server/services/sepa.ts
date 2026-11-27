import "server-only";
import { prisma } from "@/lib/db";
import { decryptString, maskValue } from "@/lib/crypto";
import { assertCan, type CurrentUser } from "@/lib/auth/guard";
import { isValidIban } from "@/lib/validation/identifiers";
import { buildPain001, type SepaPayment } from "@/lib/sepa/pain001";
import { UserError } from "@/server/action";
import { audit } from "@/server/audit";
import { getCompanyView } from "./company";

export interface SepaPreviewRow {
  payslipId: string;
  personnelNumber: string;
  name: string;
  ibanMasked: string;
  amount: number;
  included: boolean;
  reason: string | null;
}

/** Auszahlungen abgeschlossener Abrechnungen eines Monats (aktuelle Bankverbindung des Mitarbeiters). */
async function collect(year: number, month: number) {
  const slips = await prisma.payslip.findMany({
    where: { year, month, status: "FINALIZED" },
    include: { employee: { include: { bankAccount: true } } },
    orderBy: { employee: { lastName: "asc" } },
  });
  return slips.map((p) => {
    const iban = decryptString(p.employee.bankAccount?.ibanEnc ?? null);
    const amount = Number(p.payout ?? 0);
    const holder = p.employee.bankAccount?.accountHolder || `${p.employee.firstName} ${p.employee.lastName}`;
    let reason: string | null = null;
    if (!(amount > 0)) reason = "kein Auszahlungsbetrag";
    else if (!iban) reason = "keine IBAN hinterlegt";
    else if (!isValidIban(iban)) reason = "IBAN ungültig";
    return { p, iban, amount, holder, reason };
  });
}

export async function sepaPreview(actor: CurrentUser, year: number, month: number): Promise<{ rows: SepaPreviewRow[]; total: number; companyReady: boolean }> {
  assertCan(actor, "payroll.view", "employees.bank.view");
  const company = await getCompanyView();
  const list = await collect(year, month);
  const rows = list.map(({ p, iban, amount, holder, reason }) => ({
    payslipId: p.id,
    personnelNumber: p.employee.personnelNumber,
    name: holder,
    ibanMasked: iban ? maskValue(iban, 4) : "–",
    amount,
    included: reason === null,
    reason,
  }));
  const total = rows.filter((r) => r.included).reduce((s, r) => s + Math.round(r.amount * 100), 0) / 100;
  return { rows, total, companyReady: !!company.iban && isValidIban(company.iban) };
}

export async function sepaFile(actor: CurrentUser, year: number, month: number, executionDate: string, ip: string | null): Promise<{ xml: string; count: number; total: number }> {
  assertCan(actor, "payroll.view", "employees.bank.view");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(executionDate)) throw new UserError("Ungültiges Ausführungsdatum.");
  const company = await getCompanyView();
  if (!company.iban || !isValidIban(company.iban)) throw new UserError("Bitte zuerst eine gültige Firmen-IBAN unter „Firma“ hinterlegen.");
  const list = (await collect(year, month)).filter((x) => x.reason === null);
  if (list.length === 0) throw new UserError("Keine abgeschlossenen Abrechnungen mit Auszahlung und gültiger IBAN in diesem Monat.");
  const mm = String(month).padStart(2, "0");
  const payments: SepaPayment[] = list.map(({ p, iban, amount, holder }) => ({
    endToEndId: `LOHN-${year}${mm}-${p.employee.personnelNumber}-V${p.version}`,
    name: holder,
    iban: iban!,
    bic: p.employee.bankAccount?.bic ?? null,
    amount,
    remittance: `Lohn/Gehalt ${mm}/${year} Pers.-Nr. ${p.employee.personnelNumber}`,
  }));
  const now = new Date();
  const xml = buildPain001({
    messageId: `LOHN-${year}${mm}-${now.getTime().toString(36).toUpperCase()}`,
    createdAt: now,
    executionDate,
    debtor: { name: company.name, iban: company.iban, bic: company.bic },
    payments,
  });
  const total = payments.reduce((s, x) => s + Math.round(x.amount * 100), 0) / 100;
  await audit({ userId: actor.id, username: actor.username, action: "SEPA_EXPORT", entityType: "Payslip", entityId: `${year}-${mm}`, summary: `SEPA-Datei ${mm}/${year} erstellt (${payments.length} Zahlungen, ${total.toFixed(2)} €)`, ipAddress: ip });
  return { xml, count: payments.length, total };
}
