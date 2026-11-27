/**
 * SEPA-Überweisungsdatei (ISO 20022 pain.001.001.09, Kategorie SALA = Lohn/Gehalt).
 * Reine Funktion ohne Datenbankzugriff – Format nach DFÜ-Abkommen (Anlage 3).
 */
export interface SepaPayment {
  endToEndId: string;
  name: string;
  iban: string;
  bic?: string | null;
  amount: number;
  remittance: string;
}

export interface SepaBatch {
  messageId: string;
  createdAt: Date;
  /** Ausführungsdatum YYYY-MM-DD */
  executionDate: string;
  debtor: { name: string; iban: string; bic?: string | null };
  payments: SepaPayment[];
}

const TRANSLIT: Record<string, string> = { "&": "+", ä: "ae", ö: "oe", ü: "ue", Ä: "Ae", Ö: "Oe", Ü: "Ue", ß: "ss", é: "e", è: "e", á: "a", à: "a", ó: "o", ç: "c", ñ: "n" };

/** Text auf den SEPA-Basiszeichensatz beschränken (Umlaute werden umschrieben). */
export function sepaText(value: string, maxLength: number): string {
  const t = value
    .split("")
    .map((c) => TRANSLIT[c] ?? c)
    .join("")
    .replace(/[^A-Za-z0-9/\-?:().,'+ ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return t.slice(0, maxLength);
}

function sepaId(value: string): string {
  return value.replace(/[^A-Za-z0-9/\-?:().,'+]/g, "").slice(0, 35) || "NOTPROVIDED";
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");
const amount = (n: number) => n.toFixed(2);

function isoLocal(d: Date): string {
  return d.toISOString().slice(0, 19);
}

function agent(bic?: string | null): string {
  return bic ? `<FinInstnId><BICFI>${esc(bic.replace(/\s+/g, "").toUpperCase())}</BICFI></FinInstnId>` : "<FinInstnId><Othr><Id>NOTPROVIDED</Id></Othr></FinInstnId>";
}

export function buildPain001(batch: SepaBatch): string {
  if (batch.payments.length === 0) throw new Error("Keine Zahlungen");
  const total = batch.payments.reduce((s, p) => s + Math.round(p.amount * 100), 0) / 100;
  const n = batch.payments.length;
  const debtorName = esc(sepaText(batch.debtor.name, 70));
  const tx = batch.payments
    .map((p) => {
      if (!(p.amount > 0)) throw new Error("Betrag muss positiv sein");
      return [
        "<CdtTrfTxInf>",
        `<PmtId><EndToEndId>${esc(sepaId(p.endToEndId))}</EndToEndId></PmtId>`,
        `<Amt><InstdAmt Ccy="EUR">${amount(p.amount)}</InstdAmt></Amt>`,
        p.bic ? `<CdtrAgt>${agent(p.bic)}</CdtrAgt>` : "",
        `<Cdtr><Nm>${esc(sepaText(p.name, 70))}</Nm></Cdtr>`,
        `<CdtrAcct><Id><IBAN>${esc(p.iban.replace(/\s+/g, "").toUpperCase())}</IBAN></Id></CdtrAcct>`,
        `<RmtInf><Ustrd>${esc(sepaText(p.remittance, 140))}</Ustrd></RmtInf>`,
        "</CdtTrfTxInf>",
      ].join("");
    })
    .join("\n      ");
  return `<?xml version="1.0" encoding="UTF-8"?>
<Document xmlns="urn:iso:std:iso:20022:tech:xsd:pain.001.001.09" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
  <CstmrCdtTrfInitn>
    <GrpHdr>
      <MsgId>${esc(sepaId(batch.messageId))}</MsgId>
      <CreDtTm>${isoLocal(batch.createdAt)}</CreDtTm>
      <NbOfTxs>${n}</NbOfTxs>
      <CtrlSum>${amount(total)}</CtrlSum>
      <InitgPty><Nm>${debtorName}</Nm></InitgPty>
    </GrpHdr>
    <PmtInf>
      <PmtInfId>${esc(sepaId(batch.messageId + "-1"))}</PmtInfId>
      <PmtMtd>TRF</PmtMtd>
      <BtchBookg>true</BtchBookg>
      <NbOfTxs>${n}</NbOfTxs>
      <CtrlSum>${amount(total)}</CtrlSum>
      <PmtTpInf><SvcLvl><Cd>SEPA</Cd></SvcLvl><CtgyPurp><Cd>SALA</Cd></CtgyPurp></PmtTpInf>
      <ReqdExctnDt><Dt>${esc(batch.executionDate)}</Dt></ReqdExctnDt>
      <Dbtr><Nm>${debtorName}</Nm></Dbtr>
      <DbtrAcct><Id><IBAN>${esc(batch.debtor.iban.replace(/\s+/g, "").toUpperCase())}</IBAN></Id></DbtrAcct>
      <DbtrAgt>${agent(batch.debtor.bic)}</DbtrAgt>
      <ChrgBr>SLEV</ChrgBr>
      ${tx}
    </PmtInf>
  </CstmrCdtTrfInitn>
</Document>
`;
}
