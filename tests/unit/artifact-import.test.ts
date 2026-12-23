/** Import, Abgleich, Export und Dokumenterkennung der Artefakt-App. */
import PDFDocument from "pdfkit";
import { beforeEach, describe, expect, it } from "vitest";
import { createEmployee, updateEmployee } from "../../artifact/lib/changes";
import { buildTable, cellText, importTemplate, systemTables, tableToCsv, tablesToXlsx, DATASETS } from "../../artifact/lib/datasets";
import { classifyDocument, documentText, findValidFrom, readDocument } from "../../artifact/lib/documents";
import { applyRun, closeRun, findDuplicates, newRun, planRun, readTabular, revertRun, runFromReading, type RowView } from "../../artifact/lib/imports";
import { emptyStore, newId, type ChangeMeta, type DocumentEntry, type Employee, type ImportRun, type Payslip, type Store } from "../../artifact/lib/model";
import { calculate, defaultTime } from "../../artifact/lib/payroll";
import { blockPeriods, masterOnly } from "../../artifact/lib/periods";
import { renderTablesPdf } from "../../artifact/lib/report-pdf";
import { deleteImports } from "../../artifact/lib/trash";
import { readXlsx, writeXlsx } from "../../artifact/lib/xlsx";
import { newEmployeeDefaults } from "@/lib/import/employee-master";
import { extractPdf } from "@/lib/pdf/extract";
import { renderQuestionnaire } from "@/lib/pdf/questionnaire";
import { svNumber, taxId } from "../helpers/import-data";

const TODAY = "2026-05-15";
const meta: ChangeMeta = { user: "test", source: "MANUELL", today: TODAY };
const enc = (s: string) => new TextEncoder().encode(s);
let store: Store;

function erika(o: Partial<Employee> = {}): Omit<Employee, "id"> {
  const base = newEmployeeDefaults({ personnelNumber: "1001", federalState: "HE", insurerId: "kk-1" });
  return {
    ...base, firstName: "Erika", lastName: "Musterfrau", birthDate: "1990-04-15", entryDate: "2024-01-01", street: "Musterweg 1", zip: "65929", city: "Frankfurt",
    employment: { ...base.employment, monthlySalary: 3500 }, tax: { ...base.tax, taxId: "86095742719" }, sv: { ...base.sv, svNumber: svNumber("15.04.1990", "M") },
    bank: { iban: "DE89370400440532013000" }, ...o,
  };
}
function load(name: string, bytes: Uint8Array): ImportRun[] {
  const r = readTabular(name, bytes);
  const runs = r.tables.map((t) => newRun({ name, size: bytes.length, sha256: newId("h") }, { ...t, format: r.format, user: "test" }));
  store.imports.push(...runs);
  return runs;
}
const csv = (text: string) => load("liste.csv", enc(text))[0]!;
const plan = (run: ImportRun) => planRun(store, run, TODAY);
const apply = (run: ImportRun, lines?: number[]) => applyRun(store, run, meta, lines);
const field = (r: RowView, id: string) => r.fields.find((f) => f.id === id);
const settle = (e: Employee, month: number): Payslip => {
  const p: Payslip = { ...calculate(store, { id: newId("ab"), employeeId: e.id, year: 2026, month, version: 1, status: "ENTWURF", input: { time: defaultTime(), manualItems: [] } }), status: "ABGESCHLOSSEN", finalizedAt: "2026-05-01T08:00:00Z" };
  store.payslips.push(p);
  return p;
};

beforeEach(() => {
  store = emptyStore();
  store.company = { name: "Muster GmbH", federalState: "HE", u1Participation: true };
  store.insurers.push({ id: "kk-1", name: "Techniker Krankenkasse", betriebsnummer: "15027365", additionalRate: 2.45, u1Rate: 1.5, u2Rate: 0.24 });
});

describe("CSV mit mehreren Mitarbeitern", () => {
  const FILE = "Vorname;Nachname;Geburtsdatum;Eintritt;Beschäftigungsart;Monatsgehalt;Steuerklasse;Konfession;Krankenkasse;IBAN\n"
    + "Anna;Alpha;01.02.1985;01.01.2025;Vollzeit;3.200,00;1;keine;TK;DE89370400440532013000\n"
    + "Bernd;Beta;02.03.1986;01.01.2025;Teilzeit;1.800,00;3;rk;Techniker Krankenkasse;\n"
    + "Clara;Gamma;;;;;;;Neue BKK;\n";
  it("legt alle an, ergänzt Fehlendes nicht stillschweigend und wendet nichts doppelt an", () => {
    const run = csv(FILE);
    const v = plan(run);
    expect(v.rows.map((r) => [r.state, r.label])).toEqual([["neu", "Alpha, Anna"], ["neu", "Beta, Bernd"], ["neu", "Gamma, Clara"]]);
    expect(store.employees).toEqual([]);
    expect(v.newInsurers.map((i) => i.name)).toEqual(["Neue BKK"]);
    expect(v.rows[2]!.missing.map((m) => m.label)).toEqual(expect.arrayContaining(["Geburtsdatum", "Eintrittsdatum", "Beschäftigungsart", "Steuerklasse"]));
    expect(apply(run)).toMatchObject({ created: 3, updated: 0, open: 0, newInsurers: ["Neue BKK"] });
    expect(store.employees.map((e) => e.personnelNumber)).toEqual(["1001", "1002", "1003"]);
    expect(store.employees[2]).toMatchObject({ birthDate: "", tax: { taxClass: 0, denomination: "" }, employment: { employmentType: "" } });
    expect(store.insurers[1]).toMatchObject({ name: "Neue BKK", incomplete: true });
    expect(run.status).toBe("UEBERNOMMEN");
    expect(run.counts).toEqual({ recognized: 3, created: 3, updated: 0, skipped: 0, failed: 0 });
    // erneut übernehmen ändert nichts
    expect(apply(run)).toMatchObject({ created: 0, updated: 0, skipped: 0, open: 0 });
    expect(store.employees).toHaveLength(3);
    // gleiche Datei noch einmal eingelesen → alles vorhanden
    const again = csv(FILE);
    expect(plan(again).rows.map((r) => r.state)).toEqual(["unveraendert", "unveraendert", "pruefen"]);
    expect(findDuplicates(store, run.sha256).runs).toEqual([run]);
  });

  it("fehlerhafte Einzelwerte werden angezeigt und ausgelassen, der Rest bleibt nutzbar", () => {
    const run = csv("Vorname;Nachname;Geburtsdatum;IBAN;Steuer-ID;SV-Nummer;E-Mail\nAnna;Alpha;31.02.1985;DE00;12345678901;xx;a@b.de\n;;;;;;nur@mail.de\n");
    const [a, b] = plan(run).rows;
    expect(a!.state).toBe("neu");
    for (const id of ["birthDate", "iban", "taxId", "svNumber"]) expect(field(a!, id)).toMatchObject({ state: "unlesbar", taken: false });
    expect(b!.state).toBe("fehler");
    expect(b!.errors.join(" ")).toMatch(/Nachname fehlt|Vorname fehlt/);
    apply(run);
    expect(store.employees).toHaveLength(1);
    expect(store.employees[0]).toMatchObject({ email: "a@b.de", birthDate: "", bank: { iban: "" } });
    expect(run.status).toBe("TEILWEISE");
    expect(run.counts.failed).toBe(1);
    closeRun(store, run, meta);
    expect(run.status).toBe("UEBERNOMMEN");
  });

  it("verständliche Meldung bei fremden Dateien", () => {
    expect(() => readTabular("x.csv", enc("foo;bar\n1;2\n"))).toThrow(/Keine passenden Spaltenüberschriften/);
    expect(() => readTabular("x.csv", enc("Nachname;Vorname\n"))).toThrow(/nur die Kopfzeile/);
    expect(() => readTabular("alt.xls", new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 1, 2]))).toThrow(/alte Excel-Format/);
    expect(() => readTabular("x.xlsx", new Uint8Array([0x50, 0x4b, 3, 4, 9, 9]))).toThrow(/beschädigt|keine Excel/);
    expect(() => readTabular("x.csv", enc("Nachname;Name\nA;B\n"))).toThrow(/dasselbe Feld/);
  });
});

describe("Abgleich mit vorhandenen Mitarbeitern", () => {
  it("ergänzt die Akte, löscht nichts durch leere Felder und legt niemanden doppelt an", () => {
    const e = createEmployee(store, erika({ phone: "069 1" }), meta);
    const run = csv("Steuer-ID;Nachname;Vorname;E-Mail;Telefon;Monatsgehalt\n86095742719;Musterfrau;Erika;erika@example.com;;3.700,00\n");
    const [r] = plan(run).rows;
    expect(r).toMatchObject({ state: "geaendert", existingId: e.id, matchedBy: "Steuer-ID" });
    expect(field(r!, "email")).toMatchObject({ state: "neu", taken: true });
    expect(field(r!, "monthlySalary")).toMatchObject({ state: "geaendert", current: "3500", value: "3700", taken: true });
    expect(field(r!, "lastName")!.state).toBe("gleich");
    apply(run);
    expect(store.employees).toHaveLength(1);
    expect(e).toMatchObject({ phone: "069 1", email: "erika@example.com", employment: { monthlySalary: 3700 } });
  });

  it("Kernangaben werden erst nach Entscheidung geändert", () => {
    const e = createEmployee(store, erika(), meta);
    const run = csv("Personalnummer;Nachname;Vorname;Geburtsdatum;Ort\n1001;Musterfrau-Neu;Erika;15.04.1990;Bonn\n");
    let [r] = plan(run).rows;
    // abweichender Name über die Personalnummer: erst fragen
    expect(r).toMatchObject({ state: "pruefen", candidates: [e.id], ready: false });
    apply(run);
    expect(e.city).toBe("Frankfurt");
    run.rows[0]!.target = e.id;
    [r] = plan(run).rows;
    expect(field(r!, "lastName")).toMatchObject({ state: "widerspruch", taken: false, current: "Musterfrau", value: "Musterfrau-Neu" });
    run.rows[0]!.decisions = { lastName: "take", city: "keep" };
    expect(plan(run).rows[0]!.fields.filter((f) => f.taken).map((f) => f.id)).toEqual(["lastName"]);
    apply(run);
    expect(e).toMatchObject({ lastName: "Musterfrau-Neu", city: "Frankfurt" });
  });

  it("fragt bei möglicher Dublette nach (nur Name, ähnlicher Name, zwei Kennzeichen)", () => {
    const e = createEmployee(store, erika(), meta);
    const b = createEmployee(store, erika({ firstName: "Bernd", lastName: "Beta", personnelNumber: "1002", birthDate: "1980-01-01", tax: { ...e.tax, taxId: "" }, sv: { ...e.sv, svNumber: "" } }), meta);
    const run = csv("Nachname;Vorname;Geburtsdatum;Steuer-ID;Personalnummer\nMusterfrau;Erika;;;\nMusterfrau;Erica;15.04.1990;;\n;;;86095742719;1002\nMusterfrau;Erika;01.01.1970;;\n");
    const rows = plan(run).rows;
    expect(rows.map((r) => r.state)).toEqual(["pruefen", "pruefen", "pruefen", "neu"]);
    expect(rows[2]!.candidates).toEqual([e.id, b.id]);
    expect(rows[2]!.question).toMatch(/zwei Personen/);
    run.rows[1]!.target = null; // ausdrücklich eine andere Person
    expect(plan(run).rows[1]!.state).toBe("neu");
  });

  it("dieselbe neue Person zweimal in der Datei wird nur einmal angelegt", () => {
    const run = csv("Nachname;Vorname;Geburtsdatum\nAlpha;Anna;01.02.1985\nAlpha;Anna;01.02.1985\n");
    expect(plan(run).rows.map((r) => r.state)).toEqual(["neu", "pruefen"]);
    apply(run);
    expect(store.employees).toHaveLength(1);
  });

  it("Gehaltsänderung gilt nicht für bereits abgerechnete Monate", () => {
    const e = createEmployee(store, erika(), meta);
    const p = settle(e, 4);
    const before = JSON.stringify(p);
    const run = csv("Personalnummer;Monatsgehalt;Gültig ab\n1001;4.000,00;01.02.2026\n");
    const [r] = plan(run).rows;
    expect(r!.validFrom).toBe("2026-05-01");
    expect(r!.warnings[0]).toMatch(/bereits abgerechnet/);
    apply(run);
    expect(JSON.stringify(p)).toBe(before);
    expect(blockPeriods(e, "employment").map((x) => [x.validFrom, (x.value as Employee["employment"]).monthlySalary])).toEqual([["2024-01-01", 3500], ["2026-05-01", 4000]]);
  });

  it("Import rückgängig: Neue weg, Geänderte zurück, inzwischen Bearbeitete bleiben", () => {
    const e = createEmployee(store, erika(), meta);
    const run = csv("Personalnummer;Nachname;Vorname;Ort\n1001;;;Bonn\n;Alpha;Anna;Köln\n;Beta;Bernd;Köln\n");
    apply(run);
    const beta = store.employees.find((x) => x.lastName === "Beta")!;
    const next = structuredClone(masterOnly(beta));
    next.city = "Aachen";
    updateEmployee(store, beta.id, next, meta);
    expect(revertRun(store, run, meta)).toEqual({ reverted: 2, kept: ["Beta, Bernd"] });
    expect(store.employees.map((x) => [x.lastName, x.city])).toEqual([["Musterfrau", "Frankfurt"], ["Beta", "Aachen"]]);
    expect(store.employees[0]!.id).toBe(e.id);
    expect(run.status).toBe("TEILWEISE");
  });

  it("fehlerhaften Import löschen lässt den Bestand unverändert", () => {
    createEmployee(store, erika(), meta);
    const snapshot = JSON.stringify(store.employees);
    const run = csv("Vorname;Nachname\n;\nx;\n");
    expect(plan(run).counts.fehler).toBe(1);
    deleteImports(store, [run.id], meta);
    expect(store.imports).toEqual([]);
    expect(JSON.stringify(store.employees)).toBe(snapshot);
  });
});

describe("Excel", () => {
  it("schreibt und liest Text, Datum, Betrag; findet die Kopfzeile unter einem Titel", () => {
    const bytes = writeXlsx([{ name: "Mitarbeiter: 1/2", columns: [{ header: "Personalnummer", type: "text" }, { header: "Eintritt", type: "date" }, { header: "Monatsgehalt", type: "eur" }], rows: [["007", "2026-01-31", 3500.5], ["<&\">", null, 0]] }]);
    const [s] = readXlsx(bytes);
    expect(s!.name).toBe("Mitarbeiter  1 2");
    expect(s!.rows.map((r) => r.cells)).toEqual([["Personalnummer", "Eintritt", "Monatsgehalt"], ["007", "31.01.2026", "3500,5"], ["<&\">", "", "0"]]);
    const titled = writeXlsx([{ name: "Liste", columns: [{ header: "Mitarbeiterliste 2026", type: "text" }], rows: [["Stand Mai"], ["Nachname", "Vorname", "Gehalt"] as string[], ["Alpha", "Anna", "3200"]] }]);
    const run = load("liste.xlsx", titled)[0]!;
    // Zellen außerhalb der Kopfspalten werden vom eigenen Schreiber nicht erzeugt – Kopfzeile trotzdem gefunden
    expect(run.kind).toBe("EMPLOYEES");
  });

  it("Export → Import: Mitarbeiter werden wiedererkannt, geänderte Werte übernommen", () => {
    const e = createEmployee(store, erika(), meta);
    createEmployee(store, erika({ firstName: "Bernd", lastName: "Beta", personnelNumber: "0002", birthDate: "1980-01-01", tax: { ...e.tax, taxId: taxId("2345678901") }, sv: { ...e.sv, svNumber: "" }, employment: { ...e.employment, payType: "HOURLY", hourlyWage: 15.5, monthlySalary: null } }), meta);
    const t = buildTable(store, "employees", { from: "2026-01", to: "2026-12" });
    for (const [name, bytes] of [["mitarbeiter.xlsx", tablesToXlsx([t])], ["mitarbeiter.csv", enc(tableToCsv(t))]] as const) {
      const run = load(name, bytes)[0]!;
      expect(run.ignoredColumns).toEqual([]);
      expect(plan(run).rows.map((r) => [r.state, r.matchedBy, r.fields.filter((f) => f.state === "unlesbar").map((f) => f.id)])).toEqual([["unveraendert", "Mitarbeiter-ID", []], ["unveraendert", "Mitarbeiter-ID", []]]);
    }
    // in Excel geändert
    const k = t.columns.findIndex((c) => c.id === "city");
    t.rows[0]![k] = "Mainz";
    const run = load("mitarbeiter.xlsx", tablesToXlsx([t]))[0]!;
    apply(run);
    expect(store.employees.map((x) => x.city).sort()).toEqual(["Frankfurt", "Mainz"]);
    expect(run.counts).toMatchObject({ updated: 1, skipped: 1, created: 0 });
  });

  it("leerer Bestand: Export wird auf anderem Rechner wieder vollständig angelegt", () => {
    createEmployee(store, erika(), meta);
    const bytes = tablesToXlsx(systemTables(store));
    const original = structuredClone(store.employees[0]!);
    store = { ...emptyStore(), company: store.company };
    const runs = load("system.xlsx", bytes);
    expect(runs.map((r) => [r.kind, r.sheet])).toEqual([["EMPLOYEES", "Mitarbeiter"], ["INSURERS", "Krankenkassen"]]);
    apply(runs[1]!);
    apply(runs[0]!);
    expect(store.employees).toHaveLength(1);
    expect(store.insurers).toHaveLength(1);
    const [a, b] = [store.employees[0]!, original];
    expect(a).toMatchObject({ lastName: b.lastName, entryDate: b.entryDate, tax: b.tax, employment: b.employment, bank: { iban: b.bank.iban } });
    expect(a.sv).toMatchObject({ svNumber: b.sv.svNumber, kvKey: "1", personGroup: "101", insurerId: store.insurers[0]!.id });
  });

  it("Importvorlagen lassen sich einlesen; Beispielzeilen werden nicht übernommen", () => {
    for (const kind of ["EMPLOYEES", "INSURERS"] as const) {
      const run = load("vorlage.xlsx", importTemplate(kind, "XLSX") as Uint8Array)[0]!;
      expect(run.kind).toBe(kind);
      expect(plan(run).rows.every((r) => r.state === "fehler")).toBe(true);
      expect(load("vorlage.csv", enc(importTemplate(kind, "CSV") as string))[0]!.rows).toHaveLength(run.rows.length);
    }
  });
});

describe("Krankenkassen", () => {
  it("neue Kasse, neuer Beitragszeitraum, unvollständige Kasse wird vervollständigt", () => {
    store.insurers.push({ id: "kk-2", name: "Neue BKK", additionalRate: 0, u1Rate: 0, u2Rate: 0, incomplete: true });
    const run = csv("Krankenkasse;Betriebsnummer;Zusatzbeitrag;Umlage U1;Umlage U2;Gültig ab\nTechniker Krankenkasse;15027365;2,69;1,6;0,3;01.07.2026\nNeue BKK;87654321;2,9;1,9;0,4;\nDritte IKK;;3,1;2;0,5;\n");
    expect(run.kind).toBe("INSURERS");
    expect(plan(run).rows.map((r) => r.state)).toEqual(["geaendert", "geaendert", "neu"]);
    apply(run);
    expect(store.insurers).toHaveLength(3);
    expect(store.insurers[0]).toMatchObject({ additionalRate: 2.45, rates: [{ validFrom: "2026-07-01", additionalRate: 2.69 }] });
    expect(store.insurers[1]).toMatchObject({ betriebsnummer: "87654321", additionalRate: 2.9 });
    expect(store.insurers[1]!.incomplete).toBeUndefined();
    expect(revertRun(store, run, meta).reverted).toBe(3);
    expect(store.insurers).toHaveLength(2);
    expect(store.insurers[1]!.incomplete).toBe(true);
  });
});

describe("Exporte", () => {
  it("jeder Datensatz lässt sich als CSV, Excel und PDF ausgeben", async () => {
    const e = createEmployee(store, erika(), meta);
    settle(e, 4);
    for (const d of DATASETS) {
      const t = buildTable(store, d.key, { from: "2026-01", to: "2026-12" });
      expect(t.columns.length).toBeGreaterThan(1);
      for (const r of t.rows) expect(r).toHaveLength(t.columns.length);
      expect(tableToCsv(t).split("\r\n").length).toBeGreaterThanOrEqual(t.rows.length + 1);
      expect(readXlsx(tablesToXlsx([t]))[0]!.rows).toHaveLength(t.rows.length + 1);
      const pdf = await renderTablesPdf([t], { company: "Muster GmbH", subtitle: "Test" });
      expect(Buffer.from(pdf.subarray(0, 5)).toString()).toBe("%PDF-");
    }
    const net = buildTable(store, "payslips", { from: "2026-04", to: "2026-04", columns: ["name", "gross", "payout"] });
    expect(net.columns.map((c) => c.header)).toEqual(["Mitarbeiter", "Gesamtbrutto", "Auszahlung"]);
    expect(net.rows).toEqual([["Musterfrau, Erika", 3500, store.payslips[0]!.result!.net.payout]]);
    expect(cellText(3500, "eur")).toBe("3.500,00\u00a0€");
    expect(buildTable(store, "payslips", { from: "2026-05", to: "2026-12" }).rows).toEqual([]);
  });
  it("Formeln in Texten werden in CSV entschärft", () => {
    createEmployee(store, erika({ jobTitle: "=1+1", phone: "+49 69 123" }), meta);
    const text = tableToCsv(buildTable(store, "employees", { from: "2026-01", to: "2026-12", columns: ["jobTitle", "phone"] }));
    expect(text).toContain("+49 69 123;'=1+1");
  });
});

function pdf(lines: string[]): Promise<Uint8Array> {
  const doc = new PDFDocument({ size: "A4", margin: 60 });
  const chunks: Buffer[] = [];
  doc.on("data", (c: Buffer) => chunks.push(c));
  doc.font("Helvetica").fontSize(11);
  for (const l of lines) doc.text(l, { paragraphGap: 6 });
  doc.end();
  return new Promise((resolve) => doc.on("end", () => resolve(new Uint8Array(Buffer.concat(chunks)))));
}
async function document(name: string, bytes: Uint8Array): Promise<{ kind: string; run: ImportRun | null; doc: DocumentEntry; validFrom: string | null; person: unknown }> {
  const r = readDocument(store, await extractPdf(bytes, { ocr: false }), name);
  const doc: DocumentEntry = { id: newId("dok"), name, file: `Dokumente/${name}`, mime: "application/pdf", size: bytes.length, sha256: newId("h"), kind: r.kind, employeeId: r.person?.sure ? r.person.employeeId : null, insurerId: r.insurerId, importId: null, uploadedAt: "", user: "test" };
  store.documents.push(doc);
  const run = runFromReading(store, r, { name, size: 1, sha256: doc.sha256 }, { user: "test", format: "PDF", documentId: doc.id, ocr: false });
  if (run) store.imports.push(run);
  return { kind: r.kind, run, doc, validFrom: r.validFrom, person: r.person };
}

describe("Dokumente", () => {
  it("ausgefüllter Fragebogen → vollständige Personalakte, Original in der Akte", async () => {
    const bytes = await renderQuestionnaire({ companyName: "Muster GmbH", values: {
      salutation: "Frau", firstName: "Erika", lastName: "Musterfrau", birthDate: "15.04.1990", street: "Musterweg 1", zip: "65929", city: "Frankfurt", email: "e@example.com", phone: "069 1",
      entryDate: "01.06.2026", employmentType: "Vollzeit", jobTitle: "Buchhalterin", weeklyHours: "40", payType: "Monatsgehalt", monthlySalary: "3.500,00", vacationDays: "30",
      taxId: "86095742719", taxClass: "1", childAllowances: "0", denomination: "keine", federalState: "Hessen", svNumber: svNumber("15.04.1990", "M"), insuranceStatus: "gesetzlich", insurer: "Techniker Krankenkasse", children: "0", childrenUnder25: "0",
      iban: "DE89370400440532013000", accountHolder: "Erika Musterfrau",
    } });
    const { kind, run, doc } = await document("Fragebogen.pdf", new Uint8Array(bytes));
    expect(kind).toBe("FRAGEBOGEN");
    const [r] = plan(run!).rows;
    expect(r).toMatchObject({ state: "neu", missing: [] });
    expect(r!.fields.filter((f) => f.state !== "neu")).toEqual([]);
    apply(run!);
    const e = store.employees[0]!;
    expect(e).toMatchObject({ firstName: "Erika", jobTitle: "Buchhalterin", employment: { monthlySalary: 3500, weeklyHours: 40, vacationDaysPerYear: 30 }, tax: { taxClass: 1, federalState: "HE" }, sv: { insurerId: "kk-1" }, bank: { iban: "DE89370400440532013000" } });
    expect(doc.employeeId).toBe(e.id);
    // derselbe Fragebogen noch einmal: nichts Neues, wird der Akte zugeordnet
    const again = await document("Fragebogen.pdf", new Uint8Array(bytes));
    expect(again.run).toBeNull();
    expect(again.doc.employeeId).toBe(e.id);
    expect(calculate(store, { id: "x", employeeId: e.id, year: 2026, month: 6, version: 1, status: "ENTWURF", input: { time: defaultTime(), manualItems: [] } }).result!.totals.grossTotal).toBe(3500);
  });

  it("fremdes Dokument in einer Personalakte: erst die Person klären, dann übernehmen", async () => {
    const e = createEmployee(store, erika(), meta);
    const other = createEmployee(store, { ...erika(), firstName: "Mia", lastName: "Testerin", birthDate: "1992-11-30", personnelNumber: "1002", tax: { ...erika().tax, taxId: undefined }, sv: { ...erika().sv, svNumber: undefined } }, meta);
    // Schreiben über Erika, abgelegt bei Mia – auch dann, wenn das Schreiben selbst keine Namensfelder liefert
    const r = readDocument(store, await extractPdf(await pdf(["Gehaltserhöhung", "Sehr geehrte Frau Erika Musterfrau, geb. am 15.04.1990,", "Ihr monatliches Bruttogehalt beträgt mit Wirkung zum 1. Juli 2026 3.900,00 EUR."]), { ocr: false }), "Schreiben.pdf");
    expect(r.person).toMatchObject({ employeeId: e.id, sure: true });
    r.person = { employeeId: other.id, reason: "Zuordnung", sure: true, named: e.id };
    const run = runFromReading(store, r, { name: "Schreiben.pdf", size: 1, sha256: "x" }, { user: "test", format: "PDF", documentId: "", ocr: false })!;
    expect(plan(run).rows[0]).toMatchObject({ state: "pruefen", ready: false, existingId: null, candidates: [e.id, other.id], question: expect.stringContaining("liegt bei Testerin, Mia, nennt aber Musterfrau, Erika") });
    expect(apply(run)).toMatchObject({ created: 0, updated: 0, open: 1 });
    // ausdrückliche Entscheidung zur Zeile gilt
    delete run.rows[0]!.assumed;
    run.rows[0]!.target = other.id;
    expect(plan(run).rows[0]).toMatchObject({ question: null, existingId: other.id });
  });

  it("neuer Nachname (z. B. Heirat) bleibt dieselbe Person und wird als Widerspruch gezeigt", () => {
    const e = createEmployee(store, erika(), meta);
    const run = newRun({ name: "x.pdf", size: 1, sha256: "y" }, { kind: "EMPLOYEES", format: "PDF", user: "test", rows: [{ line: 1, include: true, target: e.id, assumed: true, values: { lastName: "Neumann", firstName: "Erika", birthDate: "15.04.1990" } }] });
    const [r] = plan(run).rows;
    expect(r).toMatchObject({ question: null, existingId: e.id });
    expect(field(r!, "lastName")).toMatchObject({ state: "widerspruch", taken: false });
  });

  it("Gehaltserhöhung als Schreiben: richtige Person, neuer Betrag als Vorschlag, Gültigkeit", async () => {
    const e = createEmployee(store, erika(), meta);
    const { kind, run, validFrom, person } = await document("Schreiben.pdf", await pdf(["Muster GmbH", "Gehaltserhöhung", "Sehr geehrte Frau Erika Musterfrau, geb. am 15.04.1990,", "wir freuen uns, Ihr monatliches Bruttogehalt mit Wirkung zum 1. Juli 2026 auf 3.900,00 EUR zu erhöhen."]));
    expect(kind).toBe("GEHALT");
    expect(person).toMatchObject({ employeeId: e.id, sure: true });
    expect(validFrom).toBe("2026-07-01");
    const [r] = plan(run!).rows;
    expect(field(r!, "monthlySalary")).toMatchObject({ state: "pruefen", value: "3900,00", current: "3500", taken: false });
    run!.rows[0]!.values.monthlySalary = "3900";
    apply(run!);
    expect(blockPeriods(e, "employment").map((p) => p.validFrom)).toEqual(["2024-01-01", "2026-07-01"]);
  });

  it("Arbeitsvertrag einer neuen Person: Vorschläge aus dem Fließtext", async () => {
    const { kind, run } = await document("vertrag.pdf", await pdf(["Arbeitsvertrag", "zwischen der Muster GmbH und", "Herrn Jonas Beispiel, geb. am 03.05.1992, wohnhaft in Kassel", "§ 1 Das Arbeitsverhältnis beginnt am 01.07.2026.", "§ 2 Die regelmäßige wöchentliche Arbeitszeit beträgt 38,5 Stunden.", "§ 3 Der Arbeitnehmer erhält eine monatliche Vergütung von 2.950,00 EUR brutto.", "§ 4 Der Urlaub beträgt 28 Arbeitstage im Kalenderjahr."]));
    expect(kind).toBe("ARBEITSVERTRAG");
    const values = Object.fromEntries(plan(run!).rows[0]!.fields.map((f) => [f.id, f.value]));
    expect(values).toMatchObject({ firstName: "Jonas", lastName: "Beispiel", birthDate: "03.05.1992", entryDate: "01.07.2026", weeklyHours: "38,5", monthlySalary: "2950,00", vacationDays: "28" });
    expect(plan(run!).rows[0]!.fields.every((f) => f.state === "pruefen")).toBe(true);
  });

  it("Mitgliedsbescheinigung mit nur dem Namen: Vorschlag statt Zuordnung; fremdes Schreiben bleibt offen", async () => {
    const e = createEmployee(store, erika(), meta);
    const m = await document("tk.pdf", await pdf(["Techniker Krankenkasse", "Mitgliedsbescheinigung", "Frau Erika Musterfrau ist seit dem 01.01.2026 bei uns versichert."]));
    expect(m).toMatchObject({ kind: "KRANKENKASSE", person: { employeeId: e.id, sure: false } });
    expect(m.doc).toMatchObject({ employeeId: null, insurerId: "kk-1" });
    const x = await document("brief.pdf", await pdf(["Einladung zum Sommerfest", "Wir laden herzlich ein."]));
    expect(x).toMatchObject({ kind: "SONSTIGES", run: null, person: null });
  });

  it("erkennt Dokumentarten und Gültigkeitsangaben", () => {
    const cases: [string, string][] = [["Ausdruck der elektronischen Lohnsteuerabzugsmerkmale (ELStAM)", "STEUER"], ["Sozialversicherungsausweis", "SV"], ["Personalfragebogen", "FRAGEBOGEN"], ["Änderung Ihrer Vergütung", "GEHALT"], ["Anstellungsvertrag", "ARBEITSVERTRAG"], ["Rechnung", "SONSTIGES"]];
    for (const [text, kind] of cases) expect([text, classifyDocument(text, "scan.pdf")]).toEqual([text, kind]);
    expect(classifyDocument("", "Arbeitsvertrag_Meier.pdf")).toBe("ARBEITSVERTRAG");
    expect(findValidFrom("Der neue Zusatzbeitrag gilt ab dem 01.01.2027.")).toBe("2027-01-01");
    expect(findValidFrom("geboren am 01.01.1990")).toBeNull();
    expect(documentText({ pages: [], ocrUsed: false, notes: [] })).toBe("");
  });
});
