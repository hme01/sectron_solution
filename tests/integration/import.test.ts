/**
 * Datenimport (CSV/PDF, auch eingescannt) für Mitarbeiter und Krankenkassen:
 * Vorschau ändert nichts, Freigabe speichert, Dubletten werden erkannt, alles wird protokolliert.
 * Alle Personen- und Kassendaten sind frei erfunden.
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import PDFDocument from "pdfkit";
import { describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { decryptString } from "@/lib/crypto";
import { ForbiddenError } from "@/lib/auth/guard";
import { ConflictError, UserError } from "@/server/action";
import { applyImport, createImportRun, discardImport, getImportView, listImports, updateImportDraft } from "@/server/services/imports";
import { renderQuestionnaire } from "@/lib/pdf/questionnaire";
import { EMPLOYEE_CSV_COLUMNS } from "@/lib/import/employee-csv";
import { INSURER_CSV_COLUMNS } from "@/lib/import/insurer-csv";
import { toCsv } from "@/lib/import/csv";
import { createTestUser } from "../helpers/fixtures";
import { hasOcr, svNumber, taxId } from "../helpers/import-data";

type Values = Record<string, string>;

function csv(columns: readonly { id: string; header: string }[], rows: Values[]): Buffer {
  const used = columns.filter((c) => rows.some((r) => r[c.id] !== undefined));
  return Buffer.from(toCsv([used.map((c) => c.header), ...rows.map((r) => used.map((c) => r[c.id] ?? ""))]), "utf8");
}
const employeeCsv = (...rows: Values[]) => csv(EMPLOYEE_CSV_COLUMNS, rows);
const insurerCsv = (...rows: Values[]) => csv(INSURER_CSV_COLUMNS, rows);

const person = (over: Values = {}): Values => ({
  personnelNumber: "IMP-1001", firstName: "Greta", lastName: "Importmann", birthDate: "14.02.1990", street: "Prüfweg 3", zip: "65929", city: "Frankfurt am Main",
  entryDate: "01.01.2026", employmentType: "Vollzeit", monthlySalary: "3200,00", weeklyHours: "40", vacationDays: "30", taxId: taxId("1234567890"), taxClass: "1",
  childAllowances: "0", denomination: "keine", svNumber: "12150485M004", insurer: "Import-Testkasse A", insurerRate: "2,5", insurerU1: "1,8", insurerU2: "0,3",
  iban: "DE89370400440532013000", accountHolder: "Greta Importmann", ...over,
});

async function upload(token: Awaited<ReturnType<typeof createTestUser>>, name: string, data: Buffer, kind: "EMPLOYEES" | "INSURERS" | null = null) {
  return createImportRun(token.user, { name, data }, kind, "127.0.0.1");
}
async function view(admin: Awaited<ReturnType<typeof createTestUser>>, id: string) {
  return (await getImportView(admin.user, id)).preview!;
}
async function apply(admin: Awaited<ReturnType<typeof createTestUser>>, id: string) {
  const p = await view(admin, id);
  await applyImport(admin.user, id, p.fingerprint, "127.0.0.1");
}
const employeeByNumber = (n: string) => prisma.employee.findUnique({ where: { personnelNumber: n }, include: { taxData: true, socialInsurance: { include: { healthInsurer: true } }, bankAccount: true, employments: { orderBy: { validFrom: "desc" } } } });

describe("Datenimport – Mitarbeiter (CSV)", () => {
  it("Vorschau speichert nichts, Freigabe legt Mitarbeiter und Kasse an und protokolliert", async () => {
    const admin = await createTestUser("ADMIN");
    const before = await prisma.employee.count();
    const id = await upload(admin, "personal.csv", employeeCsv(person()));
    const preview = await view(admin, id);
    expect(preview.kind).toBe("EMPLOYEES");
    expect(preview.plan.rows[0]).toMatchObject({ action: "new", errors: [] });
    expect(await prisma.employee.count()).toBe(before);
    expect(await prisma.healthInsurer.count({ where: { name: "Import-Testkasse A" } })).toBe(0);
    // Datei und Zwischenstand liegen verschlüsselt vor
    const stored = await prisma.importRun.findUniqueOrThrow({ where: { id }, include: { document: true } });
    expect(stored.draftEnc).not.toContain("Importmann");
    expect(Buffer.from(stored.document!.data).toString("utf8")).not.toContain("Importmann");

    await apply(admin, id);
    const e = (await employeeByNumber("IMP-1001"))!;
    expect(e).toMatchObject({ firstName: "Greta", lastName: "Importmann", city: "Frankfurt am Main" });
    expect(e.birthDate.toISOString().slice(0, 10)).toBe("1990-02-14");
    expect(decryptString(e.taxData!.taxIdEnc)).toBe(taxId("1234567890"));
    expect(decryptString(e.bankAccount!.ibanEnc)).toBe("DE89370400440532013000");
    expect(e.socialInsurance!.healthInsurer!.name).toBe("Import-Testkasse A");
    expect(Number(e.socialInsurance!.kvAdditionalRate)).toBe(2.5);
    expect(Number(e.employments[0]!.monthlySalary)).toBe(3200);

    const run = (await listImports(admin.user)).find((r) => r.id === id)!;
    expect(run).toMatchObject({ status: "APPLIED", createdCount: 2, errorCount: 0, approvedByName: admin.user.displayName, filename: "personal.csv" });
    const items = await prisma.importRunItem.findMany({ where: { importRunId: id } });
    expect(items.map((i) => `${i.entityType}:${i.action}`).sort()).toEqual(["Employee:CREATED", "HealthInsurer:CREATED"]);
    const log = await prisma.auditLog.findMany({ where: { entityType: "ImportRun", entityId: id }, orderBy: { createdAt: "asc" } });
    expect(log.map((l) => l.action)).toEqual(["IMPORT_UPLOADED", "IMPORT_APPLIED"]);
    // erneutes Freigeben ist nicht möglich
    await expect(applyImport(admin.user, id, "x", null)).rejects.toThrow(/abgeschlossen/);
  });

  it("erkennt dieselbe Datei und vorhandene Personen – nichts wird doppelt angelegt", async () => {
    const admin = await createTestUser("ADMIN");
    const id = await upload(admin, "personal.csv", employeeCsv(person()));
    const p = await view(admin, id);
    expect(p.draft.notes.join(" ")).toMatch(/bereits am .* importiert/);
    expect(p.plan.rows[0]!.action).toBe("unchanged");
    await expect(apply(admin, id)).rejects.toThrow(/keine Zeile/i);
    await discardImport(admin.user, id, null);
    expect(await prisma.employee.count({ where: { lastName: "Importmann" } })).toBe(1);
  });

  it("zeigt Änderungen vor dem Speichern und überschreibt nur die genannten Felder", async () => {
    const admin = await createTestUser("ADMIN");
    const id = await upload(admin, "erhoehung.csv", employeeCsv({ personnelNumber: "IMP-1001", lastName: "Importmann", monthlySalary: "3400,00" }));
    await updateImportDraft(admin.user, id, { rows: [{ line: 2, values: {}, include: true, confirmed: false }], validFrom: "2026-05-01" });
    const p = await view(admin, id);
    expect(p.kind === "EMPLOYEES" && p.plan.rows[0]!.action).toBe("update");
    const changed = (p.plan.rows[0] as { changedFields: { id: string }[] }).changedFields.map((c) => c.id);
    expect(changed).toContain("monthlySalary");
    expect(changed).not.toContain("iban");
    await applyImport(admin.user, id, p.fingerprint, null);
    const e = (await employeeByNumber("IMP-1001"))!;
    expect(e.employments).toHaveLength(2);
    expect(Number(e.employments[0]!.monthlySalary)).toBe(3400);
    expect(e.employments[0]!.validFrom.toISOString().slice(0, 10)).toBe("2026-05-01");
    expect(Number(e.employments[1]!.monthlySalary)).toBe(3200);
    expect(decryptString(e.bankAccount!.ibanEnc)).toBe("DE89370400440532013000");
  });

  it("gleicher Name und Geburtsdatum unter anderer Personalnummer braucht eine Bestätigung", async () => {
    const admin = await createTestUser("ADMIN");
    const id = await upload(admin, "dublette.csv", employeeCsv(person({ personnelNumber: "IMP-2002", taxId: taxId("2345678901"), svNumber: "", iban: "" })));
    let p = await view(admin, id);
    expect(p.plan.rows[0]).toMatchObject({ action: "error", needsConfirmation: true });
    await expect(apply(admin, id)).rejects.toThrow(/keine Zeile/i);
    await updateImportDraft(admin.user, id, { rows: [{ line: 2, values: {}, include: true, confirmed: true }] });
    p = await view(admin, id);
    expect(p.plan.rows[0]!.action).toBe("new");
    await discardImport(admin.user, id, null);
    expect(await employeeByNumber("IMP-2002")).toBeNull();
    expect((await prisma.importRun.findUniqueOrThrow({ where: { id } })).documentId).toBeNull();
  });

  it("erfindet nichts: fehlende Pflichtangaben und ungültige Werte werden nicht übernommen", async () => {
    const admin = await createTestUser("ADMIN");
    const id = await upload(admin, "unvollstaendig.csv", employeeCsv(
      { personnelNumber: "IMP-3001", firstName: "Ohne", lastName: "Angaben" },
      person({ personnelNumber: "IMP-3002", firstName: "Falsche", lastName: "Kennung", birthDate: "01.01.1980", taxId: "11111111111", svNumber: "", iban: "DE00123456780000000000" }),
    ));
    const p = await view(admin, id);
    expect(p.plan.rows.map((r) => r.action)).toEqual(["error", "error"]);
    expect(p.plan.rows[0]!.errors.join(" ")).toMatch(/Geburtsdatum/);
    expect(p.plan.rows[1]!.errors.join(" ")).toMatch(/Steuer-ID/);
    expect(p.plan.rows[1]!.errors.join(" ")).toMatch(/IBAN/);
  });

  it("Stand seit der Vorschau geändert → Freigabe wird abgelehnt", async () => {
    const admin = await createTestUser("ADMIN");
    const id = await upload(admin, "konflikt.csv", employeeCsv({ personnelNumber: "IMP-1001", lastName: "Importmann", street: "Neue Straße 1" }));
    const p = await view(admin, id);
    await prisma.employee.update({ where: { personnelNumber: "IMP-1001" }, data: { version: { increment: 1 } } });
    await expect(applyImport(admin.user, id, p.fingerprint, null)).rejects.toBeInstanceOf(ConflictError);
    expect((await employeeByNumber("IMP-1001"))!.street).toBe("Prüfweg 3");
  });

  it("Rechte: ohne „Datenimport“ kein Zugriff", async () => {
    for (const role of ["PAYROLL", "HR", "READONLY"] as const) {
      const u = await createTestUser(role);
      await expect(upload(u, "x.csv", employeeCsv(person()))).rejects.toBeInstanceOf(ForbiddenError);
      await expect(listImports(u.user)).rejects.toBeInstanceOf(ForbiddenError);
    }
  });

  it("lehnt Excel-Dateien und unbekannte Inhalte ab", async () => {
    const admin = await createTestUser("ADMIN");
    await expect(upload(admin, "liste.xlsx", Buffer.from("PK\u0003\u0004xxxx"))).rejects.toThrow(/Excel/);
    await expect(upload(admin, "bild.csv", Buffer.from([137, 80, 78, 71, 0, 0, 1]))).rejects.toBeInstanceOf(UserError);
    await expect(upload(admin, "kassen.csv", insurerCsv({ name: "X-Kasse", additionalRate: "2", u1Rate: "1", u2Rate: "0,2" }), "EMPLOYEES")).rejects.toThrow(/Krankenkassendaten/);
  });
});

describe("Datenimport – Mitarbeiter (PDF)", () => {
  const values: Values = {
    salutation: "Frau", firstName: "Paula", lastName: "Formular", birthDate: "03.07.1992", street: "Feldweg 9", zip: "65812", city: "Bad Soden", entryDate: "01.02.2026",
    employmentType: "Teilzeit", payType: "Monatsgehalt", monthlySalary: "2100,00", weeklyHours: "25", vacationDays: "28", taxId: taxId("3456789012"), taxClass: "1",
    childAllowances: "0,5", denomination: "keine", federalState: "Hessen", svNumber: svNumber("03.07.1992", "F"), insuranceStatus: "gesetzlich", insurer: "Import-Testkasse A",
    children: "1", childrenUnder25: "1", multipleEmployment: "nein", accountHolder: "Paula Formular", iban: "DE02120300000000202051",
  };

  it("ausgefüllter Fragebogen wird vollständig erkannt und erst nach Freigabe gespeichert", async () => {
    const admin = await createTestUser("ADMIN");
    const pdf = await renderQuestionnaire({ companyName: "Testfirma", values });
    const id = await upload(admin, "fragebogen.pdf", pdf);
    const p = await view(admin, id);
    expect(p.draft.rows).toHaveLength(1);
    expect(p.draft.rows[0]!.values).toMatchObject({ firstName: "Paula", lastName: "Formular", monthlySalary: expect.stringMatching(/^2100/), insurer: "Import-Testkasse A" });
    expect(p.plan.rows[0]).toMatchObject({ action: "new", errors: [] });
    expect(await prisma.employee.count({ where: { lastName: "Formular" } })).toBe(0);
    await apply(admin, id);
    const e = await prisma.employee.findFirstOrThrow({ where: { lastName: "Formular" }, include: { taxData: true, employments: true, socialInsurance: true, documents: true } });
    expect(e.personnelNumber).toBeTruthy();
    expect(decryptString(e.taxData!.taxIdEnc)).toBe(taxId("3456789012"));
    expect(Number(e.taxData!.childAllowances)).toBe(0.5);
    expect(e.employments[0]!.employmentType).toBe("TEILZEIT");
    expect(e.socialInsurance!.childrenUnder25).toBe(1);
    // Der Fragebogen gehört zu den Unterlagen dieses Mitarbeiters
    expect(e.documents.map((d) => d.kind)).toContain("IMPORT_FILE");
  });

  it.skipIf(!hasOcr())("eingescannter Fragebogen wird per Texterkennung gelesen; Unsicheres bleibt Vorschlag", async () => {
    const admin = await createTestUser("ADMIN");
    const pdf = await renderQuestionnaire({ companyName: "Testfirma", values: { ...values, firstName: "Sonja", lastName: "Scanner", taxId: taxId("4567890123"), svNumber: svNumber("03.07.1992", "S") } });
    const id = await upload(admin, "scan.pdf", await scan(pdf));
    const run = await prisma.importRun.findUniqueOrThrow({ where: { id } });
    expect(run.ocrUsed).toBe(true);
    const p = await view(admin, id);
    expect(p.draft.notes.join(" ")).toMatch(/OCR/);
    const row = p.draft.rows[0]!;
    const seen = Object.fromEntries(Object.entries(row.hints!).map(([k, h]) => [k, h.value]));
    expect(seen).toMatchObject({ firstName: "Sonja", lastName: "Scanner", birthDate: expect.stringContaining("03.07.1992") });
    // Nur „sicher“ Erkanntes ist vorausgefüllt
    for (const [key, value] of Object.entries(row.values)) expect(row.hints![key]).toMatchObject({ state: "sicher", value });
    expect(await prisma.employee.count({ where: { lastName: "Scanner" } })).toBe(0);
    await discardImport(admin.user, id, null);
  }, 120_000);
});

/** Seiten als Bild rendern und wieder in ein PDF ohne Textebene packen (wie ein Scanner). */
async function scan(pdf: Buffer): Promise<Buffer> {
  const dir = mkdtempSync(join(tmpdir(), "scan-"));
  try {
    writeFileSync(join(dir, "in.pdf"), pdf);
    execFileSync("pdftoppm", ["-r", "200", "-gray", "-png", join(dir, "in.pdf"), join(dir, "p")]);
    const { readdirSync } = await import("node:fs");
    const images = readdirSync(dir).filter((f) => f.endsWith(".png")).sort();
    const doc = new PDFDocument({ size: "A4", margin: 0, autoFirstPage: false });
    const chunks: Buffer[] = [];
    doc.on("data", (c: Buffer) => chunks.push(c));
    const done = new Promise<Buffer>((resolve) => doc.on("end", () => resolve(Buffer.concat(chunks))));
    for (const image of images) {
      doc.addPage();
      doc.image(readFileSync(join(dir, image)), 0, 0, { width: 595.28 });
    }
    doc.end();
    return await done;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** Schreiben einer (erfundenen) Kasse als digitales PDF. */
function letter(lines: string[]): Promise<Buffer> {
  const doc = new PDFDocument({ size: "A4", margin: 60 });
  const chunks: Buffer[] = [];
  doc.on("data", (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((resolve) => doc.on("end", () => resolve(Buffer.concat(chunks))));
  doc.fontSize(11);
  for (const line of lines) doc.text(line).moveDown(0.4);
  doc.end();
  return done;
}

const LETTER = [
  "Muster Betriebskrankenkasse Nordtest", "Informationen für Arbeitgeber", "Betriebsnummer: 12345678", "Institutionskennzeichen: 101234567",
  "Zusatzbeitrag: 2,49 %", "Umlagesatz U1: 1,9 %", "Umlagesatz U2: 0,3 %", "Insolvenzgeldumlage: 0,15 %", "Gültig ab: 01.01.2026",
];

describe("Datenimport – Krankenkassen (CSV und PDF)", () => {
  it("legt Kassen aus CSV mit Beitragssatz-Zeitraum an", async () => {
    const admin = await createTestUser("ADMIN");
    const id = await upload(admin, "kassen.csv", insurerCsv({ name: "CSV Testkasse Süd", betriebsnummer: "87654321", ik: "109999999", additionalRate: "2,9", u1Rate: "2,1", u2Rate: "0,4", insolvencyRate: "0,15", validFrom: "01.01.2026" }));
    const p = await view(admin, id);
    expect(p.kind).toBe("INSURERS");
    expect(p.plan.rows[0]!.action).toBe("new");
    expect(await prisma.healthInsurer.count({ where: { betriebsnummer: "87654321" } })).toBe(0);
    await apply(admin, id);
    const i = await prisma.healthInsurer.findFirstOrThrow({ where: { betriebsnummer: "87654321" }, include: { rates: true } });
    expect(i).toMatchObject({ name: "CSV Testkasse Süd", ikNumber: "109999999" });
    expect(Number(i.additionalRate)).toBe(2.9);
    expect(i.rates).toHaveLength(1);
  });

  it("erkennt vorhandene Kassen (Betriebsnummer) und zeigt Änderungen statt Dubletten anzulegen", async () => {
    const admin = await createTestUser("ADMIN");
    const id = await upload(admin, "kassen-neu.csv", insurerCsv({ name: "CSV Testkasse Süd", betriebsnummer: "87654321", additionalRate: "3,1", u1Rate: "2,1", u2Rate: "0,4", validFrom: "01.06.2026" }));
    const p = await view(admin, id);
    expect(p.plan.rows[0]!.action).toBe("update");
    expect((p.plan.rows[0] as { changedFields: { id: string }[] }).changedFields.map((c) => c.id)).toContain("additionalRate");
    await apply(admin, id);
    expect(await prisma.healthInsurer.count({ where: { betriebsnummer: "87654321" } })).toBe(1);
    const i = await prisma.healthInsurer.findFirstOrThrow({ where: { betriebsnummer: "87654321" }, include: { rates: { orderBy: { validFrom: "asc" } } } });
    expect(i.rates.map((r) => Number(r.additionalRate))).toEqual([2.9, 3.1]);
  });

  it("liest ein digitales PDF-Schreiben einer Kasse", async () => {
    const admin = await createTestUser("ADMIN");
    const id = await upload(admin, "schreiben.pdf", await letter(LETTER));
    const p = await view(admin, id);
    expect(p.kind).toBe("INSURERS");
    expect(p.draft.rows[0]!.values).toMatchObject({ betriebsnummer: "12345678", ik: "101234567", additionalRate: "2,49" });
    // Der Name steht nur in der Überschrift: Vorschlag, der ausdrücklich übernommen werden muss
    expect(p.draft.rows[0]!.hints!.name).toMatchObject({ value: "Muster Betriebskrankenkasse Nordtest", state: "pruefen" });
    expect(p.plan.rows[0]!.action).toBe("error");
    await updateImportDraft(admin.user, id, { rows: [{ line: 1, values: { name: "Muster Betriebskrankenkasse Nordtest" }, include: true, confirmed: false }] });
    expect((await view(admin, id)).plan.rows[0]).toMatchObject({ action: "new", errors: [] });
    await apply(admin, id);
    const i = await prisma.healthInsurer.findFirstOrThrow({ where: { ikNumber: "101234567" } });
    expect(Number(i.additionalRate)).toBe(2.49);
    expect(Number(i.u1Rate)).toBe(1.9);
    expect(Number(i.u2Rate)).toBe(0.3);
  });

  it.skipIf(!hasOcr())("liest ein eingescanntes Kassenschreiben", async () => {
    const admin = await createTestUser("ADMIN");
    const id = await upload(admin, "schreiben-scan.pdf", await scan(await letter(LETTER.map((l) => l.replace("Nordtest", "Scantest").replace("12345678", "11223344").replace("101234567", "108888888")))));
    const p = await view(admin, id);
    const hints = p.draft.rows[0]!.hints!;
    expect(hints.betriebsnummer?.value).toBe("11223344");
    expect(hints.additionalRate?.value).toBe("2,49");
    await discardImport(admin.user, id, null);
  }, 120_000);

  it("passt Versicherte nur mit ausdrücklichem Haken an", async () => {
    const admin = await createTestUser("ADMIN");
    const emp = await upload(admin, "versichert.csv", employeeCsv(person({ personnelNumber: "IMP-4001", firstName: "Kurt", lastName: "Versichert", birthDate: "05.05.1985", taxId: taxId("5678901234"), svNumber: "", iban: "", insurer: "CSV Testkasse Süd", insurerRate: "", insurerU1: "", insurerU2: "" })));
    await apply(admin, emp);
    const rateOf = async () => Number((await employeeByNumber("IMP-4001"))!.socialInsurance!.kvAdditionalRate);
    const current = await rateOf();
    const id = await upload(admin, "erhoehung.csv", insurerCsv({ betriebsnummer: "87654321", additionalRate: "3,4", u1Rate: "2,1", u2Rate: "0,4", validFrom: "01.07.2026" }));
    let p = await view(admin, id);
    expect(p.kind === "INSURERS" && p.affected[0]!.employees.map((e) => e.label).join()).toMatch(/Versichert/);
    expect(await rateOf()).toBe(current);
    await updateImportDraft(admin.user, id, { rows: [{ line: 2, values: {}, include: true, confirmed: false }], updateInsuredRates: true });
    p = await view(admin, id);
    await applyImport(admin.user, id, p.fingerprint, null);
    expect(await rateOf()).toBe(3.4);
  });
});
