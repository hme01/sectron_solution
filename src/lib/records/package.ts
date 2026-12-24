/**
 * Sicherungspaket (ZIP): vollständiger Datenbestand (daten.json) mit allen Dokumenten, Importdateien
 * und Lohnabrechnungen. Zum Sichern, für den Umzug auf einen anderen Rechner und zum Wiederherstellen.
 */
import { strFromU8, strToU8, unzipSync, zipSync, type Zippable } from "fflate";
import { UserError, employeeName, parseStore, type ChangeMeta, type Store } from "./model";
import { log, nextPersonnelNumber } from "./changes";

export interface PackageManifest { format: "sectron-lohn-sicherung"; version: 1; createdAt: string; employees: number; payslips: number; documents: number; files: number }
export interface BackupPackage { store: Store; files: Record<string, Uint8Array>; manifest: PackageManifest | null }

const DATA = "daten.json", MANIFEST = "sicherung.json";
const FOLDERS = ["Dokumente/", "Importe/", "Abrechnungen/"];
/** Nur Dateien der bekannten Ordner, keine Pfade nach außen */
export const isSafePath = (p: string) => FOLDERS.some((f) => p.startsWith(f)) && !p.endsWith("/") && !p.split("/").some((s) => s === ".." || s === "." || s === "") && !/[\\:*?"<>|\u0000-\u001f]/.test(p);

export function createPackage(store: Store, files: Record<string, Uint8Array>, createdAt = new Date()): Uint8Array {
  const manifest: PackageManifest = { format: "sectron-lohn-sicherung", version: 1, createdAt: createdAt.toISOString(), employees: store.employees.length, payslips: store.payslips.length, documents: store.documents.length, files: Object.keys(files).length };
  const zip: Zippable = { [MANIFEST]: strToU8(JSON.stringify(manifest, null, 1)), [DATA]: strToU8(JSON.stringify(store)) };
  // PDFs und Bilder sind bereits komprimiert
  for (const [path, bytes] of Object.entries(files)) if (isSafePath(path)) zip[path] = [bytes, { level: /\.(csv|txt|json)$/i.test(path) ? 6 : 0 }];
  return zipSync(zip, { level: 6 });
}

/** Einfaches ZIP für Sammelausgaben (z. B. alle Lohnabrechnungen als PDF) */
export function zipFiles(files: Record<string, Uint8Array | string>): Uint8Array {
  return zipSync(Object.fromEntries(Object.entries(files).map(([name, data]) => [name, typeof data === "string" ? strToU8(data) : data])), { level: 6 });
}

const MAX_PACKAGE = 1024 * 1024 * 1024;
export function isPackage(bytes: Uint8Array): boolean {
  if (bytes[0] !== 0x50 || bytes[1] !== 0x4b) return false;
  let found = false;
  try {
    unzipSync(bytes, { filter: (f) => { if (f.name === DATA) found = true; return false; } });
  } catch { return false; }
  return found;
}

/** Sicherungspaket (ZIP) oder einfache Sicherungsdatei (daten.json) lesen. */
export function readPackage(bytes: Uint8Array): BackupPackage {
  if (bytes[0] !== 0x50 || bytes[1] !== 0x4b) {
    let raw: unknown;
    try { raw = JSON.parse(strFromU8(bytes)); } catch { throw new UserError("Die Datei ist keine Datensicherung dieser Lohnabrechnung."); }
    return { store: parseStore(raw), files: {}, manifest: null };
  }
  let total = 0;
  let entries: Record<string, Uint8Array>;
  try {
    entries = unzipSync(bytes, {
      filter: (f) => {
        total += f.originalSize;
        if (total > MAX_PACKAGE) throw new UserError("Das Sicherungspaket ist zu groß.");
        return f.name === DATA || f.name === MANIFEST || isSafePath(f.name);
      },
    });
  } catch (e) {
    if (e instanceof UserError) throw e;
    throw new UserError("Das Sicherungspaket ist beschädigt und kann nicht gelesen werden.");
  }
  if (!entries[DATA]) throw new UserError("Die ZIP-Datei ist kein Sicherungspaket dieser Lohnabrechnung (daten.json fehlt).");
  let store: Store, manifest: PackageManifest | null = null;
  try { store = parseStore(JSON.parse(strFromU8(entries[DATA]))); } catch (e) {
    if (e instanceof UserError) throw e;
    throw new UserError("Die Daten im Sicherungspaket sind beschädigt.");
  }
  try { manifest = entries[MANIFEST] ? (JSON.parse(strFromU8(entries[MANIFEST])) as PackageManifest) : null; } catch { /* nur Zusatzangaben */ }
  delete entries[DATA];
  delete entries[MANIFEST];
  return { store, files: entries, manifest };
}

export interface RestorePreview {
  /** Bestand der Sicherung und aktueller Bestand */
  counts: { label: string; backup: number; current: number }[];
  savedAt: string | null;
  /** Mitarbeiter, die nur in der Sicherung bzw. nur im aktuellen Bestand vorkommen */
  onlyBackup: string[];
  onlyCurrent: string[];
}
export function previewRestore(current: Store, backup: Store): RestorePreview {
  const names = (a: Store, b: Store) => a.employees.filter((e) => !b.employees.some((x) => x.id === e.id)).map((e) => `${employeeName(e)} (${e.personnelNumber})`);
  const c = (label: string, get: (s: Store) => unknown[]) => ({ label, backup: get(backup).length, current: get(current).length });
  return {
    counts: [c("Mitarbeiter", (s) => s.employees), c("Abrechnungen", (s) => s.payslips), c("Krankenkassen", (s) => s.insurers), c("Dokumente", (s) => s.documents), c("Importvorgänge", (s) => s.imports), c("Im Papierkorb", (s) => s.trash)],
    savedAt: backup.savedAt, onlyBackup: names(backup, current), onlyCurrent: names(current, backup),
  };
}

/**
 * Ergänzt nur, was im aktuellen Bestand fehlt (nach Kennung). Vorhandenes bleibt unverändert.
 * Rückgabe: Anzahl je Art und Hinweise.
 */
export function mergeBackup(store: Store, backup: Store, meta: ChangeMeta): { added: Record<string, number>; notes: string[] } {
  const notes: string[] = [];
  const added: Record<string, number> = { Mitarbeiter: 0, Abrechnungen: 0, Krankenkassen: 0, Dokumente: 0, Abwesenheiten: 0, Importvorgänge: 0 };
  const trashed = new Set(store.trash.flatMap((t) => [t.bundle.employee?.id, t.bundle.insurer?.id, t.bundle.run?.id, ...(t.bundle.documents ?? []).map((d) => d.id)]));
  const insurerId = new Map<string, string>();
  for (const i of backup.insurers) {
    const twin = store.insurers.find((x) => x.id === i.id) ?? store.insurers.find((x) => x.name.toLowerCase() === i.name.toLowerCase());
    insurerId.set(i.id, twin?.id ?? i.id);
    if (!twin && !trashed.has(i.id)) { store.insurers.push(structuredClone(i)); added.Krankenkassen!++; }
  }
  const mapInsurer = (id: string | null | undefined) => { const t = id ? insurerId.get(id) ?? id : null; return t && store.insurers.some((i) => i.id === t) ? t : null; };
  const employeeId = new Map<string, string>();
  for (const e of backup.employees) {
    const twin = store.employees.find((x) => x.id === e.id) ?? store.employees.find((x) => (!!x.tax.taxId && x.tax.taxId === e.tax.taxId) || (x.lastName === e.lastName && x.firstName === e.firstName && !!x.birthDate && x.birthDate === e.birthDate));
    if (twin) { employeeId.set(e.id, twin.id); if (twin.id !== e.id) notes.push(`${employeeName(e)} ist bereits vorhanden und wurde nicht doppelt angelegt.`); continue; }
    if (trashed.has(e.id)) { notes.push(`${employeeName(e)} liegt im Papierkorb und wurde nicht ergänzt.`); continue; }
    const copy = structuredClone(e);
    if (store.employees.some((x) => x.personnelNumber === copy.personnelNumber)) {
      const old = copy.personnelNumber;
      copy.personnelNumber = nextPersonnelNumber(store);
      notes.push(`${employeeName(copy)}: Personalnummer ${old} ist vergeben – neue Nummer ${copy.personnelNumber}.`);
    }
    copy.sv.insurerId = mapInsurer(copy.sv.insurerId);
    for (const p of copy.periods?.sv ?? []) p.value.insurerId = mapInsurer(p.value.insurerId);
    store.employees.push(copy);
    employeeId.set(e.id, e.id);
    added.Mitarbeiter!++;
    // Der frühere Verlauf gehört zur Akte
    const logged = new Set(store.history.map((h) => h.id));
    store.history.push(...backup.history.filter((h) => h.employeeId === e.id && !logged.has(h.id)).map((h) => structuredClone(h)));
    log(store, meta, { entity: "employee", entityId: copy.id, employeeId: copy.id, label: employeeName(copy), field: "*", header: "Personalakte", from: "", to: "aus Sicherung ergänzt" });
  }
  const who = (id: string | null) => (id ? employeeId.get(id) ?? null : null);
  // Ein Monat, für den es bereits eine Abrechnung gibt, bleibt unangetastet (auch keine ältere Version daneben)
  const monthOf = (p: { employeeId: string; year: number; month: number }) => `${p.employeeId}|${p.year}|${p.month}`;
  const settled = new Set(store.payslips.map(monthOf));
  for (const p of backup.payslips) {
    const id = who(p.employeeId) ?? p.employeeId;
    if (settled.has(monthOf({ ...p, employeeId: id })) || store.payslips.some((x) => x.id === p.id) || store.trash.some((t) => t.bundle.payslips?.some((x) => x.id === p.id))) continue;
    if (p.status === "ENTWURF" && !store.employees.some((e) => e.id === id)) continue;
    store.payslips.push({ ...structuredClone(p), employeeId: id });
    added.Abrechnungen!++;
  }
  for (const d of backup.documents) {
    if (store.documents.some((x) => x.id === d.id || (x.sha256 === d.sha256 && x.employeeId === who(d.employeeId))) || trashed.has(d.id)) continue;
    store.documents.push({ ...structuredClone(d), employeeId: who(d.employeeId), insurerId: mapInsurer(d.insurerId) });
    added.Dokumente!++;
  }
  for (const a of backup.absences) {
    const id = who(a.employeeId);
    if (!id || store.absences.some((x) => x.id === a.id || (x.employeeId === id && x.from <= a.to && x.to >= a.from))) continue;
    store.absences.push({ ...structuredClone(a), employeeId: id });
    added.Abwesenheiten!++;
  }
  for (const r of backup.imports) if (!store.imports.some((x) => x.id === r.id) && !trashed.has(r.id)) { store.imports.push(structuredClone(r)); added.Importvorgänge!++; }
  if (!store.company && backup.company) {
    store.company = structuredClone(backup.company);
    store.template ??= structuredClone(backup.template ?? null);
  }
  for (const [k, v] of Object.entries(backup.logos)) store.logos[k] ??= v;
  return { added, notes };
}

/** Alle Dateien, auf die der Bestand verweist (relativ zum Datenordner, ohne Lohnabrechnungen). */
export function referencedFiles(store: Store): string[] {
  const docs = [...store.documents, ...store.trash.flatMap((t) => t.bundle.documents ?? [])].map((d) => d.file);
  const runs = [...store.imports, ...store.trash.map((t) => t.bundle.run)].map((r) => r?.file ?? "");
  return [...new Set([...docs, ...runs])].filter(isSafePath);
}
