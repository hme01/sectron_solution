/** Offene Aufgaben (Dashboard) und zentrale Suche. */
import { DOCUMENT_KINDS, RUN_STATUS, employeeName, employeeState, payslipNumber, payslipPerson, type Employee, type ImportRun, type Store } from "./model";
import { employeeGaps, employeeProblems } from "./changes";

export type TaskKind = "PAYROLL" | "PROBLEM" | "BANK" | "INSURER" | "DATA" | "DOCUMENT" | "IMPORT_FAILED" | "IMPORT_OPEN" | "RATES";
export interface Task {
  kind: TaskKind;
  level: "FEHLER" | "WARNUNG" | "HINWEIS";
  title: string;
  /** Betroffene Datensätze mit kurzer Erläuterung */
  items: { id: string; label: string; detail: string }[];
}

/** Zusammengefasste Aufgaben – je Art ein Eintrag, damit die Übersicht ruhig bleibt. */
export function openTasks(store: Store): Task[] {
  const tasks: Task[] = [];
  const add = (kind: TaskKind, level: Task["level"], title: (n: number) => string, items: Task["items"]) => {
    if (items.length) tasks.push({ kind, level, title: title(items.length), items });
  };
  const n = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;
  const people = store.employees.filter((e) => employeeState(e) === "aktiv").map((e) => ({ e, gaps: employeeGaps(store, e) }));
  const item = (e: Employee, detail: string) => ({ id: e.id, label: employeeName(e), detail });
  const has = (g: { field: string }, ...fields: string[]) => fields.includes(g.field);

  add("PROBLEM", "FEHLER", (c) => `${n(c, "Mitarbeiter", "Mitarbeiter")} mit falschen oder widersprüchlichen Angaben`,
    store.employees.filter((e) => !e.archived).map((e) => ({ e, p: employeeProblems(store, e) })).filter((x) => x.p.length).map((x) => item(x.e, x.p.map((f) => f.message).join(" "))));
  add("PAYROLL", "WARNUNG", (c) => `${n(c, "Mitarbeiter", "Mitarbeiter")} noch nicht abrechenbar`,
    people.map(({ e, gaps }) => ({ e, list: gaps.filter((g) => g.level === "ABRECHNUNG" && !has(g, "sv.insurerId", "insurer.rates")) })).filter((x) => x.list.length).map((x) => item(x.e, `fehlt: ${x.list.map((g) => g.label).join(", ")}`)));
  add("INSURER", "WARNUNG", (c) => `${n(c, "Mitarbeiter", "Mitarbeiter")} ohne Krankenkasse`,
    people.filter((x) => x.gaps.some((g) => has(g, "sv.insurerId"))).map((x) => item(x.e, "Krankenkasse fehlt")));
  add("RATES", "WARNUNG", (c) => `${n(c, "Krankenkasse", "Krankenkassen")} ohne Beitragssätze`,
    store.insurers.filter((i) => i.incomplete).map((i) => ({ id: i.id, label: i.name, detail: "Zusatzbeitrag und Umlagesätze ergänzen" })));
  add("IMPORT_FAILED", "FEHLER", (c) => n(c, "fehlerhafter Import", "fehlerhafte Importe"),
    store.imports.filter((r) => r.status === "FEHLERHAFT").map((r) => ({ id: r.id, label: runLabel(r), detail: r.error ?? "Bitte prüfen" })));
  add("IMPORT_OPEN", "HINWEIS", (c) => `${n(c, "Import wartet", "Importe warten")} auf Prüfung`,
    store.imports.filter((r) => ["EINGELESEN", "IN_PRUEFUNG", "TEILWEISE"].includes(r.status)).map((r) => ({ id: r.id, label: runLabel(r), detail: RUN_STATUS[r.status] })));
  add("DOCUMENT", "HINWEIS", (c) => `${n(c, "Dokument", "Dokumente")} noch nicht zugeordnet`,
    store.documents.filter((d) => !d.employeeId && !d.insurerId).map((d) => ({ id: d.id, label: d.name, detail: d.suggestion ? "Vorschlag vorhanden" : DOCUMENT_KINDS[d.kind] })));
  add("BANK", "HINWEIS", (c) => `${n(c, "Mitarbeiter", "Mitarbeiter")} ohne Bankverbindung`,
    people.filter((x) => x.gaps.some((g) => has(g, "bank.iban"))).map((x) => item(x.e, "IBAN fehlt")));
  add("DATA", "HINWEIS", (c) => `${n(c, "Mitarbeiter", "Mitarbeiter")} mit nachzureichenden Angaben`,
    people.map(({ e, gaps }) => ({ e, list: gaps.filter((g) => g.level === "WICHTIG" && !has(g, "bank.iban")) })).filter((x) => x.list.length).map((x) => item(x.e, `fehlt: ${x.list.map((g) => g.label).join(", ")}`)));
  const rank = { FEHLER: 0, WARNUNG: 1, HINWEIS: 2 };
  return tasks.sort((a, b) => rank[a.level] - rank[b.level]);
}
export const runLabel = (r: ImportRun) => (r.sheet ? `${r.fileName} – ${r.sheet}` : r.fileName);

// ---------------------------------------------------------------------------
// Suche
// ---------------------------------------------------------------------------

export interface SearchHit { type: "employee" | "insurer" | "document" | "payslip" | "import"; id: string; title: string; detail: string }
const MONTHS = ["januar", "februar", "märz", "april", "mai", "juni", "juli", "august", "september", "oktober", "november", "dezember"];
const plain = (s: string) => s.toLowerCase().replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss");
const compact = (s: string) => plain(s).replace(/[\s./-]/g, "");

/** Alle Wörter der Eingabe müssen (als Teil) vorkommen; Kennzeichen auch ohne Leerzeichen. */
export function searchStore(store: Store, query: string, limit = 6): SearchHit[] {
  const words = plain(query).split(/\s+/).filter(Boolean);
  const joined = compact(query);
  if (joined.length < 2) return [];
  const match = (parts: (string | null | undefined)[], codes: (string | null | undefined)[] = []) => {
    const text = plain(parts.filter(Boolean).join(" "));
    return words.every((w) => text.includes(w)) || codes.some((c) => c && compact(c).includes(joined));
  };
  const insurer = (id: string | null | undefined) => store.insurers.find((i) => i.id === id)?.name ?? "";
  const hits: SearchHit[] = [];
  const add = (type: SearchHit["type"], list: Omit<SearchHit, "type">[]) => hits.push(...list.slice(0, limit).map((x) => ({ type, ...x })));

  add("employee", store.employees
    .filter((e) => match([e.firstName, e.lastName, e.personnelNumber, e.department, e.jobTitle, e.city, insurer(e.sv.insurerId)], [e.personnelNumber, e.tax.taxId, e.sv.svNumber, e.bank.iban]))
    .sort((a, b) => Number(!!a.archived) - Number(!!b.archived) || a.lastName.localeCompare(b.lastName, "de"))
    .map((e) => ({ id: e.id, title: employeeName(e), detail: [`Pers.-Nr. ${e.personnelNumber}`, insurer(e.sv.insurerId), employeeState(e) === "aktiv" ? "" : employeeState(e)].filter(Boolean).join(" · ") })));
  add("payslip", store.payslips
    .map((p) => ({ p, who: payslipPerson(store, p), no: payslipNumber(store, p) }))
    .filter(({ p, who, no }) => match(["abrechnung", MONTHS[p.month - 1], String(p.year), `${String(p.month).padStart(2, "0")}/${p.year}`, who.name, who.personnelNumber], [no, `${p.month}/${p.year}`]))
    .sort((a, b) => b.p.year - a.p.year || b.p.month - a.p.month || b.p.version - a.p.version)
    .map(({ p, who, no }) => ({ id: p.id, title: `${MONTHS[p.month - 1]![0]!.toUpperCase()}${MONTHS[p.month - 1]!.slice(1)} ${p.year} – ${who.name}`, detail: `Abrechnung ${no} · ${p.status === "ENTWURF" ? "Entwurf" : p.status === "KORRIGIERT" ? "korrigiert" : "abgeschlossen"}` })));
  add("insurer", store.insurers.filter((i) => match([i.name], [i.betriebsnummer, i.ik])).map((i) => ({ id: i.id, title: i.name, detail: i.betriebsnummer ? `Betriebsnummer ${i.betriebsnummer}` : "Krankenkasse" })));
  add("document", store.documents
    .filter((d) => { const e = store.employees.find((x) => x.id === d.employeeId); return match([d.name, DOCUMENT_KINDS[d.kind], e ? employeeName(e) : "", e?.personnelNumber]); })
    .map((d) => { const e = store.employees.find((x) => x.id === d.employeeId); return { id: d.id, title: d.name, detail: `${DOCUMENT_KINDS[d.kind]} · ${e ? employeeName(e) : insurer(d.insurerId) || "nicht zugeordnet"}` }; }));
  add("import", store.imports.filter((r) => match([r.fileName, r.sheet])).map((r) => ({ id: r.id, title: runLabel(r), detail: `Import · ${RUN_STATUS[r.status]}` })));
  // Gruppen, in denen der gesuchte Begriff im Namen selbst steht, zuerst (z. B. die Krankenkasse vor ihren Mitgliedern)
  const named = new Set(hits.filter((h) => words.every((w) => plain(h.title).includes(w))).map((h) => h.type));
  return hits.sort((a, b) => Number(named.has(b.type)) - Number(named.has(a.type)));
}
