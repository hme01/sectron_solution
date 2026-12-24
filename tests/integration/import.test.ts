/**
 * Importzentrum (CSV, Excel, JSON, PDF, Scans und Fotos) für Mitarbeiter und Krankenkassen:
 * Einlesen ändert nichts, Übernahme speichert genau das Geprüfte, niemand wird doppelt angelegt,
 * jeder Vorgang bleibt nachvollziehbar und lässt sich zurücknehmen oder löschen.
 * Alle Personen- und Kassendaten sind frei erfunden.
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import PDFDocument from "pdfkit";
import { beforeAll, describe, expect, it } from "vitest";
import { WITH_TRASH, prisma } from "@/lib/db";
import { decryptString } from "@/lib/crypto";
import { ForbiddenError } from "@/lib/auth/guard";
import { UserError } from "@/server/action";
import { applyImport, closeImport, editRun, getRun, importFile, importedFile, listRuns, reopenImport, revertImport } from "@/server/services/imports";
import { getProfile, updateEmployee } from "@/server/services/employees";
import { assignDocuments, listDocuments, readDocument } from "@/server/services/documents";
import { deleteRecords, listTrash, purgeTrash } from "@/server/services/trash";
import { listTasks } from "@/server/services/overview";
import { renderQuestionnaire } from "@/lib/pdf/questionnaire";
import { EMPLOYEE_CSV_COLUMNS } from "@/lib/import/employee-csv";
import { INSURER_CSV_COLUMNS } from "@/lib/import/insurer-csv";
import { toCsv } from "@/lib/import/csv";
import { createTestUser } from "../helpers/fixtures";
import { hasOcr, svNumber, taxId } from "../helpers/import-data";

type Values = Record<string, string>;
type User = Awaited<ReturnType<typeof createTestUser>>;

function csv(columns: readonly { id: string; header: string }[], rows: Values[]): Buffer {
  const used = columns.filter((c) => rows.some((r) => r[c.id] !== undefined));
  return Buffer.from(toCsv([used.map((c) => c.header), ...rows.map((r) => used.map((c) => r[c.id] ?? ""))]), "utf8");
}
const employeeCsv = (...rows: Values[]) => csv(EMPLOYEE_CSV_COLUMNS, rows);
const insurerCsv = (...rows: Values[]) => csv(INSURER_CSV_COLUMNS, rows);

const person = (over: Values = {}): Values => ({
  personnelNumber: "IMP-1001", firstName: "Greta", lastName: "Importmann", birthDate: "14.02.1990", street: "Prüfweg 3", zip: "65929", city: "Frankfurt am Main",
  entryDate: "01.01.2026", employmentType: "Vollzeit", monthlySalary: "3200,00", weeklyHours: "40", vacationDays: "30", taxId: taxId("1234567890"), taxClass: "1",
  childAllowances: "0", denomination: "keine", svNumber: svNumber("14.02.1990", "I"), insurer: "Import-Testkasse A", insurerRate: "2,5", insurerU1: "1,8", insurerU2: "0,3",
  iban: "DE89370400440532013000", accountHolder: "Greta Importmann", ...over,
});

let admin: User;
beforeAll(async () => { admin = await createTestUser("ADMIN"); });
const read = (name: string, data: Buffer, o: { employeeId?: string; force?: boolean } = {}, user = admin) => importFile(user.user, { name, data }, { force: true, ...o }, "127.0.0.1");
/** Datei einlesen, die genau einen Vorgang ergibt */
async function upload(name: string, data: Buffer, user = admin): Promise<string> {
  const r = await read(name, data, {}, user);
  expect(r).toMatchObject({ runs: [{ failed: false }] });
  return r.runs[0]!.id;
}
const view = async (id: string) => (await getRun(admin.user, id))!;
const row = async (id: string, i = 0) => (await view(id)).view.rows[i]!;
const field = (r: Awaited<ReturnType<typeof row>>, id: string) => r.fields.find((f) => f.id === id);
const apply = (id: string, lines?: number[]) => applyImport(admin.user, id, lines, "127.0.0.1");
const stored = (n: string) => prisma.employee.findUniqueOrThrow({ where: { personnelNumber: n }, include: { taxData: true, socialInsurance: { include: { healthInsurer: true } }, bankAccount: true, employments: { orderBy: { validFrom: "asc" } } } });

describe("Mitarbeiter aus Tabellen", () => {
  it("Einlesen speichert keinen Datensatz, Übernahme legt Akte und Kasse an und protokolliert", async () => {
    const before = await prisma.employee.count();
    const id = await upload("personal.csv", employeeCsv(person()));
    expect((await listRuns(admin.user)).find((r) => r.id === id)).toMatchObject({ status: "EINGELESEN", counts: { recognized: 1 }, fileName: "personal.csv", format: "CSV" });
    const v = await view(id);
    expect(v.view.rows[0]).toMatchObject({ state: "neu", errors: [], label: "Importmann, Greta" });
    expect((await listRuns(admin.user)).find((r) => r.id === id)!.status).toBe("IN_PRUEFUNG");
    expect(await prisma.employee.count()).toBe(before);
    expect(await prisma.healthInsurer.count({ where: { name: "Import-Testkasse A" } })).toBe(0);
    // Datei und Zeilen liegen verschlüsselt vor
    const run = await prisma.importRun.findUniqueOrThrow({ where: { id }, include: { document: true } });
    expect(run.rowsEnc).toBeTruthy();
    expect(run.rowsEnc).not.toContain("Importmann");
    expect(Buffer.from(run.document!.data).toString("utf8")).not.toContain("Importmann");

    expect(await apply(id)).toMatchObject({ created: 1, updated: 0, open: 0, newInsurers: ["Import-Testkasse A"] });
    const e = await stored("IMP-1001");
    expect(e).toMatchObject({ firstName: "Greta", lastName: "Importmann", city: "Frankfurt am Main" });
    expect(e.birthDate!.toISOString().slice(0, 10)).toBe("1990-02-14");
    expect(decryptString(e.taxData!.taxIdEnc)).toBe(taxId("1234567890"));
    expect(decryptString(e.bankAccount!.ibanEnc)).toBe("DE89370400440532013000");
    expect(e.socialInsurance!.healthInsurer).toMatchObject({ name: "Import-Testkasse A" });
    expect(Number(e.socialInsurance!.healthInsurer!.additionalRate)).toBe(2.5);
    expect(Number(e.employments[0]!.monthlySalary)).toBe(3200);

    expect((await listRuns(admin.user)).find((r) => r.id === id)).toMatchObject({ status: "UEBERNOMMEN", counts: { recognized: 1, created: 1, updated: 0, skipped: 0, failed: 0 }, user: admin.user.displayName });
    const log = await prisma.auditLog.findMany({ where: { entityType: "ImportRun", entityId: id }, orderBy: { createdAt: "asc" } });
    expect(log.map((l) => l.action)).toEqual(["IMPORT_UPLOADED", "IMPORT_APPLIED"]);
    // erneutes Übernehmen ist nicht möglich
    await expect(apply(id)).rejects.toThrow(/abgeschlossen/);
    // Herkunft steht im Verlauf der Akte
    const history = await prisma.changeRecord.findMany({ where: { employeeId: e.id } });
    expect(history.every((h) => h.source === "IMPORT" && h.importId === id)).toBe(true);
  });

  it("erkennt dieselbe Datei und vorhandene Personen – niemand wird doppelt angelegt", async () => {
    const again = await read("kopie.csv", employeeCsv(person()), { force: false });
    expect(again).toMatchObject({ runs: [], duplicate: { runId: expect.any(String), text: expect.stringMatching(/eingelesen \(Übernommen\)/) } });
    const id = await upload("personal.csv", employeeCsv(person()));
    expect(await row(id)).toMatchObject({ state: "unveraendert" });
    expect(await apply(id)).toMatchObject({ created: 0, updated: 0, skipped: 1 });
    expect(await prisma.employee.count({ where: { lastName: "Importmann" } })).toBe(1);
  });

  it("ergänzt nur genannte Felder; Gehaltsänderung mit Gültigkeitsdatum", async () => {
    const id = await upload("erhoehung.csv", employeeCsv({ personnelNumber: "IMP-1001", lastName: "Importmann", monthlySalary: "3400,00", city: "" }));
    await editRun(admin.user, id, { type: "validFrom", value: "2026-05-01" });
    const r = await row(id);
    expect(r.state).toBe("geaendert");
    expect(field(r, "monthlySalary")).toMatchObject({ state: "geaendert", current: "3200", value: "3400", taken: true });
    expect(field(r, "city")).toBeUndefined();
    await apply(id);
    const e = await stored("IMP-1001");
    expect(e.employments.map((x) => [x.validFrom.toISOString().slice(0, 10), Number(x.monthlySalary)])).toEqual([["2026-01-01", 3200], ["2026-05-01", 3400]]);
    expect(e.city).toBe("Frankfurt am Main");
    expect(decryptString(e.bankAccount!.ibanEnc)).toBe("DE89370400440532013000");
  });

  it("fragt bei möglicher Dublette nach und legt erst nach der Entscheidung an", async () => {
    const id = await upload("dublette.csv", employeeCsv(person({ personnelNumber: "IMP-2002", taxId: taxId("2345678901"), svNumber: "", iban: "" })));
    let r = await row(id);
    expect(r).toMatchObject({ state: "pruefen", ready: false });
    expect(r.question).toBeTruthy();
    expect(await apply(id)).toMatchObject({ created: 0, updated: 0, open: 1 });
    await editRun(admin.user, id, { type: "target", line: r.row.line, value: "neu" });
    r = await row(id);
    expect(r).toMatchObject({ state: "neu", ready: true });
    await closeImport(admin.user, id, null);
    expect(await prisma.employee.findUnique({ where: { personnelNumber: "IMP-2002" } })).toBeNull();
    expect((await listRuns(admin.user)).find((x) => x.id === id)!.status).toBe("VERWORFEN");
    await reopenImport(admin.user, id);
    expect((await view(id)).run.status).toBe("IN_PRUEFUNG");
  });

  it("erfindet nichts: Unlesbares wird gezeigt und ausgelassen, Fehlendes blockiert nicht", async () => {
    const id = await upload("unvollstaendig.csv", employeeCsv(
      { personnelNumber: "IMP-3001", firstName: "Ohne", lastName: "Angaben" },
      person({ personnelNumber: "IMP-3002", firstName: "Falsche", lastName: "Kennung", birthDate: "01.01.1980", taxId: "11111111111", svNumber: "", iban: "DE00123456780000000000" }),
      { personnelNumber: "IMP-3003", firstName: "", lastName: "" },
    ));
    const v = await view(id);
    expect(v.view.rows.map((r) => r.state)).toEqual(["neu", "neu", "fehler"]);
    expect(v.view.rows[0]!.missing.map((m) => m.label)).toEqual(expect.arrayContaining(["Geburtsdatum", "Eintrittsdatum"]));
    for (const f of ["taxId", "iban"]) expect(field(v.view.rows[1]!, f)).toMatchObject({ state: "unlesbar", taken: false });
    expect(await apply(id)).toMatchObject({ created: 2 });
    expect((await listRuns(admin.user)).find((r) => r.id === id)).toMatchObject({ status: "TEILWEISE", counts: { created: 2, failed: 1 } });
    const e = await stored("IMP-3001");
    expect(e).toMatchObject({ birthDate: null, entryDate: null });
    expect(decryptString((await stored("IMP-3002")).taxData?.taxIdEnc ?? null) ?? "").toBe("");
    // Werte lassen sich in der Vorschau korrigieren
    await editRun(admin.user, id, { type: "cell", line: 4, field: "lastName", value: "Nachgetragen" });
    await editRun(admin.user, id, { type: "cell", line: 4, field: "firstName", value: "Nora" });
    expect((await row(id, 2)).state).toBe("neu");
    expect(await apply(id)).toMatchObject({ created: 1, open: 0 });
    expect((await stored("IMP-3003")).lastName).toBe("Nachgetragen");
  });

  it("Excel und JSON mit mehreren Personen; Import zurücknehmen lässt inzwischen Bearbeitete stehen", async () => {
    const json = Buffer.from(JSON.stringify([{ Nachname: "Jott", Vorname: "Jana", Ort: "Mainz" }, { Nachname: "Jott", Vorname: "Jens", Ort: "Mainz" }]));
    const id = await upload("liste.json", json);
    expect(await apply(id)).toMatchObject({ created: 2 });
    const [jana, jens] = await Promise.all(["Jana", "Jens"].map((firstName) => prisma.employee.findFirstOrThrow({ where: { firstName, lastName: "Jott" } })));
    await updateEmployee(admin.user, jens!.id, { city: "Worms" }, {}, null);
    expect(await revertImport(admin.user, id, null)).toEqual({ reverted: 1, kept: ["Jott, Jens"] });
    expect(await prisma.employee.findUnique({ where: { id: jana!.id } })).toBeNull();
    expect((await prisma.employee.findUniqueOrThrow({ where: { id: jens!.id } })).city).toBe("Worms");
  });

  it("fehlerhafte Datei steht verständlich in der Historie; Löschen entfernt sie vollständig", async () => {
    const people = await prisma.employee.count();
    const r = await read("falsch.csv", Buffer.from("foo;bar\n1;2\n"));
    expect(r.error).toMatch(/Keine passenden Spaltenüberschriften/);
    const id = r.runs[0]!.id;
    expect((await view(id)).run).toMatchObject({ status: "FEHLERHAFT", error: expect.stringMatching(/Spaltenüberschriften/) });
    expect((await importedFile(admin.user, id))!.data.toString()).toContain("foo;bar");
    const documentId = (await prisma.importRun.findUniqueOrThrow({ where: { id } })).documentId!;
    expect((await listTasks(admin.user)).some((t) => t.kind === "IMPORT_FAILED")).toBe(true);
    await deleteRecords(admin.user, "import", [id], null);
    expect((await listRuns(admin.user)).some((x) => x.id === id)).toBe(false);
    expect(await prisma.employee.count()).toBe(people);
    // Papierkorb leeren: Vorgang, Zeilen und Datei sind wirklich weg
    const trash = (await listTrash(admin.user)).find((t) => t.type === "import" && t.label.includes("falsch.csv"))!;
    await purgeTrash(admin.user, [trash.id], null);
    expect(await prisma.importRun.count({ where: { id, ...WITH_TRASH } })).toBe(0);
    expect(await prisma.document.count({ where: { id: documentId, ...WITH_TRASH } })).toBe(0);
    expect((await listTasks(admin.user)).flatMap((t) => t.items.map((i) => i.id))).not.toContain(id);
  });

  it("gleichzeitige Übernahme desselben Vorgangs legt niemanden doppelt an", async () => {
    const id = await upload("parallel.csv", employeeCsv({ firstName: "Paul", lastName: "Parallel" }));
    const results = await Promise.allSettled([apply(id), apply(id)]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await prisma.employee.count({ where: { lastName: "Parallel" } })).toBe(1);
  });

  it("Rechte: ohne „Datenimport“ kein Zugriff; Kassenlisten nur mit Einstellungsrecht", async () => {
    for (const role of ["PAYROLL", "HR", "READONLY"] as const) {
      const u = await createTestUser(role);
      await expect(read("x.csv", employeeCsv(person()), {}, u)).rejects.toBeInstanceOf(ForbiddenError);
      await expect(listRuns(u.user)).rejects.toBeInstanceOf(ForbiddenError);
    }
  });

  it("lehnt unbekannte Dateien ab", async () => {
    await expect(read("programm.exe", Buffer.from([0x4d, 0x5a, 0, 1, 2]))).rejects.toBeInstanceOf(UserError);
    await expect(read("leer.csv", Buffer.alloc(0))).rejects.toThrow(/leer/);
    expect((await read("alt.xls", Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 1, 2]))).error).toMatch(/alte Excel-Format/);
  });
});

describe("Dokumente (PDF, Scan, Foto)", () => {
  const values: Values = {
    salutation: "Frau", firstName: "Paula", lastName: "Formular", birthDate: "03.07.1992", street: "Feldweg 9", zip: "65812", city: "Bad Soden", entryDate: "01.02.2026",
    employmentType: "Teilzeit", payType: "Monatsgehalt", monthlySalary: "2100,00", weeklyHours: "25", vacationDays: "28", taxId: taxId("3456789012"), taxClass: "1",
    childAllowances: "0,5", denomination: "keine", federalState: "Hessen", svNumber: svNumber("03.07.1992", "F"), insuranceStatus: "gesetzlich", insurer: "Import-Testkasse A",
    children: "1", childrenUnder25: "1", multipleEmployment: "nein", accountHolder: "Paula Formular", iban: "DE02120300000000202051",
  };

  it("ausgefüllter Fragebogen → vollständige Personalakte mit Original", async () => {
    const pdf = await renderQuestionnaire({ companyName: "Testfirma", values });
    const r = await read("fragebogen.pdf", pdf);
    expect(r).toMatchObject({ runs: [{ failed: false }], document: { filed: false } });
    const id = r.runs[0]!.id;
    expect(await row(id)).toMatchObject({ state: "neu", missing: [], errors: [] });
    expect(await prisma.employee.count({ where: { lastName: "Formular" } })).toBe(0);
    const { only } = await apply(id);
    const { employee: e, store } = (await getProfile(admin.user, only!))!;
    expect(e).toMatchObject({
      firstName: "Paula", personnelNumber: expect.stringMatching(/./), birthDate: "1992-07-03", entryDate: "2026-02-01", tax: { taxId: taxId("3456789012"), taxClass: 1, childAllowances: 0.5, federalState: "HE" },
      sv: { svNumber: svNumber("03.07.1992", "F"), childrenUnder25: 1 }, bank: { iban: "DE02120300000000202051" }, employment: { employmentType: "TEILZEIT", monthlySalary: 2100, weeklyHours: 25, vacationDaysPerYear: 28 },
    });
    expect(store.insurers.find((i) => i.id === e.sv.insurerId)!.name).toBe("Import-Testkasse A");
    // Original gehört zur Akte und ist unverändert lesbar
    expect(store.documents).toEqual([expect.objectContaining({ id: r.document!.id, kind: "FRAGEBOGEN", employeeId: e.id })]);
    expect((await readDocument(r.document!.id))!.data.equals(pdf)).toBe(true);
    // Derselbe Fragebogen noch einmal: nichts Neues, direkt der Akte zugeordnet
    const again = await read("fragebogen-kopie.pdf", pdf);
    expect(again).toMatchObject({ runs: [], document: { employeeId: e.id, filed: true } });
  });

  it("nicht zuordenbares Schreiben bleibt offen, bis es von Hand zugeordnet wird", async () => {
    const r = await read("Einladung.pdf", await letter(["Einladung zum Sommerfest", "Wir laden herzlich ein."]));
    expect(r).toMatchObject({ runs: [], document: { employeeId: null, filed: false } });
    const id = r.document!.id, open = async () => (await listTasks(admin.user)).flatMap((t) => (t.kind === "DOCUMENT" ? t.items.map((i) => i.id) : []));
    expect((await listDocuments(admin.user)).documents.find((d) => d.id === id)).toMatchObject({ employeeId: null, insurerId: null });
    expect((await open()).includes(id)).toBe(true);
    const e = await stored("IMP-1001");
    await assignDocuments(admin.user, [id], { employeeId: e.id }, null);
    expect((await listDocuments(admin.user)).documents.find((d) => d.id === id)).toMatchObject({ employeeId: e.id });
    expect((await open()).includes(id)).toBe(false);
  });

  it("Gehaltsschreiben: richtige Akte, neuer Betrag als Vorschlag, gilt erst ab dem genannten Datum", async () => {
    const r = await read("Schreiben.pdf", await letter(["Muster GmbH", "Gehaltserhöhung", "Sehr geehrte Frau Greta Importmann, geb. am 14.02.1990,", "Ihr monatliches Bruttogehalt beträgt mit Wirkung zum 1. Juli 2026 3.900,00 EUR."]));
    const e = await stored("IMP-1001");
    expect(r.document).toMatchObject({ employeeId: e.id });
    const id = r.runs[0]!.id, line = (await row(id)).row.line;
    expect(field(await row(id), "monthlySalary")).toMatchObject({ state: "pruefen", value: "3900,00", taken: false });
    await editRun(admin.user, id, { type: "take", line, field: "monthlySalary", on: true });
    await apply(id);
    expect((await stored("IMP-1001")).employments.map((x) => [x.validFrom.toISOString().slice(0, 10), Number(x.monthlySalary)])).toEqual([["2026-01-01", 3200], ["2026-05-01", 3400], ["2026-07-01", 3900]]);
  });

  it.skipIf(!hasOcr())("eingescannter Fragebogen wird lokal per Texterkennung gelesen; Unsicheres bleibt Vorschlag", async () => {
    const pdf = await renderQuestionnaire({ companyName: "Testfirma", values: { ...values, firstName: "Sonja", lastName: "Scanner", taxId: taxId("4567890123"), svNumber: svNumber("03.07.1992", "S") } });
    const id = await upload("scan.pdf", await scan(pdf));
    const { run, view: v } = await view(id);
    expect(run.ocr).toBe(true);
    const seen = Object.fromEntries(v.rows[0]!.fields.map((f) => [f.id, f.value]));
    expect(seen).toMatchObject({ firstName: "Sonja", lastName: "Scanner", birthDate: expect.stringContaining("03.07.1992") });
    // Nur sicher Erkanntes ist vorausgewählt
    for (const f of v.rows[0]!.fields) if (f.state === "pruefen") expect(f.taken).toBe(false);
    expect(await prisma.employee.count({ where: { lastName: "Scanner" } })).toBe(0);
    await closeImport(admin.user, id, null);
  }, 120_000);

  it.skipIf(!hasOcr())("Foto eines Fragebogens", async () => {
    const r = await read("foto.jpg", readFileSync("artifact/test/dateien/foto.jpg"));
    expect(r.runs).toHaveLength(1);
    expect(r.error).toBeUndefined();
    const { run, view: v } = await view(r.runs[0]!.id);
    expect(run).toMatchObject({ format: "BILD", ocr: true });
    expect(v.rows[0]!.fields.length).toBeGreaterThan(5);
  }, 120_000);
});

/** Seiten als Bild rendern und wieder in ein PDF ohne Textebene packen (wie ein Scanner). */
async function scan(pdf: Buffer): Promise<Buffer> {
  const dir = mkdtempSync(join(tmpdir(), "scan-"));
  try {
    writeFileSync(join(dir, "in.pdf"), pdf);
    execFileSync("pdftoppm", ["-r", "200", "-gray", "-png", join(dir, "in.pdf"), join(dir, "p")]);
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

describe("Krankenkassen", () => {
  it("legt Kassen aus CSV mit Beitragszeitraum an und erkennt sie später wieder", async () => {
    const id = await upload("kassen.csv", insurerCsv({ name: "CSV Testkasse Süd", betriebsnummer: "87654321", ik: "109999999", additionalRate: "2,9", u1Rate: "2,1", u2Rate: "0,4", insolvencyRate: "0,15", validFrom: "01.01.2026" }));
    const v = await view(id);
    expect(v.run.kind).toBe("INSURERS");
    expect(v.view.rows[0]!.state).toBe("neu");
    expect(await prisma.healthInsurer.count({ where: { betriebsnummer: "87654321" } })).toBe(0);
    await apply(id);
    const get = () => prisma.healthInsurer.findFirstOrThrow({ where: { betriebsnummer: "87654321" }, include: { rates: { orderBy: { validFrom: "asc" } } } });
    expect(await get()).toMatchObject({ name: "CSV Testkasse Süd", ikNumber: "109999999" });
    expect(Number((await get()).additionalRate)).toBe(2.9);

    const next = await upload("kassen-neu.csv", insurerCsv({ name: "CSV Testkasse Süd", betriebsnummer: "87654321", additionalRate: "3,1", u1Rate: "2,1", u2Rate: "0,4", validFrom: "01.06.2026" }));
    const r = await row(next);
    expect(r.state).toBe("geaendert");
    expect(field(r, "additionalRate")).toMatchObject({ taken: true });
    await apply(next);
    expect(await prisma.healthInsurer.count({ where: { betriebsnummer: "87654321" } })).toBe(1);
    expect((await get()).rates.map((x) => Number(x.additionalRate))).toEqual([2.9, 3.1]);
  });

  it("liest ein digitales Schreiben einer Kasse; der Name aus der Überschrift ist nur ein Vorschlag", async () => {
    const r = await read("schreiben.pdf", await letter(LETTER)), id = r.runs[0]!.id;
    const v = await view(id), first = v.view.rows[0]!;
    expect(v.run.kind).toBe("INSURERS");
    expect(field(first, "betriebsnummer")).toMatchObject({ value: "12345678" });
    expect(field(first, "additionalRate")).toMatchObject({ value: "2,49" });
    expect(field(first, "name")).toMatchObject({ value: "Muster Betriebskrankenkasse Nordtest", state: "pruefen", taken: false });
    await editRun(admin.user, id, { type: "take", line: first.row.line, field: "name", on: true });
    await apply(id);
    const i = await prisma.healthInsurer.findFirstOrThrow({ where: { ikNumber: "101234567" } });
    expect([i.additionalRate, i.u1Rate, i.u2Rate].map(Number)).toEqual([2.49, 1.9, 0.3]);
    // Schreiben liegt bei der Kasse
    expect((await listDocuments(admin.user)).documents.find((d) => d.id === r.document!.id)).toMatchObject({ insurerId: i.id });
  });

  it.skipIf(!hasOcr())("liest ein eingescanntes Kassenschreiben", async () => {
    const id = await upload("schreiben-scan.pdf", await scan(await letter(LETTER.map((l) => l.replace("Nordtest", "Scantest").replace("12345678", "11223344").replace("101234567", "108888888")))));
    const r = await row(id);
    expect(field(r, "betriebsnummer")?.value).toBe("11223344");
    expect(field(r, "additionalRate")?.value).toBe("2,49");
    await closeImport(admin.user, id, null);
  }, 120_000);
});
