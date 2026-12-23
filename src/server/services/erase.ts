import "server-only";
import { Prisma } from "@/generated/prisma/client";
import type { Tx } from "@/lib/db";
import { decryptString } from "@/lib/crypto";
import type { ImportDraft } from "@/lib/import/draft";
import { normalizeKey, parseGermanDate } from "@/lib/import/employee-csv";

/**
 * Entfernt Mitarbeiter samt allem, was zu ihnen gehört: Abrechnungen, PDF-Dokumente,
 * Importdateien, offene Import-Vorschauen, Stammdaten, Urlaub und Jahreswerte. In
 * Importhistorie und Protokoll bleiben nur Einträge ohne Personenbezug.
 *
 * Keine Rechte- oder Fristenprüfung – das erledigen die aufrufenden Dienste.
 */
export async function eraseEmployees(tx: Tx, ids: string[]): Promise<{ payslips: number; documents: number }> {
  if (!ids.length) return { payslips: 0, documents: 0 };
  const employees = await tx.employee.findMany({ where: { id: { in: ids } }, include: { taxData: true, socialInsurance: true } });
  const payslips = await tx.payslip.findMany({ where: { employeeId: { in: ids } }, select: { id: true, pdfDocumentId: true } });
  const payslipIds = payslips.map((p) => p.id);
  await tx.payslip.updateMany({ where: { id: { in: payslipIds } }, data: { supersedesId: null, pdfDocumentId: null } });
  await tx.payslip.deleteMany({ where: { id: { in: payslipIds } } });

  // ---------------------------------------------------------------- Importe
  const gone = new Set(ids);
  const importDocuments: string[] = [];
  const redactedRuns: string[] = [];
  // Dateinamen wie „Fragebogen_Mustermann.pdf“ sind selbst ein Personenbezug
  const lastNames = employees.map((e) => normalizeKey(e.lastName)).filter((n) => n.length >= 3);
  const namesPerson = (filename: string) => lastNames.some((n) => normalizeKey(filename.replace(/\.[^.]+$/, "")).includes(n));
  const runs = await tx.importRun.findMany({ where: { employeeIds: { hasSome: ids } } });
  for (const run of runs) {
    const remaining = run.employeeIds.filter((id) => !gone.has(id));
    if (run.documentId) importDocuments.push(run.documentId);
    const redact = !remaining.length || namesPerson(run.filename);
    if (redact) redactedRuns.push(run.id);
    await tx.importRun.update({ where: { id: run.id }, data: { employeeIds: remaining, notes: Prisma.DbNull, ...(redact ? { filename: "(gelöscht)" } : {}) } });
  }
  // auch nicht übernommene Zeilen (ohne Kennung), die denselben Namen tragen
  const named = employees.map((e) => ({ entityId: null, label: { startsWith: `${e.lastName}, ${e.firstName}` } }));
  await tx.importRunItem.updateMany({ where: { entityType: "Employee", OR: [{ entityId: { in: ids } }, ...named] }, data: { entityId: null, label: "Gelöschter Mitarbeiter", changes: Prisma.DbNull, messages: Prisma.DbNull } });
  // Offene Vorschauen, die eine dieser Personen enthalten, verwerfen
  const identifiers = employees.map((e) => ({
    pnr: e.personnelNumber, taxId: decryptString(e.taxData?.taxIdEnc), svNumber: decryptString(e.socialInsurance?.svNumberEnc),
    name: normalizeKey(`${e.lastName}|${e.firstName}`), birthDate: e.birthDate.toISOString().slice(0, 10),
  }));
  const previews = await tx.importRun.findMany({ where: { status: "PREVIEW", kind: "EMPLOYEES" } });
  for (const run of previews) {
    const draft = JSON.parse(decryptString(run.draftEnc) ?? "{\"rows\":[]}") as ImportDraft;
    const mentions = draft.rows.some((row) => {
      const v = { ...Object.fromEntries(Object.entries(row.hints ?? {}).map(([k, h]) => [k, h.value])), ...row.values };
      const birth = v.birthDate ? parseGermanDate(v.birthDate) : null;
      return identifiers.some((i) =>
        (v.personnelNumber && v.personnelNumber === i.pnr) ||
        (i.taxId && v.taxId?.replace(/\D/g, "") === i.taxId) ||
        (i.svNumber && v.svNumber?.replace(/\s/g, "").toUpperCase() === i.svNumber) ||
        (normalizeKey(`${v.lastName ?? ""}|${v.firstName ?? ""}`) === i.name && (!birth?.ok || birth.value === i.birthDate)));
    });
    if (!mentions) continue;
    if (run.documentId) importDocuments.push(run.documentId);
    redactedRuns.push(run.id);
    await tx.importRun.update({ where: { id: run.id }, data: { status: "DISCARDED", draftEnc: null, filename: "(gelöscht)" } });
  }

  // Verworfene Importe ohne übernommene Personen, deren Dateiname die Person nennt
  const unused = await tx.importRun.findMany({ where: { kind: "EMPLOYEES", status: { not: "PREVIEW" }, employeeIds: { isEmpty: true } }, select: { id: true, filename: true } });
  const namedRuns = unused.filter((r) => namesPerson(r.filename)).map((r) => r.id);
  redactedRuns.push(...namedRuns);
  await tx.importRun.updateMany({ where: { id: { in: namedRuns } }, data: { filename: "(gelöscht)" } });

  // ---------------------------------------------------------------- Dokumente, Protokoll, Stammdaten
  const documents = await tx.document.deleteMany({
    where: { OR: [{ employeeId: { in: ids } }, { id: { in: [...payslips.map((p) => p.pdfDocumentId).filter((x): x is string => !!x), ...importDocuments] } }] },
  });
  await tx.auditLog.updateMany({
    where: {
      OR: [
        { entityType: "Employee", entityId: { in: ids } },
        { entityType: "Payslip", entityId: { in: payslipIds } },
        { entityType: "ImportRun", entityId: { in: redactedRuns } },
        // Einträge zu früher verworfenen Entwürfen nennen nur noch die Personalnummer
        ...employees.flatMap((e) => [
          { entityType: "Payslip", summary: { contains: ` für ${e.personnelNumber} angelegt` } },
          { entityType: "Payslip", summary: { contains: `(${e.personnelNumber}, Version` } },
        ]),
      ],
    },
    data: { summary: "Eintrag zu gelöschtem Datensatz (Inhalt entfernt)", details: Prisma.DbNull },
  });
  // Stamm-, Steuer-, SV- und Bankdaten, Urlaub und Jahreswerte folgen per Kaskade
  await tx.employee.deleteMany({ where: { id: { in: ids } } });
  return { payslips: payslips.length, documents: documents.count };
}
