/** Vorlage der PDF-Abrechnung: Rechte, Prüfung, Speichern, Wirkung auf Entwürfe und neue Abschlüsse. */
import { beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { ForbiddenError } from "@/lib/auth/guard";
import { extractPdf } from "@/lib/pdf/extract";
import { ConflictError, UserError } from "@/server/action";
import { readDocument } from "@/server/services/documents";
import { fullReset } from "@/server/services/deletion";
import { createSystemPackage, restorePackage } from "@/server/services/package";
import { calculatePayslip, checkPayslip, createDraft, finalizePayslip, renderPayslipFromSnapshots } from "@/server/services/payroll";
import { previewPayslipTemplate, savePayslipTemplate, templateEditorData } from "@/server/services/payslip-template";
import { getPayslipTemplate } from "@/server/settings";
import { createMinijobEmployee, createTestUser, TEST_PASSWORD } from "../helpers/fixtures";

type User = Awaited<ReturnType<typeof createTestUser>>;
let admin: User;
beforeAll(async () => { admin = await createTestUser("ADMIN"); });
const lock = async (id: string) => (await prisma.payslip.findUniqueOrThrow({ where: { id } })).lockVersion;
const textOf = async (pdf: Uint8Array) => (await extractPdf(pdf, { ocr: false })).pages.flatMap((p) => p.runs.map((r) => r.text)).join(" ");
async function draft(employeeId: string, month: number) {
  const id = await createDraft(admin.user, employeeId, 2026, month, null);
  await calculatePayslip(admin.user, id, await lock(id), { time: { regularHours: 30 }, manualItems: [] }, null);
  return id;
}
const finalize = async (id: string) => { await checkPayslip(admin.user, id, await lock(id), true, null); await finalizePayslip(admin.user, id, await lock(id), null); };
const archived = async (id: string) => (await readDocument((await prisma.payslip.findUniqueOrThrow({ where: { id } })).pdfDocumentId!))!.data;
const TEMPLATE = { texts: { title: "Lohnabrechnung Muster" }, message: "Bitte neue Anschriften melden.", design: { accentColor: "#0b5394" } };

describe("PDF-Vorlage", () => {
  it("gilt nach dem Übernehmen für Entwürfe und neue Abschlüsse; abgeschlossene PDFs bleiben unverändert", async () => {
    const id = await createMinijobEmployee(admin.user, { entryDate: "2026-01-01" }), old = await draft(id, 3);
    await finalize(old);
    const before = await archived(old), open = await draft(id, 4);
    // Vorschau speichert nichts
    const shown = await previewPayslipTemplate(admin.user, { template: TEMPLATE, payslipId: open, format: "PDF" });
    expect(await textOf(shown.data)).toContain("Lohnabrechnung Muster");
    expect(await getPayslipTemplate()).toBeNull();

    expect(await savePayslipTemplate(admin.user, TEMPLATE, null, null)).toEqual({ standard: false });
    const row = await prisma.payslip.findUniqueOrThrow({ where: { id: open } });
    expect(await textOf(await renderPayslipFromSnapshots(row, { finalizedAt: null, draft: true }))).toContain("Lohnabrechnung Muster");
    await finalize(open);
    const text = await textOf(await archived(open));
    expect(text).toContain("Lohnabrechnung Muster");
    expect(text).toContain("Bitte neue Anschriften melden.");
    expect((await archived(old)).equals(before)).toBe(true);
    expect(await textOf(before)).toContain("Abrechnung der Brutto-Netto-Bezüge");
  });
  it("Beispielabrechnung mit erfundener Person und eigenen Firmendaten; Bild und PDF", async () => {
    const pdf = await previewPayslipTemplate(admin.user, { template: { texts: { title: "Probe" } }, format: "PDF" }), text = await textOf(pdf.data);
    expect(text).toContain("Mustermann");
    expect(text).toContain("Probe");
    expect((await previewPayslipTemplate(admin.user, { template: {} })).data.subarray(1, 4).toString()).toBe("PNG");
  });
  it("weist unlesbare Gestaltung ab, bemerkt zwischenzeitliche Änderungen und lässt sich zurücksetzen", async () => {
    const at = (await templateEditorData(admin.user)).template?.updatedAt ?? null;
    await expect(savePayslipTemplate(admin.user, { design: { textColor: "#eeeeee" } }, at, null)).rejects.toBeInstanceOf(UserError);
    await expect(savePayslipTemplate(admin.user, { texts: { title: "Zweiter Stand" } }, "2020-01-01T00:00:00.000Z", null)).rejects.toBeInstanceOf(ConflictError);
    expect((await getPayslipTemplate())?.texts).toEqual({ title: "Lohnabrechnung Muster" });
    expect(await savePayslipTemplate(admin.user, {}, at, null)).toEqual({ standard: true });
    expect(await getPayslipTemplate()).toBeNull();
  });
  it("nur mit Einstellungsrecht; fremde Abrechnungen in der Vorschau nur mit Abrechnungsrecht", async () => {
    const payroll = await createTestUser("PAYROLL"), slip = await prisma.payslip.findFirstOrThrow({ where: { result: { not: undefined } } });
    await expect(savePayslipTemplate(payroll.user, TEMPLATE, null, null)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(previewPayslipTemplate(payroll.user, { template: TEMPLATE })).rejects.toBeInstanceOf(ForbiddenError);
    const settingsOnly = { ...payroll.user, permissions: new Set(["settings.manage"]) } as typeof payroll.user;
    expect((await templateEditorData(settingsOnly)).slips).toEqual([]);
    await expect(previewPayslipTemplate(settingsOnly, { template: TEMPLATE, payslipId: slip.id })).rejects.toBeInstanceOf(ForbiddenError);
  });
  it("ist im Sicherungspaket enthalten und kommt auf einem leeren System zurück", async () => {
    await prisma.company.updateMany({ data: { name: "Muster GmbH" } });
    await savePayslipTemplate(admin.user, TEMPLATE, null, null);
    const { data } = await createSystemPackage(admin.user, "", null);
    await fullReset(admin.user, { phrase: "ALLE DATEN LÖSCHEN", password: TEST_PASSWORD, includeRetentionBound: false, declaration: false, deleteUsers: false, deleteBackups: false, createBackup: false }, null);
    expect(await getPayslipTemplate()).toBeNull();
    await restorePackage(admin.user, data, "", null);
    expect(await getPayslipTemplate()).toMatchObject(TEMPLATE);
  });
});
