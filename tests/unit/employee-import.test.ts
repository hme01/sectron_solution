import { describe, expect, it } from "vitest";
import { decodeCsv, parseCsvText, toCsv } from "@/lib/import/csv";
import {
  applyEmployeeImport, employeeCsvTemplate, employeesToCsv, matchColumn, parseGermanDate, parseGermanNumber, planEmployeeImport,
  type ImportContext,
} from "@/lib/import/employee-csv";
import { newEmployeeDefaults, validateEmployeeMasterData, type InsurerData, type StoredEmployee } from "@/lib/import/employee-master";

const enc = (s: string) => new TextEncoder().encode(s);
const insurers: InsurerData[] = [
  { id: "kk-tk", name: "Techniker Krankenkasse", betriebsnummer: "15027365", additionalRate: 2.45, u1Rate: 1.5, u2Rate: 0.24 },
  { id: "kk-bkk", name: "Muster-BKK Hessen", additionalRate: 2.9, u1Rate: 1.6, u2Rate: 0.22 },
];
const ctx = (employees: StoredEmployee[] = []): ImportContext => ({ employees, insurers, defaultFederalState: "HE", carryOverYear: 2026, today: new Date("2026-12-22") });

const HEAD = "Personalnummer;Anrede;Vorname;Nachname;Geburtsdatum;PLZ;Eintritt;Beschäftigungsart;Monatsgehalt;Stundenlohn;Wochenstunden;Steuer-ID;Steuerklasse;Konfession;SV-Nummer;Krankenkasse;IBAN";

describe("CSV lesen", () => {
  it("erkennt UTF-8 mit BOM und Windows-1252 (ANSI aus Excel)", () => {
    expect(decodeCsv(new Uint8Array([0xef, 0xbb, 0xbf, ...enc("Müller")]))).toEqual({ text: "Müller", encoding: "utf-8" });
    expect(decodeCsv(new Uint8Array([0x4d, 0xfc, 0x6c, 0x6c, 0x65, 0x72]))).toEqual({ text: "Müller", encoding: "windows-1252" });
    expect(() => decodeCsv(new Uint8Array([0xff, 0xfe, 0x41, 0x00]))).toThrow(/UTF-16/);
  });

  it("zerlegt Semikolon-, Komma- und Tab-Dateien inkl. Anführungszeichen und Zeilenumbrüchen", () => {
    const a = parseCsvText('Name;Ort\r\n"Meier; Max";"Bad ""Homburg""\nvor der Höhe"\r\n\r\nSchulz;Kassel\r\n');
    expect(a.delimiter).toBe(";");
    expect(a.header).toEqual(["Name", "Ort"]);
    expect(a.rows).toEqual([
      { line: 2, cells: ["Meier; Max", 'Bad "Homburg"\nvor der Höhe'] },
      { line: 5, cells: ["Schulz", "Kassel"] },
    ]);
    expect(parseCsvText("a,b\n1,2").delimiter).toBe(",");
    expect(parseCsvText("a\tb\n1\t2").rows[0]!.cells).toEqual(["1", "2"]);
    expect(parseCsvText("sep=,\na;b,c\n1;2,3").header).toEqual(["a;b", "c"]);
    expect(() => parseCsvText('a;b\n"offen;1')).toThrow(/Anführungszeichen/);
  });

  it("schreibt Excel-taugliches CSV (BOM, Semikolon, Maskierung)", () => {
    expect(toCsv([["a", "b;c"], ['x"y', null]])).toBe('\uFEFFa;"b;c"\r\n"x""y";\r\n');
  });
});

describe("Werte in deutscher Schreibweise", () => {
  it("liest Zahlen", () => {
    expect(parseGermanNumber("4.200,00")).toBe(4200);
    expect(parseGermanNumber("4200,5")).toBe(4200.5);
    expect(parseGermanNumber("38.5")).toBe(38.5);
    expect(parseGermanNumber("0.954")).toBe(0.954);
    expect(parseGermanNumber("1.500")).toBe(1500);
    expect(parseGermanNumber("2,9 %")).toBe(2.9);
    expect(parseGermanNumber("3.500,00 €")).toBe(3500);
    expect(parseGermanNumber("1,234.56")).toBeNaN();
    expect(parseGermanNumber("")).toBeUndefined();
  });

  it("liest Datumswerte und lehnt Mehrdeutiges ab", () => {
    expect(parseGermanDate("15.04.1985")).toEqual({ ok: true, value: "1985-04-15", note: undefined });
    expect(parseGermanDate("5.6.98", new Date("2026-12-22"))).toMatchObject({ ok: true, value: "1998-06-05" });
    expect(parseGermanDate("1.3.26", new Date("2026-12-22"))).toMatchObject({ ok: true, value: "2026-03-01" });
    expect(parseGermanDate("2026-03-01 00:00")).toMatchObject({ ok: true, value: "2026-03-01" });
    expect(parseGermanDate("31.02.2026").ok).toBe(false);
    expect(parseGermanDate("03/04/2026").ok).toBe(false);
  });

  it("ordnet übliche Spaltenbezeichnungen zu", () => {
    for (const [h, id] of [["Pers.-Nr.", "personnelNumber"], ["Steuer-IdNr", "taxId"], ["Versicherungsnummer", "svNumber"], ["Bruttogehalt (€)", "monthlySalary"],
      ["Zusatzbeitrag in %", "insurerRate"], ["Geburtsdatum*", "birthDate"], ["STRASSE", "street"], ["Kinder < 25", "childrenUnder25"], ["StKl", "taxClass"]] as const) {
      expect(matchColumn(h)?.id, h).toBe(id);
    }
    expect(matchColumn("Lieblingsfarbe")).toBeUndefined();
  });
});

describe("Mitarbeiter-Import", () => {
  const file = [
    HEAD,
    "1001;Herr;Jan;Becker;03.05.1988;65929;01.01.2026;Vollzeit;4.200,00;;40;86095742719;1;rk;12030588B013;Techniker Krankenkasse;DE89 3704 0044 0532 0130 00",
    "1002;Frau;Lena;Schmidt;11.11.2001;1067;01.03.2026;Minijob;;15,04;8;;;;;;",
    ";Herr;Paul;Wagner;20.02.1975;65812;01.02.2026;Teilzeit;;18,50;20;;3;evangelisch;;TK;",
  ].join("\r\n");

  it("legt mehrere Mitarbeiter mit passenden Stammdaten an", () => {
    const plan = planEmployeeImport(enc(file), ctx());
    expect(plan.fileErrors).toEqual([]);
    expect(plan.rows.map((r) => [r.action, r.errors])).toEqual([["new", []], ["new", []], ["new", []]]);
    const res = applyEmployeeImport(plan, { employees: [], insurers }, { makeId: (p) => `${p}-${Math.random()}` });
    expect(res.created).toBe(3);
    const [becker, schmidt, wagner] = res.employees;
    expect(becker).toMatchObject({
      personnelNumber: "1001", salutation: "Herr", birthDate: "1988-05-03", entryDate: "2026-01-01",
      employment: { employmentType: "VOLLZEIT", payType: "SALARY", monthlySalary: 4200, weeklyHours: 40 },
      tax: { taxId: "86095742719", taxClass: 1, denomination: "rk", federalState: "HE", minijobFlatTax: false },
      sv: { svNumber: "12030588B013", insurerId: "kk-tk", kvKey: "1", rvKey: "1", avKey: "1", pvKey: "1", personGroup: "101" },
      bank: { iban: "DE89370400440532013000" },
    });
    // Minijob: Schlüssel 6100, Personengruppe 109, Pauschsteuer 2 %, Stundenlohn, PLZ mit führender Null
    expect(schmidt).toMatchObject({
      zip: "01067",
      employment: { employmentType: "MINIJOB", payType: "HOURLY", hourlyWage: 15.04 },
      tax: { minijobFlatTax: true }, sv: { kvKey: "6", rvKey: "1", avKey: "0", pvKey: "0", personGroup: "109", insurerId: null },
    });
    // ohne Personalnummer: nächste freie Nummer; „TK“ eindeutig als Techniker Krankenkasse erkannt
    expect(wagner).toMatchObject({ personnelNumber: "1003", employment: { payType: "HOURLY", hourlyWage: 18.5 }, tax: { taxClass: 3, denomination: "ev" }, sv: { insurerId: "kk-tk" } });
    expect(plan.rows[2]!.warnings.join(" ")).toMatch(/Personalnummer 1003 wird automatisch vergeben.*als »Techniker Krankenkasse« erkannt/);
    for (const e of res.employees) expect(validateEmployeeMasterData(e, res.employees.filter((o) => o.id !== e.id))).toEqual([]);
  });

  it("übernimmt fehlerhafte Zeilen nicht und nennt die Gründe", () => {
    const plan = planEmployeeImport(enc([
      HEAD,
      "2001;Herr;A;Fehler;01.01.1990;65929;01.01.2026;Vollzeit;3000;;40;12345678901;;;;Techniker Krankenkasse;DE00123",
      "2002;Frau;B;Kasse;01.01.1990;65929;01.01.2026;Vollzeit;3000;;40;;1;;;Unbekannte BKK;",
      "2001;Frau;C;Doppelt;01.01.1990;65929;01.01.2026;Vollzeit;3000;;40;;1;;;Techniker Krankenkasse;",
      "2004;Herr;D;Datum;31.02.1990;65929;01.01.2026;Vollzeit;3000;;40;;1;;;Techniker Krankenkasse;",
    ].join("\n")), ctx());
    const [a, b, c, d] = plan.rows;
    expect(a!.action).toBe("error");
    expect(a!.errors).toEqual(expect.arrayContaining([expect.stringMatching(/Steuerklasse fehlt/), expect.stringMatching(/Steuer-ID ist ungültig/), expect.stringMatching(/IBAN ist ungültig/)]));
    expect(b!.errors.join()).toMatch(/Krankenkasse »Unbekannte BKK« ist nicht angelegt/);
    expect(c!.errors.join()).toMatch(/Personalnummer 2001 kommt bereits in Zeile 2 vor/);
    expect(d!.errors.join()).toMatch(/Geburtsdatum: »31\.02\.1990« ist kein gültiges Kalenderdatum/);
    // kein Folgefehler „Geburtsdatum fehlt“ zur unlesbaren Zelle
    expect(d!.errors.filter((m) => m.includes("Geburtsdatum"))).toHaveLength(1);
    expect(plan.counts).toEqual({ new: 0, update: 0, unchanged: 0, error: 4 });
  });

  it("aktualisiert vorhandene Personalakten nur mit gefüllten Zellen und zeigt die Änderungen", () => {
    const first = applyEmployeeImport(planEmployeeImport(enc(file), ctx()), { employees: [], insurers }, { makeId: (p) => `${p}-${Math.random().toString(36).slice(2)}` });
    const plan = planEmployeeImport(enc("Pers.-Nr.;Bruttogehalt;Steuerklasse;IBAN\n1001;4.400,00;;\n1002;;;\n"), ctx(first.employees));
    expect(plan.rows.map((r) => r.action)).toEqual(["update", "unchanged"]);
    expect(plan.rows[0]!.changes).toEqual(["Monatsgehalt: 4200 → 4400"]);
    const res = applyEmployeeImport(plan, { employees: first.employees, insurers }, { makeId: () => "x" });
    expect(res.updated).toBe(1);
    const becker = res.employees.find((e) => e.personnelNumber === "1001")!;
    expect(becker.employment.monthlySalary).toBe(4400);
    expect(becker.bank.iban).toBe("DE89370400440532013000"); // leere Zelle = unverändert
    expect(becker.id).toBe(first.employees[0]!.id);
  });

  it("erkennt Personalakten ohne Personalnummer über Steuer-ID bzw. Name und Geburtsdatum", () => {
    const first = applyEmployeeImport(planEmployeeImport(enc(file), ctx()), { employees: [], insurers }, { makeId: (p) => `${p}-${Math.random().toString(36).slice(2)}` });
    const plan = planEmployeeImport(enc("Steuer-ID;Vorname;Nachname;Geburtsdatum;Wochenstunden\n86095742719;;;;38,5\n;Lena;Schmidt;11.11.2001;10\n"), ctx(first.employees));
    expect(plan.rows.map((r) => [r.action, r.label])).toEqual([["update", "Becker, Jan (1001)"], ["update", "Schmidt, Lena (1002)"]]);
    expect(plan.rows[0]!.changes).toEqual(["Wochenstunden: 40 → 38,5"]);
  });

  it("legt eine fehlende Krankenkasse einmal an, wenn der Zusatzbeitrag mitgeliefert wird", () => {
    const plan = planEmployeeImport(enc([
      "Vorname;Nachname;Geburtsdatum;Eintritt;Monatsgehalt;Steuerklasse;Konfession;Krankenkasse;Zusatzbeitrag;Umlage U1;Umlage U2",
      "Eva;Neu;01.01.1990;01.01.2026;3000;1;keine;Neue BKK;2,5;1,1;0,2",
      "Tom;Neu;02.02.1992;01.01.2026;3100;4;keine;Neue BKK;2,5;1,1;0,2",
    ].join("\n")), ctx());
    expect(plan.rows.map((r) => r.action)).toEqual(["new", "new"]);
    expect(plan.newInsurers).toHaveLength(1);
    const res = applyEmployeeImport(plan, { employees: [], insurers }, { makeId: (p) => (p === "kk" ? "kk-neu" : `ma-${Math.random()}`) });
    expect(res.createdInsurers).toEqual(["Neue BKK"]);
    expect(res.insurers.find((i) => i.id === "kk-neu")).toMatchObject({ name: "Neue BKK", additionalRate: 2.5, u1Rate: 1.1, u2Rate: 0.2 });
    expect(res.employees.every((e) => e.sv.insurerId === "kk-neu")).toBe(true);
  });

  it("wendet Excel-Korrekturen an und warnt bei Unstimmigkeiten", () => {
    const plan = planEmployeeImport(enc([
      "Vorname;Nachname;Geburtsdatum;Eintritt;Stundenlohn;Beitragsgruppe;Personengruppe;Steuerklasse;SV-Nummer;Steuer-ID",
      "Ida;Test;03.05.1988;01.01.2026;20;110;106;1;12150485M004;8,61E+10",
    ].join("\n")), ctx());
    const r = plan.rows[0]!;
    expect(r.errors.join()).toMatch(/von Excel als Zahl gekürzt/);
    expect(r.warnings.join()).toMatch(/führende Null ergänzt \(0110\)/);
    expect(r.warnings.join()).toMatch(/Geburtsdatum in der Versicherungsnummer \(15\.04\.85\) passt nicht/);
  });

  it("übernimmt die Beispielzeilen der Vorlage nicht", () => {
    const plan = planEmployeeImport(enc(employeeCsvTemplate()), ctx());
    expect(plan.ignoredColumns).toEqual([]);
    expect(plan.rows).toHaveLength(2);
    for (const r of plan.rows) expect(r.errors).toContain("Beispielzeile aus der Vorlage – bitte durch echte Daten ersetzen oder löschen.");
  });

  it("liest den eigenen Export unverändert wieder ein", () => {
    const first = applyEmployeeImport(planEmployeeImport(enc(file), ctx()), { employees: [], insurers }, { makeId: (p) => `${p}-${Math.random().toString(36).slice(2)}` });
    const csv = employeesToCsv(first.employees, insurers, { carryOverYear: 2026 });
    const again = planEmployeeImport(enc(csv), ctx(first.employees));
    expect(again.ignoredColumns).toEqual([]);
    expect(again.rows.map((r) => [r.action, r.errors, r.changes])).toEqual(first.employees.map(() => ["unchanged", [], []]));
  });

  it("meldet Dateien ohne erkennbare Spalten", () => {
    const plan = planEmployeeImport(enc("Farbe;Größe\nrot;M\n"), ctx());
    expect(plan.fileErrors.join()).toMatch(/Keine Spalte zur Erkennung/);
    expect(() => applyEmployeeImport(plan, { employees: [], insurers }, { makeId: () => "x" })).toThrow();
  });

  it("prüft Personalakten wie das Formular", () => {
    const e = newEmployeeDefaults({ personnelNumber: "1", federalState: "HE" });
    expect(validateEmployeeMasterData(e).map((x) => x.field)).toEqual(expect.arrayContaining(["firstName", "lastName", "birthDate", "entryDate", "employment.monthlySalary", "sv.insurerId"]));
  });
});
