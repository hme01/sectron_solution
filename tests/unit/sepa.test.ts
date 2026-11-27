import { describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { buildPain001, sepaText } from "@/lib/sepa/pain001";

describe("SEPA-Überweisungsdatei (pain.001.001.09)", () => {
  const xml = buildPain001({
    messageId: "LOHN-202604-TEST",
    createdAt: new Date("2026-04-28T10:00:00Z"),
    executionDate: "2026-04-30",
    debtor: { name: "Müller & Söhne GmbH", iban: "DE89 3704 0044 0532 0130 00", bic: "COBADEFFXXX" },
    payments: [
      { endToEndId: "LOHN-202604-90001-V1", name: "Jürgen Weiß", iban: "DE02120300000000202051", bic: null, amount: 521.95, remittance: "Lohn/Gehalt 04/2026 Pers.-Nr. 90001" },
      { endToEndId: "LOHN-202604-90002-V1", name: "Erika Beispiel", iban: "DE02100100100006820101", bic: "PBNKDEFF", amount: 2277.42, remittance: "Lohn/Gehalt 04/2026 Pers.-Nr. 90002" },
    ],
  });

  it("enthält Kopf- und Summenangaben", () => {
    expect(xml).toContain('xmlns="urn:iso:std:iso:20022:tech:xsd:pain.001.001.09"');
    expect(xml.match(/<NbOfTxs>2<\/NbOfTxs>/g)).toHaveLength(2);
    expect(xml.match(/<CtrlSum>2799\.37<\/CtrlSum>/g)).toHaveLength(2);
    expect(xml).toContain("<CtgyPurp><Cd>SALA</Cd></CtgyPurp>");
    expect(xml).toContain("<ReqdExctnDt><Dt>2026-04-30</Dt></ReqdExctnDt>");
    expect(xml).toContain("<IBAN>DE89370400440532013000</IBAN>");
  });

  it("schreibt Umlaute um und entfernt unzulässige Zeichen", () => {
    expect(xml).toContain("<Nm>Mueller + Soehne GmbH</Nm>");
    expect(xml).toContain("<Nm>Juergen Weiss</Nm>");
    expect(xml).not.toMatch(/[äöüß]/);
    expect(sepaText("Ärger <script>", 10)).toBe("Aerger scr");
  });

  it("Empfänger ohne BIC erhalten keinen CdtrAgt, mit BIC schon", () => {
    expect(xml.match(/<CdtrAgt>/g)).toHaveLength(1);
    expect(xml).toContain("<BICFI>PBNKDEFF</BICFI>");
  });

  it("lehnt leere Dateien und nicht positive Beträge ab", () => {
    expect(() => buildPain001({ messageId: "X", createdAt: new Date(), executionDate: "2026-04-30", debtor: { name: "A", iban: "DE89370400440532013000" }, payments: [] })).toThrow();
    expect(() => buildPain001({ messageId: "X", createdAt: new Date(), executionDate: "2026-04-30", debtor: { name: "A", iban: "DE89370400440532013000" }, payments: [{ endToEndId: "1", name: "B", iban: "DE02120300000000202051", amount: 0, remittance: "x" }] })).toThrow();
  });

  // Schema aus https://www.iso20022.org (tests/fixtures/xsd); benötigt xmllint
  const hasXmllint = (() => {
    try {
      execFileSync("xmllint", ["--version"], { stdio: "ignore" });
      return true;
    } catch {
      return false;
    }
  })();
  it.skipIf(!hasXmllint)("ist gültig gegen das ISO-20022-Schema pain.001.001.09", () => {
    const dir = mkdtempSync(join(tmpdir(), "sepa-"));
    const file = join(dir, "sepa.xml");
    writeFileSync(file, xml);
    const out = execFileSync("xmllint", ["--noout", "--schema", "tests/fixtures/xsd/pain.001.001.09.xsd", file], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
    expect(out).toBe("");
  });
});
