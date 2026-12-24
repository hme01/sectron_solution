/**
 * Zusammenspiel der Bereiche über die zentrale Mitarbeiterakte: Suche, Aufgaben, Export und
 * Wiedereinlesen, Sammelbearbeitung, Abwesenheiten, Sicherungspaket. Alle Personen sind erfunden.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { decryptString } from "@/lib/crypto";
import { ForbiddenError } from "@/lib/auth/guard";
import { readXlsx } from "@/lib/records/xlsx";
import { applyImport, getRun, importFile } from "@/server/services/imports";
import { bulkUpdate, createEmployee, getProfile, setArchived, updateEmployee } from "@/server/services/employees";
import { saveInsurer } from "@/server/services/insurers";
import { availableDatasets, payslipArchive, previewExport, runExport, systemExport, templateFile } from "@/server/services/export";
import { listEmployees, listHistory, listTasks, search } from "@/server/services/overview";
import { createSystemPackage, previewPackage, restorePackage } from "@/server/services/package";
import { calculatePayslip, checkPayslip, createCorrection, createDraft, finalizePayslip } from "@/server/services/payroll";
import { readDocument } from "@/server/services/documents";
import { deleteRecords, listTrash, purgeTrash, restoreTrash } from "@/server/services/trash";
import { saveAbsence, saveVacationYear } from "@/server/services/vacation";
import { vacationAccount } from "@/lib/records/absences";
import { fullReset } from "@/server/services/deletion";
import { createMinijobEmployee, createTestUser, TEST_PASSWORD } from "../helpers/fixtures";

type User = Awaited<ReturnType<typeof createTestUser>>;
let admin: User;
beforeAll(async () => { admin = await createTestUser("ADMIN"); });
const lock = async (id: string) => (await prisma.payslip.findUniqueOrThrow({ where: { id } })).lockVersion;
async function settle(employeeId: string, month: number, hours = 36) {
  const id = await createDraft(admin.user, employeeId, 2026, month, null);
  await calculatePayslip(admin.user, id, await lock(id), { time: { regularHours: hours }, manualItems: [] }, null);
  await checkPayslip(admin.user, id, await lock(id), true, null);
  await finalizePayslip(admin.user, id, await lock(id), null);
  return id;
}
const upload = async (name: string, data: Uint8Array) => (await importFile(admin.user, { name, data: Buffer.from(data) }, { force: true }, null)).runs.map((r) => r.id);
const all = { sets: ["employees"], scope: "alle" as const, employeeIds: [], from: "2026-01", to: "2026-12" };

describe("Neuer Mitarbeiter ist überall verfügbar", () => {
  it("nur der Name genügt; Lücken erscheinen als Aufgabe und verschwinden beim Ergänzen", async () => {
    const id = await createEmployee(admin.user, { firstName: "Nele", lastName: "Neuling" }, null);
    const { employee, gaps } = (await getProfile(admin.user, id))!;
    expect(employee.personnelNumber).toBeTruthy();
    expect(gaps.map((g) => g.label)).toEqual(expect.arrayContaining(["Geburtsdatum", "Krankenkasse", "IBAN"]));
    const tasks = async () => (await listTasks(admin.user)).filter((t) => t.items.some((i) => i.id === id)).map((t) => t.kind);
    expect(await tasks()).toEqual(expect.arrayContaining(["PAYROLL", "BANK", "INSURER"]));
    const row = async () => (await listEmployees(admin.user)).find((r) => r.id === id)!;
    expect(await row()).toMatchObject({ name: "Neuling, Nele", state: "aktiv", blocking: true });
    // ohne die nötigen Angaben wird nicht gerechnet
    await expect(createDraft(admin.user, id, 2026, 2, null)).rejects.toThrow(/fehlt das Eintrittsdatum/);
    await updateEmployee(admin.user, id, { entryDate: "2026-01-01" }, {}, null);
    const draft = await createDraft(admin.user, id, 2026, 2, null);
    await expect(calculatePayslip(admin.user, draft, await lock(draft), { time: {}, manualItems: [] }, null)).rejects.toThrow(/fehl/i);
    await updateEmployee(admin.user, id, { "bank.iban": "DE02120300000000202051" }, {}, null);
    expect(await tasks()).not.toContain("BANK");
  });

  it("Suche findet Name, Nummern, Kasse, Monat und führt zum Datensatz – nur mit Berechtigung", async () => {
    const kk = await saveInsurer(admin.user, null, { name: "Suchkasse Mitte", additionalRate: "2,2", u1Rate: "1,5", u2Rate: "0,3" }, null);
    const id = await createMinijobEmployee(admin.user, { firstName: "Sina", lastName: "Suchbar", personnelNumber: "SU-77", healthInsurerId: kk });
    const slip = await settle(id, 5);
    const { employee } = (await getProfile(admin.user, id))!;
    const found = async (q: string, user = admin) => (await search(user.user, q)).map((h) => h.id);
    for (const q of ["Suchb", "sina suchbar", "SU-77", employee.tax.taxId!, employee.sv.svNumber!, "Suchkasse"]) expect([q, await found(q)]).toEqual([q, expect.arrayContaining([id])]);
    expect(await found("Suchbar Mai 2026")).toContain(slip);
    expect(await found("Suchkasse")).toContain(kk);
    const hr = await createTestUser("HR");
    expect(await found("Suchbar", hr)).toEqual([id]);
    expect(await found(employee.tax.taxId!, hr)).toEqual([]);
  });

  it("Stammdatenänderung wirkt auf künftige Abrechnungen, abgeschlossene bleiben unverändert", async () => {
    const id = await createMinijobEmployee(admin.user, { lastName: "Wandel" }), slip = await settle(id, 3);
    const before = await prisma.payslip.findUniqueOrThrow({ where: { id: slip } });
    expect((await getProfile(admin.user, id))!.defaultValidFrom >= "2026-04-01").toBe(true); // März ist abgerechnet
    // auch ein früheres Datum ändert die abgeschlossene Abrechnung nicht, es gibt nur einen Hinweis
    const { settled } = await updateEmployee(admin.user, id, { "employment.hourlyWage": "16", street: "Neuer Weg 2", "bank.iban": "DE89370400440532013000" }, { validFrom: "2026-01-01" }, null);
    expect(settled).toBeTruthy();
    expect(await prisma.payslip.findUniqueOrThrow({ where: { id: slip } })).toEqual(before);
    const next = await prisma.payslip.findUniqueOrThrow({ where: { id: await settle(id, 4, 10) } });
    expect(Number(next.grossTotal)).toBe(160);
    expect((next.masterDataSnapshot as { employee: { street: string } }).employee.street).toBe("Neuer Weg 2");
    const history = await listHistory(admin.user, { employeeId: id });
    expect(history.find((h) => h.field.endsWith("hourlyWage"))).toMatchObject({ from: expect.stringContaining("15,04"), to: expect.stringContaining("16"), user: admin.user.displayName, origin: expect.any(String) });
    const hr = await createTestUser("HR");
    expect((await listHistory(hr.user, { employeeId: id })).some((h) => /hourlyWage|iban/.test(h.field))).toBe(false);
  });
});

describe("Sammelbearbeitung und Abwesenheiten", () => {
  it("mehrere Mitarbeiter ändern, archivieren, reaktivieren", async () => {
    const ids = [await createMinijobEmployee(admin.user, { lastName: "Gruppe" }), await createMinijobEmployee(admin.user, { lastName: "Gruppe" })];
    await bulkUpdate(admin.user, ids, "department", "Lager", "", null);
    expect(await prisma.employee.count({ where: { id: { in: ids }, department: "Lager" } })).toBe(2);
    await setArchived(admin.user, ids, true, null);
    expect((await listEmployees(admin.user)).filter((r) => ids.includes(r.id)).map((r) => r.state)).toEqual(["archiviert", "archiviert"]);
    await setArchived(admin.user, ids, false, null);
    expect(await prisma.employee.count({ where: { id: { in: ids }, status: "ACTIVE" } })).toBe(2);
    const ro = await createTestUser("READONLY");
    await expect(bulkUpdate(ro.user, ids, "department", "X", "", null)).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("Urlaub steht im Konto, in der Akte und als Vorschlag in der Abrechnung; Gelöschtes kommt zurück", async () => {
    const id = await createMinijobEmployee(admin.user, { lastName: "Urlauber", entryDate: "2026-01-01" });
    await saveVacationYear(admin.user, id, 2026, { entitlementDays: "", carryOverDays: "2" }, null);
    const { id: absence } = await saveAbsence(admin.user, { employeeId: id, type: "URLAUB", from: "2026-04-06", to: "2026-04-10", days: "4" }, null);
    await saveAbsence(admin.user, { employeeId: id, type: "KRANK", from: "2026-04-20", to: "2026-04-21" }, null);
    await expect(saveAbsence(admin.user, { employeeId: id, type: "URLAUB", from: "2026-04-10", to: "2026-04-11" }, null)).rejects.toThrow();
    const account = async () => { const { store, employee } = (await getProfile(admin.user, id))!; return vacationAccount(store, employee, 2026); };
    expect(await account()).toMatchObject({ entitlement: 8, carryOver: 2, taken: 4 });
    const draft = await prisma.payslip.findUniqueOrThrow({ where: { id: await createDraft(admin.user, id, 2026, 4, null) } });
    expect((draft.input as { time: Record<string, number> }).time).toMatchObject({ vacationDays: 4, sickDays: 2 });
    await deleteRecords(admin.user, "absence", [absence], null);
    expect((await account()).taken).toBe(0);
    await restoreTrash(admin.user, (await listTrash(admin.user)).filter((t) => t.type === "absence").map((t) => t.id), null);
    expect((await account()).taken).toBe(4);
  });
});

describe("Datenexport", () => {
  it("Vorschau, Auswahl und Formate", async () => {
    const id = await createMinijobEmployee(admin.user, { lastName: "Export", firstName: "=Ella" });
    await settle(id, 3);
    const request = { ...all, scope: "auswahl" as const, employeeIds: [id], columns: { employees: ["personnelNumber", "lastName", "iban"] } };
    const p = await previewExport(admin.user, request, "employees");
    expect(p).toMatchObject({ total: 1, picked: ["personnelNumber", "lastName", "iban"] });
    expect(p.rows[0]![1]).toBe("Export");
    expect(p.columns.length).toBeGreaterThan(30);
    const csv = Buffer.from((await runExport(admin.user, { ...request, columns: {}, format: "CSV" }, null)).data).toString("utf8");
    expect(csv).toContain("'=Ella"); // Formeln werden entschärft
    const keys = availableDatasets(admin.user).map((d) => d.key);
    expect(keys).toHaveLength(14);
    for (const format of ["XLSX", "PDF", "CSV"] as const) {
      const f = await runExport(admin.user, { ...all, sets: keys, format }, null);
      expect(Buffer.from(f.data).subarray(0, 4).toString("latin1")).toBe(format === "PDF" ? "%PDF" : "PK\u0003\u0004");
    }
    expect(Buffer.from((await payslipArchive(admin.user, { employeeId: id }, null)).data).toString("latin1")).toContain("2026/Lohnabrechnung 2026-03 Export");
    expect(await prisma.auditLog.count({ where: { action: "DATA_EXPORT", userId: admin.user.id } })).toBeGreaterThan(4);
    const payroll = await createTestUser("PAYROLL");
    await expect(previewExport(payroll.user, all, "employees")).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("exportierte Datei wird beim Einlesen wiedererkannt; geänderte Werte werden übernommen, niemand doppelt", async () => {
    const count = await prisma.employee.count();
    for (const f of [await runExport(admin.user, { ...all, format: "XLSX" }, null), await runExport(admin.user, { ...all, format: "CSV" }, null)]) {
      const runs = await upload(f.filename, f.data);
      expect(runs).toHaveLength(1);
      expect(new Set((await getRun(admin.user, runs[0]!))!.view.rows.map((r) => r.state))).toEqual(new Set(["unveraendert"]));
    }
    // Systemexport: gleiche Blätter, ebenfalls einlesbar
    const system = await systemExport(admin.user, null);
    expect(readXlsx(system.data).length).toBeGreaterThan(8);
    for (const id of await upload(system.filename, system.data)) {
      const page = (await getRun(admin.user, id))!;
      expect([page.run.kind, page.view.rows.filter((r) => r.state !== "unveraendert").map((r) => [r.label, r.state, r.errors])]).toEqual([page.run.kind, []]);
    }
    const id = await createMinijobEmployee(admin.user, { lastName: "Rundreise", city: "Kassel" });
    const csv = Buffer.from((await runExport(admin.user, { ...all, scope: "auswahl", employeeIds: [id], format: "CSV" }, null)).data).toString("utf8").replace("Kassel", "Fulda");
    const [run] = await upload("geaendert.csv", Buffer.from(csv));
    expect((await getRun(admin.user, run!))!.view.rows[0]).toMatchObject({ state: "geaendert", existingId: id });
    await applyImport(admin.user, run!, undefined, null);
    expect((await prisma.employee.findUniqueOrThrow({ where: { id } })).city).toBe("Fulda");
    expect(await prisma.employee.count()).toBe(count + 1);
    for (const kind of ["EMPLOYEES", "INSURERS"] as const) for (const format of ["CSV", "XLSX"] as const) expect(templateFile(kind, format).data.length).toBeGreaterThan(100);
  });
});

describe("Sicherungspaket", () => {
  it("vollständig herunterladen, alles löschen, wieder einlesen: Akten, Abrechnungen und PDFs sind wieder da", async () => {
    const id = await createMinijobEmployee(admin.user, { lastName: "Sicher", entryDate: "2026-01-01" });
    await updateEmployee(admin.user, id, { "employment.hourlyWage": "17" }, { validFrom: "2026-08-01" }, null);
    const slip = await settle(id, 6);
    const corr = await createCorrection(admin.user, slip, "Nachträglich gemeldete Stunden", null);
    await calculatePayslip(admin.user, corr, await lock(corr), { time: { regularHours: 30 }, manualItems: [] }, null);
    await checkPayslip(admin.user, corr, await lock(corr), true, null);
    await finalizePayslip(admin.user, corr, await lock(corr), null);
    const [doc] = [(await importFile(admin.user, { name: "Notiz.pdf", data: await pdfOf(admin, slip) }, { employeeId: id, force: true }, null)).document!];
    await saveAbsence(admin.user, { employeeId: id, type: "URLAUB", from: "2026-09-07", to: "2026-09-08" }, null);
    const gone = await createMinijobEmployee(admin.user, { lastName: "Endgueltigweg" }), kept = await settle(gone, 3);
    await deleteRecords(admin.user, "employee", [gone], null);
    await purgeTrash(admin.user, (await listTrash(admin.user)).filter((t) => t.label.includes("Endgueltigweg")).map((t) => t.id), null);

    const before = (await getProfile(admin.user, id))!, slips = await payslips();
    const { data, filename } = await createSystemPackage(admin.user, "", null), sealed = await createSystemPackage(admin.user, "Geheim-Paket-1", null);
    expect(filename).toMatch(/\.zip$/);
    expect(sealed.data.includes("Sicher")).toBe(false);
    await expect(previewPackage(admin.user, sealed.data, "")).rejects.toThrow(/Passwort/);
    await expect(previewPackage(admin.user, sealed.data, "falsch-falsch")).rejects.toThrow(/Passwort/);

    // auf demselben Bestand gibt es nichts zu ergänzen
    const same = await previewPackage(admin.user, data, "");
    expect(same.added).toEqual({ Mitarbeiter: 0, Abrechnungen: 0, Krankenkassen: 0, Dokumente: 0, Abwesenheiten: 0, Importvorgänge: 0 });
    expect(same.onlyBackup).toEqual([]);

    // leerer Bestand (Neuinstallation)
    await prisma.payslip.updateMany({ data: { supersedesId: null, pdfDocumentId: null } });
    await prisma.payslip.deleteMany({});
    await prisma.document.deleteMany({ where: { kind: "PAYSLIP_PDF" } });
    await fullReset(admin.user, { phrase: "ALLE DATEN LÖSCHEN", password: TEST_PASSWORD, includeRetentionBound: false, declaration: false, deleteUsers: false, deleteBackups: false, createBackup: false }, null);
    expect(await prisma.employee.count()).toBe(0);
    const preview = await previewPackage(admin.user, sealed.data, "Geheim-Paket-1");
    expect(preview.onlyBackup).toEqual(expect.arrayContaining([expect.stringContaining("Sicher, Max")]));
    const result = await restorePackage(admin.user, sealed.data, "Geheim-Paket-1", null);
    expect(result.added).toEqual(preview.added);
    expect(result.added.Abrechnungen).toBe(slips.length);

    const after = (await getProfile(admin.user, id))!;
    expect(after.employee).toEqual(before.employee);
    expect(await payslips()).toEqual(slips);
    const pdf = (await prisma.payslip.findUniqueOrThrow({ where: { id: slip } }));
    expect((await readDocument(pdf.pdfDocumentId!))!.data.subarray(0, 5).toString()).toBe("%PDF-");
    expect((await prisma.payslip.findUniqueOrThrow({ where: { id: corr } })).supersedesId).toBe(slip);
    expect(await prisma.payslip.count({ where: { id: kept } })).toBe(1);
    expect(await getProfile(admin.user, gone)).toBeNull();
    expect((await readDocument(doc!.id))!.filename).toBe("Notiz.pdf");
    expect(after.store.absences.map((a) => [a.from, a.days])).toEqual(before.store.absences.map((a) => [a.from, a.days]));
    expect((await listHistory(admin.user, { employeeId: id })).length).toBeGreaterThan(2);
    expect(Number((await prisma.employeeYearTotal.findUniqueOrThrow({ where: { employeeId_year: { employeeId: id, year: 2026 } } })).grossTotal)).toBe(451.2);
    // erneut einlesen legt nichts doppelt an; danach lässt sich normal weiterarbeiten
    expect((await restorePackage(admin.user, data, "", null)).added).toMatchObject({ Mitarbeiter: 0, Abrechnungen: 0, Dokumente: 0 });
    await settle(id, 7);
    const payroll = await createTestUser("PAYROLL");
    await expect(createSystemPackage(payroll.user, "", null)).rejects.toBeInstanceOf(ForbiddenError);
  }, 60_000);
});

const pdfOf = async (user: User, slip: string) => { void user; return Buffer.concat([(await readDocument((await prisma.payslip.findUniqueOrThrow({ where: { id: slip } })).pdfDocumentId!))!.data, Buffer.from("\n")]); };
/** Fachlicher Inhalt aller Abrechnungen; Verschlüsseltes ist nach dem Einlesen neu verschlüsselt, die Prüfsumme der Stammdaten gilt nur je Installation */
const payslips = async () => JSON.parse(JSON.stringify(await prisma.payslip.findMany({ orderBy: { id: "asc" }, omit: { createdAt: true, updatedAt: true, pdfDocumentId: true, lockVersion: true, checkedAt: true, checkedById: true, createdById: true, finalizedById: true, parameterSetId: true } })), (k, v) => (k === "hash" ? undefined : k.endsWith("Enc") && typeof v === "string" ? decryptString(v) : v));
