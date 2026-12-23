/** Datenverwaltung der Artefakt-App: Migration, Stände mit Gültigkeit, Verlauf, Papierkorb, Urlaub, Suche, Sicherung. */
import { beforeEach, describe, expect, it } from "vitest";
import { saveAbsence, vacationAccount, absenceDaysInMonth } from "@/lib/records/absences";
import { createPackage, mergeBackup, previewRestore, readPackage, isSafePath } from "@/lib/records/package";
import { addDocument, assignDocument, createEmployee, employeeGaps, employeeProblems, fieldSource, historyOf, saveInsurer, setArchived, updateEmployee } from "@/lib/records/changes";
import { emptyStore, newId, parseStore, payslipNumber, payslipPerson, type ChangeMeta, type DocumentEntry, type Employee, type Payslip, type Store } from "@/lib/records/model";
import { openTasks, searchStore } from "@/lib/records/overview";
import { calculate, defaultTime } from "../../artifact/lib/payroll";
import { isStale, vacationSummary } from "@/lib/records/snapshot";
import { asOf, blockPeriods, defaultValidFrom, masterOnly, refreshCurrent } from "@/lib/records/periods";
import { deleteDocuments, deleteEmployees, deleteInsurers, deletePayslips, purgeTrash, restoreTrash } from "@/lib/records/trash";
import { newEmployeeDefaults } from "@/lib/import/employee-master";
import { svNumber, taxId } from "../helpers/import-data";

const TODAY = "2026-05-15";
const meta: ChangeMeta = { user: "test", source: "MANUELL", today: TODAY };
let store: Store;

function person(o: Partial<Employee> = {}): Omit<Employee, "id"> {
  const base = newEmployeeDefaults({ personnelNumber: "1001", federalState: "HE", insurerId: store.insurers[0]!.id });
  return {
    ...base, firstName: "Erika", lastName: "Musterfrau", birthDate: "1990-04-15", entryDate: "2024-01-01", street: "Musterweg 1", zip: "65929", city: "Frankfurt",
    employment: { ...base.employment, monthlySalary: 3500 }, tax: { ...base.tax, taxId: "86095742719" }, sv: { ...base.sv, svNumber: svNumber("15.04.1990", "M") },
    bank: { iban: "DE89370400440532013000" }, ...o,
  };
}
function settle(e: Employee, year: number, month: number, vacationDays = 0): Payslip {
  const p = calculate(store, { id: newId("ab"), employeeId: e.id, year, month, version: 1, status: "ENTWURF", input: { time: { ...defaultTime(), vacationDays }, manualItems: [] } });
  const done: Payslip = { ...p, status: "ABGESCHLOSSEN", finalizedAt: new Date().toISOString(), pdfFile: `${year}-${month}.pdf` };
  store.payslips.push(done);
  done.vacation = vacationSummary(store, done);
  return done;
}
const doc = (o: Partial<DocumentEntry> = {}): DocumentEntry => ({ id: newId("dok"), name: "Vertrag.pdf", file: `Dokumente/${newId("d")}.pdf`, mime: "application/pdf", size: 1000, sha256: newId("h"), kind: "ARBEITSVERTRAG", employeeId: null, insurerId: null, importId: null, uploadedAt: "2026-05-01T10:00:00Z", user: "test", ...o });

beforeEach(() => {
  store = emptyStore();
  store.company = { name: "Muster GmbH", federalState: "HE", u1Participation: true };
  store.insurers.push({ id: "kk-1", name: "Techniker Krankenkasse", betriebsnummer: "15027365", additionalRate: 2.45, u1Rate: 1.5, u2Rate: 0.24 });
});

describe("Datei Version 1 → 2", () => {
  it("übernimmt alte Bestände unverändert und lehnt neuere ab", () => {
    const old = { format: "sectron-lohn-artefakt", formatVersion: 1, savedAt: null, company: store.company, logos: {}, insurers: store.insurers, employees: [{ ...person(), id: "ma-1" }], payslips: [], template: null };
    const s = parseStore(JSON.parse(JSON.stringify(old)));
    expect(s.formatVersion).toBe(2);
    expect(s.employees[0]).toMatchObject({ id: "ma-1", lastName: "Musterfrau", employment: { monthlySalary: 3500 } });
    expect([s.documents, s.imports, s.history, s.trash, s.absences]).toEqual([[], [], [], [], []]);
    expect(() => parseStore({ ...old, formatVersion: 3 })).toThrow(/neueren Version/);
    expect(() => parseStore({ foo: 1 })).toThrow(/keine Datensicherung/);
  });
});

describe("Stammdatenänderung und Abrechnungen", () => {
  it("Gehaltserhöhung gilt ab Datum; abgeschlossene Abrechnung bleibt, künftige nutzt den neuen Stand", () => {
    const e = createEmployee(store, person(), meta);
    const april = settle(e, 2026, 4);
    const before = JSON.stringify(april);
    expect(defaultValidFrom(store, e.id)).toBe("2026-05-01");
    const next = structuredClone(masterOnly(e));
    next.employment.monthlySalary = 3800;
    const diffs = updateEmployee(store, e.id, next, meta, { validFrom: "2026-06-01" });
    expect(diffs).toEqual([{ id: "monthlySalary", header: "Monatsgehalt", from: "3500", to: "3800" }]);
    expect(JSON.stringify(april)).toBe(before);
    expect(e.employment.monthlySalary).toBe(3500); // am 15.05. gilt noch der alte Stand
    const gross = (m: number) => calculate(store, { id: "x", employeeId: e.id, year: 2026, month: m, version: 1, status: "ENTWURF", input: { time: defaultTime(), manualItems: [] } }).result!.totals.grossTotal;
    expect([gross(5), gross(6)]).toEqual([3500, 3800]);
    refreshCurrent(e, "2026-06-01");
    expect(e.employment.monthlySalary).toBe(3800);
    expect(blockPeriods(e, "employment").map((p) => p.validFrom)).toEqual(["2024-01-01", "2026-06-01"]);
    expect(historyOf(store, "employee", e.id)[0]).toMatchObject({ field: "monthlySalary", from: "3500", to: "3800", validFrom: "2026-06-01", source: "MANUELL", user: "test" });
  });

  it("Korrektur ohne Datum ändert den heute gültigen, nicht einen früheren Stand", () => {
    const e = createEmployee(store, person(), meta);
    const raise = structuredClone(masterOnly(e));
    raise.employment.monthlySalary = 3800;
    updateEmployee(store, e.id, raise, meta, { validFrom: "2026-02-01" });
    const fix = structuredClone(masterOnly(e));
    fix.employment.monthlySalary = 3900;
    updateEmployee(store, e.id, fix, meta);
    expect(blockPeriods(e, "employment").map((p) => (p.value as Employee["employment"]).monthlySalary)).toEqual([3500, 3900]);
    expect(asOf(e, "2026-01-31").employment.monthlySalary).toBe(3500);
  });

  it("Entwurf wird nach Stammdatenänderung als veraltet erkannt", () => {
    const e = createEmployee(store, person(), meta);
    const draft = calculate(store, { id: "d", employeeId: e.id, year: 2026, month: 5, version: 1, status: "ENTWURF", input: { time: defaultTime(), manualItems: [] } });
    expect(isStale(store, draft)).toBe(false);
    const next = structuredClone(masterOnly(e));
    next.tax.taxClass = 3;
    updateEmployee(store, e.id, next, meta);
    expect(isStale(store, draft)).toBe(true);
  });

  it("Personalakte mit nur einem Namen ist möglich, aber noch nicht abrechenbar", () => {
    const base = newEmployeeDefaults({ personnelNumber: "7", federalState: "HE" });
    const e = createEmployee(store, { ...base, firstName: "Kim", lastName: "Neu", employment: { ...base.employment, employmentType: "" }, tax: { ...base.tax, taxClass: 0, denomination: "" } }, meta);
    expect(employeeGaps(store, e).filter((g) => g.level === "ABRECHNUNG").map((g) => g.label)).toEqual(["Geburtsdatum", "Eintrittsdatum", "Beschäftigungsart", "Monatsgehalt oder Stundenlohn", "Steuerklasse", "Konfession (auch „keine“)", "Krankenkasse"]);
    expect(() => calculate(store, { id: "d", employeeId: e.id, year: 2026, month: 5, version: 1, status: "ENTWURF", input: { time: defaultTime(), manualItems: [] } })).toThrow(/Noch nicht abrechenbar/);
    expect(openTasks(store).map((t) => t.kind)).toEqual(expect.arrayContaining(["PAYROLL", "INSURER", "BANK"]));
  });

  it("lehnt falsche Angaben und doppelte Kennzeichen ab", () => {
    const e = createEmployee(store, person(), meta);
    expect(() => createEmployee(store, person({ firstName: "Anna" }), meta)).toThrow(/Personalnummer 1001 ist bereits vergeben/);
    const bad = structuredClone(masterOnly(e));
    bad.bank.iban = "DE00";
    expect(() => updateEmployee(store, e.id, bad, meta)).toThrow(/IBAN ist ungültig/);
    expect(e.bank.iban).toBe("DE89370400440532013000");
    store.employees.push({ ...structuredClone(e), id: "ma-2", personnelNumber: "1002" });
    expect(employeeProblems(store, e).map((f) => f.message).join(" ")).toMatch(/Steuer-ID ist bereits.*Mögliche Dublette/);
  });

  it("nennt die Quelle eines Feldes", () => {
    const e = createEmployee(store, person(), meta);
    const next = structuredClone(masterOnly(e));
    next.phone = "069 123";
    updateEmployee(store, e.id, next, { ...meta, source: "IMPORT", importId: "imp-1" });
    expect(fieldSource(store, e.id, "phone")).toMatchObject({ source: "IMPORT", importId: "imp-1" });
    expect(fieldSource(store, e.id, "city")).toMatchObject({ field: "*", source: "MANUELL" });
  });
});

describe("Papierkorb", () => {
  it("Mitarbeiter löschen: Abrechnung bleibt im Archiv, alles andere ist weg und kommt vollständig zurück", () => {
    const e = createEmployee(store, person(), meta);
    const april = settle(e, 2026, 4, 3);
    store.payslips.push({ id: "entwurf", employeeId: e.id, year: 2026, month: 5, version: 1, status: "ENTWURF", input: { time: defaultTime(), manualItems: [] } });
    addDocument(store, doc({ employeeId: e.id }), meta);
    saveAbsence(store, { id: "", employeeId: e.id, type: "URLAUB", from: "2026-05-04", to: "2026-05-08", days: 5 }, meta);
    const snapshot = JSON.stringify(april);
    const [item] = deleteEmployees(store, [e.id], meta);
    expect([store.employees, store.documents, store.absences]).toEqual([[], [], []]);
    expect(store.payslips).toHaveLength(1);
    expect(JSON.stringify(store.payslips[0])).toBe(snapshot);
    expect(payslipPerson(store, april)).toEqual({ name: "Musterfrau, Erika", personnelNumber: "1001", exists: false });
    expect(vacationSummary(store, april)).toMatchObject({ entitlement: 30, taken: 3 });
    expect(openTasks(store)).toEqual([]);

    expect(restoreTrash(store, [item!.id], meta)).toEqual([]);
    expect([store.employees.length, store.payslips.length, store.documents.length, store.absences.length, store.trash.length]).toEqual([1, 2, 1, 1, 0]);
  });

  it("vergibt beim Wiederherstellen eine neue Nummer, wenn die alte vergeben ist", () => {
    const e = createEmployee(store, person(), meta);
    const [item] = deleteEmployees(store, [e.id], meta);
    createEmployee(store, person({ firstName: "Anna", tax: { ...e.tax, taxId: "" }, sv: { ...e.sv, svNumber: "" } }), meta);
    expect(restoreTrash(store, [item!.id], meta)[0]).toMatch(/neue Nummer 1002/);
  });

  it("Endgültig löschen entfernt Verlauf und Dateien, aufbewahrungspflichtige Abrechnungen bleiben", () => {
    const e = createEmployee(store, person(), meta);
    settle(e, 2026, 4);
    const d = doc({ employeeId: e.id });
    addDocument(store, d, meta);
    const [item] = deleteEmployees(store, [e.id], meta);
    expect(purgeTrash(store, [item!.id])).toEqual([d.file]);
    expect(store.history.filter((h) => h.employeeId === e.id)).toEqual([]);
    expect(store.payslips).toHaveLength(1);
    // dieselbe Person neu angelegt → Abrechnungen sind wieder verknüpft
    expect(createEmployee(store, person(), meta).id).toBe(e.id);
  });

  it("nach Ablauf der Aufbewahrungsfrist werden auch die Abrechnungen endgültig gelöscht", () => {
    const e = createEmployee(store, person({ exitDate: "2026-04-30" }), meta);
    const p = settle(e, 2026, 4);
    p.year = 2010;
    e.entryDate = "2008-01-01";
    e.exitDate = "2010-04-30";
    const [item] = deleteEmployees(store, [e.id], meta);
    expect(purgeTrash(store, [item!.id])).toEqual(["Abrechnungen/2010/2026-4.pdf"]);
    expect(store.payslips).toEqual([]);
  });

  it("abgeschlossene Abrechnungen lassen sich nicht löschen, Entwürfe schon", () => {
    const e = createEmployee(store, person(), meta);
    const p = settle(e, 2026, 4);
    expect(() => deletePayslips(store, [p.id], meta)).toThrow(/aufbewahrungspflichtig/);
  });

  it("Krankenkasse löschen löst die Zuordnung und stellt sie wieder her", () => {
    const e = createEmployee(store, person(), meta);
    const [item] = deleteInsurers(store, ["kk-1"], meta);
    expect(e.sv.insurerId).toBeNull();
    restoreTrash(store, [item!.id], meta);
    expect(e.sv.insurerId).toBe("kk-1");
  });

  it("Dokument kommt ohne Zuordnung zurück, wenn die Akte inzwischen fehlt", () => {
    const e = createEmployee(store, person(), meta);
    const d = doc({ employeeId: e.id });
    addDocument(store, d, meta);
    const [t] = deleteDocuments(store, [d.id], meta);
    deleteEmployees(store, [e.id], meta);
    expect(restoreTrash(store, [t!.id], meta)[0]).toMatch(/keiner Personalakte zugeordnet/);
    expect(store.documents[0]!.employeeId).toBeNull();
  });
});

describe("Urlaub", () => {
  it("rechnet je Monat genau eine Quelle: Abrechnung oder Eintrag", () => {
    const e = createEmployee(store, person({ vacationCarryOver: { "2026": 2 } }), meta);
    saveAbsence(store, { id: "", employeeId: e.id, type: "URLAUB", from: "2026-04-27", to: "2026-05-05", days: 7 }, meta);
    settle(e, 2026, 4, 4);
    expect(vacationAccount(store, e, 2026)).toMatchObject({ entitlement: 30, carryOver: 2, taken: 7, planned: 3, remaining: 25 });
    const a = store.absences[0]!;
    expect(absenceDaysInMonth(a, 2026, 4) + absenceDaysInMonth(a, 2026, 5)).toBe(7);
    expect(() => saveAbsence(store, { id: "", employeeId: e.id, type: "KRANK", from: "2026-05-05", to: "2026-05-06", days: 2 }, meta)).toThrow(/Überschneidung mit Urlaub/);
  });
});

describe("Suche", () => {
  it("findet über Teilbegriffe, Kennzeichen, Dokument- und Abrechnungsnummer", () => {
    const e = createEmployee(store, person(), meta);
    const p = settle(e, 2026, 4);
    addDocument(store, doc({ name: "Arbeitsvertrag_2024.pdf", employeeId: e.id }), meta);
    const ids = (q: string) => searchStore(store, q).map((h) => `${h.type}:${h.id}`);
    expect(ids("muster eri")).toContain(`employee:${e.id}`);
    expect(ids(e.tax.taxId!.replace(/(\d{2})(\d{3})/, "$1 $2 "))).toEqual([`employee:${e.id}`]);
    expect(ids(e.sv.svNumber!.slice(0, 8))).toEqual([`employee:${e.id}`]);
    expect(ids("techniker")).toEqual(expect.arrayContaining([`employee:${e.id}`, "insurer:kk-1"]));
    expect(ids("vertrag 2024")).toHaveLength(1);
    expect(ids("april 2026")).toEqual([`payslip:${p.id}`]);
    expect(ids(payslipNumber(store, p))).toContain(`payslip:${p.id}`);
    expect(ids("x")).toEqual([]);
  });
});

describe("Sicherung", () => {
  it("Paket enthält Daten und Dateien und lässt sich vollständig zurücklesen", () => {
    const e = createEmployee(store, person(), meta);
    settle(e, 2026, 4);
    const zip = createPackage(store, { "Dokumente/a.pdf": new Uint8Array([1, 2, 3]), "../böse.txt": new Uint8Array([9]) });
    const back = readPackage(zip);
    expect(back.store).toEqual(JSON.parse(JSON.stringify(store)));
    expect(Object.keys(back.files)).toEqual(["Dokumente/a.pdf"]);
    expect([...back.files["Dokumente/a.pdf"]!]).toEqual([1, 2, 3]);
    expect(back.manifest).toMatchObject({ employees: 1, payslips: 1 });
    expect(isSafePath("Dokumente/../../x")).toBe(false);
    expect(isSafePath("Windows/system.ini")).toBe(false);
    expect(() => readPackage(new Uint8Array([0x50, 0x4b, 3, 4, 0, 0]))).toThrow(/beschädigt|kein Sicherungspaket/);
    // ältere einfache Sicherungsdatei
    expect(readPackage(new TextEncoder().encode(JSON.stringify(store))).store.employees).toHaveLength(1);
  });

  it("„Nur Fehlendes ergänzen“ verändert Vorhandenes nicht und legt niemanden doppelt an", () => {
    const e = createEmployee(store, person(), meta);
    const other = createEmployee(store, person({ firstName: "Jonas", lastName: "Beispiel", personnelNumber: "1002", tax: { ...e.tax, taxId: taxId("2345678901") }, sv: { ...e.sv, svNumber: "" } }), meta);
    settle(e, 2026, 4);
    const backup = parseStore(JSON.parse(JSON.stringify(store)));
    deleteEmployees(store, [other.id], meta);
    store.trash = [];
    const changed = structuredClone(masterOnly(e));
    changed.phone = "069 999";
    updateEmployee(store, e.id, changed, meta);
    const pre = previewRestore(store, backup);
    expect(pre.onlyBackup).toEqual(["Beispiel, Jonas (1002)"]);
    const r = mergeBackup(store, backup, meta);
    expect(r.added).toMatchObject({ Mitarbeiter: 1, Abrechnungen: 0 });
    expect(store.employees).toHaveLength(2);
    expect(store.employees.find((x) => x.id === e.id)!.phone).toBe("069 999");
    expect(mergeBackup(store, backup, meta).added.Mitarbeiter).toBe(0);
  });
});

describe("Dokumente, Archiv, Krankenkassen", () => {
  it("nicht zugeordnetes Dokument wird Aufgabe und verschwindet nach der Zuordnung", () => {
    const e = createEmployee(store, person(), meta);
    const d = doc();
    addDocument(store, d, meta);
    expect(openTasks(store).find((t) => t.kind === "DOCUMENT")?.items).toHaveLength(1);
    assignDocument(store, d.id, { employeeId: e.id, kind: "SV" }, meta);
    expect(openTasks(store).find((t) => t.kind === "DOCUMENT")).toBeUndefined();
    expect(historyOf(store, "employee", e.id).map((h) => h.header)).toEqual(expect.arrayContaining(["Zuordnung", "Dokumentart"]));
  });
  it("archivieren und reaktivieren", () => {
    const e = createEmployee(store, person(), meta);
    expect(setArchived(store, [e.id], true, meta)).toBe(1);
    expect(e.archived).toBe(true);
    expect(setArchived(store, [e.id], true, meta)).toBe(0);
    expect(setArchived(store, [e.id], false, meta)).toBe(1);
  });
  it("keine doppelte Krankenkasse", () => {
    expect(() => saveInsurer(store, { id: "", name: "techniker krankenkasse", additionalRate: 1, u1Rate: 1, u2Rate: 1 }, meta)).toThrow(/bereits angelegt/);
  });
});
