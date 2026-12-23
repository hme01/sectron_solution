/**
 * Löschen über den Papierkorb: Der Datensatz verschwindet sofort überall, bleibt aber mit allem,
 * was dazugehört, wiederherstellbar, bis der Papierkorb geleert wird. Abgeschlossene Abrechnungen
 * bleiben im Archiv: Sie tragen eine eigene Momentaufnahme und sind aufbewahrungspflichtig.
 */
import { deletableFromYear } from "@/lib/retention";
import {
  DOCUMENT_KINDS, ABSENCE_TYPES, RUN_STATUS, UserError, employeeName, formatDate, localToday, newId,
  type ChangeMeta, type Employee, type Payslip, type Store, type SvData, type TrashItem,
} from "./model";
import { log, nextPersonnelNumber } from "./changes";
import { blockPeriods } from "./periods";
import { vacationSummary } from "./snapshot";

const take = <T>(list: T[], match: (x: T) => boolean): T[] => {
  const out = list.filter(match);
  for (const x of out) list.splice(list.indexOf(x), 1);
  return out;
};
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

function push(store: Store, meta: ChangeMeta, item: Omit<TrashItem, "id" | "deletedAt" | "user">): TrashItem {
  const t: TrashItem = { id: newId("pk"), deletedAt: meta.at ?? new Date().toISOString(), user: meta.user, ...item };
  store.trash.push(t);
  return t;
}

/** Was passiert beim Löschen dieser Mitarbeiter? (Text für den Dialog) */
export function employeeDeletionInfo(store: Store, ids: string[]) {
  const mine = (id: string) => ids.includes(id);
  return {
    finalized: store.payslips.filter((p) => mine(p.employeeId) && p.status !== "ENTWURF").length,
    drafts: store.payslips.filter((p) => mine(p.employeeId) && p.status === "ENTWURF").length,
    documents: store.documents.filter((d) => d.employeeId && mine(d.employeeId)).length,
  };
}

export function deleteEmployees(store: Store, ids: string[], meta: ChangeMeta): TrashItem[] {
  return ids.map((id) => {
    // Urlaubsstand der archivierten Abrechnungen festhalten, solange die Personalakte noch da ist
    for (const p of store.payslips) if (p.employeeId === id && p.status !== "ENTWURF" && p.vacation === undefined) p.vacation = vacationSummary(store, p);
    const employee = take(store.employees, (e) => e.id === id)[0];
    if (!employee) throw new UserError("Die Personalakte wurde bereits gelöscht.");
    const payslips = take(store.payslips, (p) => p.employeeId === id && p.status === "ENTWURF");
    const documents = take(store.documents, (d) => d.employeeId === id);
    const absences = take(store.absences, (a) => a.employeeId === id);
    const kept = store.payslips.filter((p) => p.employeeId === id).length;
    const detail = [
      `Personalnummer ${employee.personnelNumber}`, payslips.length ? plural(payslips.length, "Entwurf", "Entwürfe") : "", documents.length ? plural(documents.length, "Dokument", "Dokumente") : "",
      kept ? `${plural(kept, "abgeschlossene Abrechnung", "abgeschlossene Abrechnungen")} im Archiv` : "",
    ].filter(Boolean).join(" · ");
    log(store, meta, { entity: "employee", entityId: id, employeeId: id, label: employeeName(employee), field: "status", header: "Personalakte", from: "vorhanden", to: "in den Papierkorb gelegt" });
    return push(store, meta, { type: "employee", label: employeeName(employee), detail, bundle: { employee, payslips, documents, absences } });
  });
}

export function deleteInsurers(store: Store, ids: string[], meta: ChangeMeta): TrashItem[] {
  return ids.map((id) => {
    const insurer = take(store.insurers, (i) => i.id === id)[0];
    if (!insurer) throw new UserError("Die Krankenkasse wurde bereits gelöscht.");
    const insurerLinks: { employeeId: string; validFrom: string | null }[] = [];
    for (const e of store.employees) {
      if (e.sv.insurerId === id) {
        e.sv.insurerId = null;
        insurerLinks.push({ employeeId: e.id, validFrom: null });
      }
      for (const p of e.periods?.sv ?? []) {
        if (p.value.insurerId === id) {
          p.value.insurerId = null;
          insurerLinks.push({ employeeId: e.id, validFrom: p.validFrom });
        }
      }
    }
    const people = new Set(insurerLinks.map((l) => l.employeeId)).size;
    const documents = take(store.documents, (d) => d.insurerId === id && !d.employeeId);
    log(store, meta, { entity: "insurer", entityId: id, label: insurer.name, field: "status", header: "Krankenkasse", from: "vorhanden", to: "in den Papierkorb gelegt" });
    return push(store, meta, { type: "insurer", label: insurer.name, detail: people ? `war bei ${plural(people, "Mitarbeiter", "Mitarbeitern")} hinterlegt` : "ohne zugeordnete Mitarbeiter", bundle: { insurer, insurerLinks, documents } });
  });
}

export function deleteDocuments(store: Store, ids: string[], meta: ChangeMeta): TrashItem[] {
  return ids.map((id) => {
    const document = take(store.documents, (d) => d.id === id)[0];
    if (!document) throw new UserError("Das Dokument wurde bereits gelöscht.");
    const e = document.employeeId ? store.employees.find((x) => x.id === document.employeeId) : null;
    log(store, { ...meta, documentId: id }, { entity: "document", entityId: id, employeeId: document.employeeId, label: document.name, field: "status", header: "Dokument", from: "vorhanden", to: "in den Papierkorb gelegt" });
    return push(store, meta, { type: "document", label: document.name, detail: `${DOCUMENT_KINDS[document.kind]}${e ? ` · ${employeeName(e)}` : ""}`, bundle: { documents: [document] } });
  });
}

/** Importvorgang löschen. Übernommene Mitarbeiterdaten bleiben; ein nicht zugeordnetes Dokument geht mit. */
export function deleteImports(store: Store, ids: string[], meta: ChangeMeta): TrashItem[] {
  return ids.map((id) => {
    const run = take(store.imports, (r) => r.id === id)[0];
    if (!run) throw new UserError("Der Importvorgang wurde bereits gelöscht.");
    const documents = take(store.documents, (d) => d.id === run.documentId && !d.employeeId && !d.insurerId);
    log(store, { ...meta, importId: id }, { entity: "import", entityId: id, label: run.fileName, field: "status", header: "Importvorgang", from: RUN_STATUS[run.status], to: "in den Papierkorb gelegt" });
    return push(store, meta, { type: "import", label: run.fileName, detail: `${RUN_STATUS[run.status]} · ${plural(run.rows.length, "Datensatz", "Datensätze")}`, bundle: { run, documents } });
  });
}

/** Ab wann dürfen die abgeschlossenen Abrechnungen dieses Mitarbeiters gelöscht werden? */
export function retentionOf(store: Store, employeeId: string, exitDate?: string | null): { payslips: number; deletableFrom: number; bound: boolean } | null {
  const list = store.payslips.filter((p) => p.employeeId === employeeId && p.status !== "ENTWURF");
  if (!list.length) return null;
  const from = deletableFromYear(Math.max(...list.map((p) => p.year)), exitDate ? Number(exitDate.slice(0, 4)) : 0);
  return { payslips: list.length, deletableFrom: from, bound: Number(localToday().slice(0, 4)) < from };
}

export function deletePayslips(store: Store, ids: string[], meta: ChangeMeta): TrashItem[] {
  return ids.map((id) => {
    const p = store.payslips.find((x) => x.id === id);
    if (!p) throw new UserError("Die Abrechnung wurde bereits gelöscht.");
    const e = store.employees.find((x) => x.id === p.employeeId);
    if (p.status !== "ENTWURF" && retentionOf(store, p.employeeId, e?.exitDate)?.bound !== false) {
      throw new UserError("Abgeschlossene Abrechnungen sind aufbewahrungspflichtig und können nicht gelöscht werden. Für Änderungen bitte eine Korrektur anlegen.");
    }
    take(store.payslips, (x) => x.id === id);
    const month = `${String(p.month).padStart(2, "0")}/${p.year}`;
    const name = e ? employeeName(e) : p.master ? employeeName(p.master.employee) : "–";
    log(store, meta, { entity: "payslip", entityId: id, employeeId: p.employeeId, label: `${name} ${month}`, field: "status", header: "Abrechnung", from: "Entwurf", to: "in den Papierkorb gelegt" });
    return push(store, meta, { type: "payslip", label: `${name} – ${month}`, detail: p.status === "ENTWURF" ? "Entwurf" : "abgeschlossen, Aufbewahrungsfrist abgelaufen", bundle: { payslips: [p] } });
  });
}

export function deleteAbsences(store: Store, ids: string[], meta: ChangeMeta): TrashItem[] {
  return ids.map((id) => {
    const a = take(store.absences, (x) => x.id === id)[0];
    if (!a) throw new UserError("Der Eintrag wurde bereits gelöscht.");
    const e = store.employees.find((x) => x.id === a.employeeId);
    const label = `${ABSENCE_TYPES[a.type]} ${formatDate(a.from)} – ${formatDate(a.to)}`;
    log(store, meta, { entity: "absence", entityId: id, employeeId: a.employeeId, label: e ? employeeName(e) : "", field: "status", header: ABSENCE_TYPES[a.type], from: label, to: "gelöscht" });
    return push(store, meta, { type: "absence", label, detail: e ? employeeName(e) : "", bundle: { absences: [a] } });
  });
}

// ---------------------------------------------------------------------------
// Wiederherstellen
// ---------------------------------------------------------------------------

/** Stellt Einträge mit allen Verknüpfungen wieder her. Rückgabe: Hinweise (z. B. geänderte Personalnummer). */
export function restoreTrash(store: Store, ids: string[], meta: ChangeMeta): string[] {
  const notes: string[] = [];
  for (const id of ids) {
    const item = take(store.trash, (t) => t.id === id)[0];
    if (!item) throw new UserError("Der Eintrag ist nicht mehr im Papierkorb.");
    const b = item.bundle;
    if (b.employee) {
      const clash = store.employees.find((e) => e.personnelNumber === b.employee!.personnelNumber);
      if (clash) {
        const old = b.employee.personnelNumber;
        b.employee.personnelNumber = nextPersonnelNumber(store);
        notes.push(`${employeeName(b.employee)}: Personalnummer ${old} ist inzwischen an ${employeeName(clash)} vergeben – neue Nummer ${b.employee.personnelNumber}.`);
      }
      dropMissingInsurer(store, b.employee, notes);
      store.employees.push(b.employee);
      log(store, meta, { entity: "employee", entityId: b.employee.id, employeeId: b.employee.id, label: employeeName(b.employee), field: "status", header: "Personalakte", from: "im Papierkorb", to: "wiederhergestellt" });
    }
    if (b.insurer) {
      const twin = store.insurers.find((i) => i.name.toLowerCase() === b.insurer!.name.toLowerCase());
      if (twin) {
        b.insurer.name = `${b.insurer.name} (wiederhergestellt)`;
        notes.push(`Eine Krankenkasse »${twin.name}« ist inzwischen neu angelegt – die alte heißt jetzt »${b.insurer.name}«.`);
      }
      store.insurers.push(b.insurer);
      for (const l of b.insurerLinks ?? []) {
        const e = store.employees.find((x) => x.id === l.employeeId);
        const sv: SvData | undefined = l.validFrom === null ? e?.sv : e?.periods?.sv?.find((p) => p.validFrom === l.validFrom)?.value;
        if (sv && !sv.insurerId) sv.insurerId = b.insurer.id;
      }
      log(store, meta, { entity: "insurer", entityId: b.insurer.id, label: b.insurer.name, field: "status", header: "Krankenkasse", from: "im Papierkorb", to: "wiederhergestellt" });
    }
    if (b.run) store.imports.push(b.run);
    for (const p of b.payslips ?? []) {
      // Inzwischen neu angelegter Entwurf desselben Monats: beide behalten geht nicht (eine Version je Monat)
      if (store.payslips.some((x) => x.employeeId === p.employeeId && x.year === p.year && x.month === p.month && x.version === p.version)) {
        notes.push(`Der Entwurf ${String(p.month).padStart(2, "0")}/${p.year} wurde nicht wiederhergestellt, weil es inzwischen eine Abrechnung für diesen Monat gibt.`);
      } else store.payslips.push(p);
    }
    const exists = (employeeId: string | null) => !employeeId || store.employees.some((e) => e.id === employeeId);
    for (const d of b.documents ?? []) {
      if (!exists(d.employeeId)) {
        d.employeeId = null;
        notes.push(`»${d.name}« ist wieder da, aber keiner Personalakte zugeordnet (die Akte wurde gelöscht).`);
      }
      if (d.insurerId && !store.insurers.some((i) => i.id === d.insurerId)) d.insurerId = null;
      store.documents.push(d);
    }
    for (const a of b.absences ?? []) {
      if (exists(a.employeeId)) store.absences.push(a);
      else notes.push("Eine Abwesenheit wurde nicht wiederhergestellt, weil die Personalakte gelöscht ist.");
    }
  }
  return notes;
}

function dropMissingInsurer(store: Store, e: Employee, notes: string[]): void {
  const known = (id: string | null | undefined) => !id || store.insurers.some((i) => i.id === id);
  let lost = false;
  for (const p of blockPeriods(e, "sv")) {
    const sv = p.value as SvData;
    if (!known(sv.insurerId)) {
      sv.insurerId = null;
      lost = true;
    }
  }
  if (!known(e.sv.insurerId)) e.sv.insurerId = null;
  if (lost) notes.push(`${employeeName(e)}: Die Krankenkasse wurde inzwischen gelöscht – bitte neu zuordnen.`);
}

// ---------------------------------------------------------------------------
// Endgültig löschen
// ---------------------------------------------------------------------------

/**
 * Entfernt Einträge endgültig, einschließlich Verlauf und Importzeilen mit Daten der Person.
 * Rückgabe: Dateien, die danach vom Datenträger gelöscht werden sollen (relativ zum Datenordner).
 */
export function purgeTrash(store: Store, ids: string[]): string[] {
  const files: string[] = [];
  for (const id of ids) {
    const item = take(store.trash, (t) => t.id === id)[0];
    if (!item) continue;
    const b = item.bundle;
    for (const d of b.documents ?? []) files.push(d.file);
    if (b.run?.file) files.push(b.run.file);
    if (b.run) store.history = store.history.filter((h) => !(h.entity === "import" && h.entityId === b.run!.id));
    if (b.insurer) store.history = store.history.filter((h) => !(h.entity === "insurer" && h.entityId === b.insurer!.id));
    for (const d of b.documents ?? []) store.history = store.history.filter((h) => !(h.entity === "document" && h.entityId === d.id));
    if (b.employee) files.push(...erasePerson(store, b.employee));
  }
  // Dateien behalten, die noch von einem anderen Datensatz gebraucht werden
  const used = new Set([
    ...store.documents.map((d) => d.file), ...store.imports.map((r) => r.file ?? ""),
    ...store.trash.flatMap((t) => [...(t.bundle.documents ?? []).map((d) => d.file), t.bundle.run?.file ?? ""]),
  ]);
  return [...new Set(files)].filter((f) => f && !used.has(f));
}

function erasePerson(store: Store, e: Employee): string[] {
  const files: string[] = [];
  store.history = store.history.filter((h) => h.employeeId !== e.id && !(h.entity === "employee" && h.entityId === e.id));
  const clean = (run: Store["imports"][number]) => {
    for (const row of run.rows) {
      if (row.result?.entityId !== e.id && row.target !== e.id) continue;
      row.values = {};
      delete row.hints;
      delete row.decisions;
      row.include = false;
      row.target = undefined;
      delete row.assumed;
      if (row.result) Object.assign(row.result, { label: "(gelöschte Personalakte)", before: null, fields: [] });
    }
  };
  store.imports.forEach(clean);
  for (const t of store.trash) if (t.bundle.run) clean(t.bundle.run);
  // Abgeschlossene Abrechnungen nur löschen, wenn die Aufbewahrungsfrist abgelaufen ist
  const retention = retentionOf(store, e.id, e.exitDate);
  if (retention && !retention.bound) {
    for (const p of take(store.payslips, (x) => x.employeeId === e.id)) if (p.pdfFile) files.push(payslipFile(p));
  }
  return files;
}

/** Ablage einer Lohnabrechnung relativ zum Datenordner */
export function payslipFile(p: Payslip): string {
  const name = p.pdfFile?.split(/[\\/]/).pop();
  return name ? `Abrechnungen/${p.year}/${name}` : "";
}
