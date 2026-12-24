import "server-only";
import { Prisma } from "@/generated/prisma/client";
import { WITH_TRASH, type Tx } from "@/lib/db";
import { decryptString, encryptString } from "@/lib/crypto";
import { normalizeKey, parseGermanDate } from "@/lib/import/employee-csv";
import type { RunRow } from "@/lib/records/model";

/**
 * Endgültiges Entfernen von Personalakten samt allem, was zu ihnen gehört: Stammdaten, Verlauf,
 * Dokumente, Importzeilen und -dateien, Urlaub, Papierkorb-Einträge. In Importhistorie und Protokoll
 * bleiben nur Einträge ohne Personenbezug.
 *
 * Keine Rechte- oder Fristenprüfung – das erledigen die aufrufenden Dienste.
 */

const iso = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : "");
const DELETED = "(gelöscht)";

/** Entfernt Personen vollständig – einschließlich abgeschlossener Abrechnungen und ihrer PDF-Dateien. */
export async function eraseEmployees(tx: Tx, ids: string[]): Promise<{ payslips: number; documents: number }> {
  if (!ids.length) return { payslips: 0, documents: 0 };
  const payslips = await tx.payslip.findMany({ where: { employeeId: { in: ids }, ...WITH_TRASH }, select: { id: true, pdfDocumentId: true } });
  const payslipIds = payslips.map((p) => p.id), pdfs = payslips.map((p) => p.pdfDocumentId).filter((x): x is string => !!x);
  await tx.payslip.updateMany({ where: { id: { in: payslipIds }, ...WITH_TRASH }, data: { supersedesId: null, pdfDocumentId: null } });
  await tx.payslip.deleteMany({ where: { id: { in: payslipIds }, ...WITH_TRASH } });
  const documents = await tx.document.count({ where: { OR: [{ employeeId: { in: ids } }, { id: { in: pdfs } }], ...WITH_TRASH } });
  await tx.document.deleteMany({ where: { id: { in: pdfs }, ...WITH_TRASH } });
  await eraseTraces(tx, ids, payslipIds);
  return { payslips: payslips.length, documents };
}

/**
 * Entfernt die Personalakten. Gibt es noch aufbewahrungspflichtige Abrechnungen, bleibt eine leere
 * Zeile mit Name und Personalnummer (`erasedAt`), auf die diese Abrechnungen verweisen.
 */
export async function eraseTraces(tx: Tx, ids: string[], erasedPayslips: string[]): Promise<void> {
  const employees = await tx.employee.findMany({ where: { id: { in: ids }, ...WITH_TRASH }, include: { taxData: true, socialInsurance: true } });
  const bound = new Set((await tx.payslip.findMany({ where: { employeeId: { in: ids }, status: { in: ["FINALIZED", "CORRECTED"] }, ...WITH_TRASH }, select: { employeeId: true } })).map((p) => p.employeeId));
  const redactedRuns = await redactImports(tx, employees);

  // Einzeln gelöschte Dokumente, Entwürfe und Abwesenheiten derselben Person liegen noch im Papierkorb
  const mine = { employeeId: { in: ids } };
  const files = await tx.document.findMany({ where: { ...mine, kind: { notIn: ["PAYSLIP_PDF"] }, ...WITH_TRASH }, select: { id: true, trashId: true } });
  const drafts = await tx.payslip.findMany({ where: { ...mine, status: { notIn: ["FINALIZED", "CORRECTED"] }, ...WITH_TRASH }, select: { id: true, trashId: true } });
  const absences = await tx.vacationEntry.findMany({ where: { ...mine, ...WITH_TRASH }, select: { id: true, trashId: true } });
  await tx.changeRecord.deleteMany({ where: { OR: [mine, { entity: "employee", entityId: { in: ids } }, { documentId: { in: files.map((f) => f.id) } }, { entity: "import", entityId: { in: redactedRuns } }] } });
  await tx.document.deleteMany({ where: { id: { in: files.map((f) => f.id) }, ...WITH_TRASH } });
  await tx.payslip.deleteMany({ where: { id: { in: drafts.map((p) => p.id) }, ...WITH_TRASH } });
  await tx.vacationEntry.deleteMany({ where: { ...mine, ...WITH_TRASH } });
  // Vorschläge in noch nicht zugeordneten Dokumenten
  for (const id of ids) await tx.document.updateMany({ where: { suggestion: { path: ["employeeId"], equals: id }, ...WITH_TRASH }, data: { suggestion: Prisma.DbNull } });

  await tx.auditLog.updateMany({
    where: {
      OR: [
        { entityType: "Employee", entityId: { in: ids } },
        { entityType: "Payslip", entityId: { in: [...erasedPayslips, ...drafts.map((p) => p.id)] } },
        { entityType: "ImportRun", entityId: { in: redactedRuns } },
        // Einträge zu früher verworfenen Entwürfen nennen nur noch die Personalnummer
        ...employees.filter((e) => !bound.has(e.id)).flatMap((e) => [
          { entityType: "Payslip", summary: { contains: ` für ${e.personnelNumber.split("~")[0]} angelegt` } },
          { entityType: "Payslip", summary: { contains: `(${e.personnelNumber.split("~")[0]}, Version` } },
        ]),
      ],
    },
    data: { summary: "Eintrag zu gelöschtem Datensatz (Inhalt entfernt)", details: Prisma.DbNull },
  });

  const stubs = ids.filter((id) => bound.has(id));
  if (stubs.length) {
    const where = { employeeId: { in: stubs } };
    await tx.employeeTaxData.deleteMany({ where });
    await tx.employeeSocialInsurance.deleteMany({ where });
    await tx.employeeBankAccount.deleteMany({ where });
    await tx.employment.deleteMany({ where });
    await tx.employeeDataPeriod.deleteMany({ where });
    await tx.vacationEntitlement.deleteMany({ where });
    await tx.employee.updateMany({
      where: { id: { in: stubs }, ...WITH_TRASH },
      data: { erasedAt: new Date(), trashId: null, status: "ARCHIVED", salutation: null, birthDate: null, street: null, zip: null, city: null, email: null, phone: null, department: null, costCenter: null, jobTitle: null, notes: null, version: { increment: 1 } },
    });
  }
  // Stamm-, Steuer-, SV- und Bankdaten, Verlauf, Urlaub und Jahreswerte folgen per Kaskade
  await tx.employee.deleteMany({ where: { id: { in: ids.filter((id) => !bound.has(id)) }, ...WITH_TRASH } });
  await removeEmptyTrash(tx);
}

/** Papierkorb-Einträge ohne Inhalt entfernen (ihre Bezeichnung enthält oft einen Namen). */
export async function removeEmptyTrash(tx: Tx): Promise<void> {
  const none = { none: {} };
  await tx.trashItem.deleteMany({ where: { employees: none, insurers: none, payslips: none, absences: none, documents: none, importRuns: none } });
}

type ErasedEmployee = Prisma.EmployeeGetPayload<{ include: { taxData: true; socialInsurance: true } }>;
/** Entfernt alle Angaben zu diesen Personen aus Importvorgängen. Rückgabe: Vorgänge, deren Dateiname getilgt wurde. */
async function redactImports(tx: Tx, employees: ErasedEmployee[]): Promise<string[]> {
  const ids = new Set(employees.map((e) => e.id));
  // Dateinamen wie „Fragebogen_Mustermann.pdf“ sind selbst ein Personenbezug
  const lastNames = employees.map((e) => normalizeKey(e.lastName)).filter((n) => n.length >= 3);
  const namesPerson = (filename: string) => lastNames.some((n) => normalizeKey(filename.replace(/\.[^.]+$/, "")).includes(n));
  const people = employees.map((e) => ({
    pnr: e.personnelNumber.split("~")[0], taxId: decryptString(e.taxData?.taxIdEnc), svNumber: decryptString(e.socialInsurance?.svNumberEnc), name: normalizeKey(`${e.lastName}|${e.firstName}`), birthDate: iso(e.birthDate),
  }));
  const mentions = (row: RunRow) => {
    const v = { ...Object.fromEntries(Object.entries(row.hints ?? {}).map(([k, h]) => [k, h.value])), ...row.values };
    const birth = v.birthDate ? parseGermanDate(v.birthDate) : null;
    return people.some((p) =>
      (!!v.personnelNumber && v.personnelNumber === p.pnr) || (!!p.taxId && v.taxId?.replace(/\D/g, "") === p.taxId) || (!!p.svNumber && v.svNumber?.replace(/\s/g, "").toUpperCase() === p.svNumber) ||
      (normalizeKey(`${v.lastName ?? ""}|${v.firstName ?? ""}`) === p.name && (!birth?.ok || !p.birthDate || birth.value === p.birthDate)));
  };
  const redacted: string[] = [], files: string[] = [];
  for (const run of await tx.importRun.findMany({ where: { kind: "EMPLOYEES", ...WITH_TRASH } })) {
    const data = JSON.parse(decryptString(run.rowsEnc) ?? "[]") as RunRow[] | { rows: RunRow[] };
    const rows = Array.isArray(data) ? data : data.rows;
    let touched = run.employeeIds.some((id) => ids.has(id));
    const kept = rows.map((row) => {
      const mine = ids.has(row.result?.entityId ?? "") || ids.has(row.target ?? "") || mentions(row);
      if (!mine) return row;
      touched = true;
      return { line: row.line, values: {}, include: false, ...(row.result ? { result: { ...row.result, label: DELETED, before: null, fields: [], ...(ids.has(row.result.entityId) ? { entityId: "" } : {}) } } : {}) } as RunRow;
    });
    const named = namesPerson(run.filename), empty = kept.every((r) => !Object.keys(r.values).length);
    if (!touched && !named) continue;
    // Die Originaldatei enthält die Angaben der Person ebenfalls
    if (run.documentId && touched) files.push(run.documentId);
    else if (run.documentId && named) await tx.document.updateMany({ where: { id: run.documentId, kind: "IMPORT_FILE", ...WITH_TRASH }, data: { filename: DELETED } });
    if (named || empty) redacted.push(run.id);
    await tx.importRun.update({
      where: { id: run.id },
      data: {
        employeeIds: run.employeeIds.filter((id) => !ids.has(id)), notes: Prisma.DbNull, ...(named || empty ? { filename: DELETED, sheet: null } : {}),
        ...(run.rowsEnc ? { rowsEnc: encryptString(JSON.stringify(Array.isArray(data) ? kept : { ...data, rows: kept })) } : {}),
        ...(empty && ["EINGELESEN", "IN_PRUEFUNG"].includes(run.status) ? { status: "VERWORFEN" } : {}),
      },
    });
  }
  // Ergebnisse aus Version 1.x, auch nicht übernommene Zeilen mit demselben Namen
  const named = employees.map((e) => ({ entityId: null, label: { startsWith: `${e.lastName}, ${e.firstName}` } }));
  await tx.importRunItem.updateMany({ where: { entityType: "Employee", OR: [{ entityId: { in: [...ids] } }, ...named] }, data: { entityId: null, label: DELETED, changes: Prisma.DbNull, messages: Prisma.DbNull } });
  if (files.length) {
    await tx.changeRecord.deleteMany({ where: { documentId: { in: files } } });
    await tx.document.deleteMany({ where: { id: { in: files }, payslip: null, ...WITH_TRASH } });
  }
  return redacted;
}
