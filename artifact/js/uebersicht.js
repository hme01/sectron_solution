/* Übersicht: Kennzahlen des Monats, offene Daten und Aufgaben, Einrichtung */
"use strict";

const TASK_LEVEL = { FEHLER: ["Fehler", "err"], WARNUNG: ["Warnung", "warn"], HINWEIS: ["Hinweis", ""] };
/** Wohin ein Eintrag der Aufgabenliste führt */
const TASK_TARGET = { DOCUMENT: "document", IMPORT_FAILED: "import", IMPORT_OPEN: "import", RATES: "insurer" };

function taskList(tasks) {
  return `<div class="tasks">${tasks.map((t) => {
    const [label, kind] = TASK_LEVEL[t.level], shown = t.items.slice(0, 12);
    return `<details><summary>${chip(label, kind)}<span>${esc(t.title)}</span></summary><ul>
      ${shown.map((i) => `<li><button type="button" data-act="task" data-kind="${t.kind}" data-id="${esc(i.id)}"><b>${esc(i.label)}</b><span>${esc(i.detail)}</span></button></li>`).join("")}
      ${t.items.length > shown.length ? `<li><button type="button" data-act="taskAll" data-kind="${t.kind}"><b>Alle ${t.items.length} anzeigen</b></button></li>` : ""}</ul></details>`;
  }).join("")}</div>`;
}
ACTIONS.task = (el) => {
  const { kind, id } = el.dataset, type = TASK_TARGET[kind];
  if (type === "document") return go("dok", { ...HOME, dokTab: "offen", dokQ: "", dokKind: "" });
  if (type) return openRecord(type, id);
  return kind === "PROBLEM" ? openRecord("employee", id) : completeRecord(id);
};
/** Dorthin, wo die fehlende Angabe einzutragen ist: Personalakte oder Beitragssätze der Krankenkasse */
function completeRecord(id) {
  const e = emp(id);
  if (e && !missingFields(e).length && S().insurers.find((i) => i.id === e.sv.insurerId)?.incomplete) return openRecord("insurer", e.sv.insurerId);
  return openRecord("employee", id, { edit: "fehlt" });
}
ACTIONS.taskAll = (el) => {
  const type = TASK_TARGET[el.dataset.kind];
  if (type === "document") return go("dok", { ...HOME, dokTab: "offen", dokQ: "", dokKind: "" });
  if (type === "import") return go("imp", HOME);
  if (type === "insurer") return go("kk", HOME);
  return go("ma", { ...HOME, maState: "alle", maCheck: "luecken", maQ: "" });
};

VIEWS.start = () => {
  const s = S(), { year: y, month: m } = st.ui;
  const active = s.employees.filter((e) => C.employeeState(e, st.today) === "aktiv");
  const inMonth = s.employees.filter((e) => !e.archived && employedIn(e, y, m));
  const done = inMonth.map((e) => latestSlip(e.id, y, m)).filter((p) => p && p.status === "ABGESCHLOSSEN");
  const sum = (k) => done.reduce((a, p) => a + k(p.result), 0);
  const tasks = C.openTasks(s);
  const steps = [
    [!!s.company, "Firmendaten erfassen", "firma"],
    [s.employees.length > 0, "Mitarbeiter anlegen oder aus einer Datei übernehmen", "ma"],
    [s.insurers.length > 0, "Krankenkassen mit Zusatzbeitrag und Umlagesätzen anlegen", "kk"],
    [s.payslips.some((p) => p.status === "ABGESCHLOSSEN"), "Erste Abrechnung berechnen und abschließen", "abr"],
  ];
  const setup = steps.some((x) => !x[0]) ? `<div class="card" style="margin-bottom:14px"><h2>Einrichtung</h2><div class="stack">${steps.map(([ok, t, v]) => `<div class="row">${chip(ok ? "erledigt" : "offen", ok ? "ok" : "off")}<span class="sp">${esc(t)}</span>${ok ? "" : btn("nav", "Öffnen", { cls: "sm", data: { v } })}</div>`).join("")}</div></div>` : "";
  return `${head(s.company?.name || "Willkommen", `Abrechnungsmonat ${MONTHS[m - 1]} ${y}`, btn("maNew", "Mitarbeiter anlegen", { ico: "plus" }) + btn("nav", "Daten importieren", { ico: "imp", data: { v: "imp" } }) + btn("nav", `${MONTHS[m - 1]} abrechnen`, { cls: "pri", data: { v: "abr" } }))}
  ${setup}
  <div class="grid g4">
    <div class="card kpi"><div class="l">Aktive Mitarbeiter</div><div class="v">${active.length}</div></div>
    <div class="card kpi"><div class="l">Abgeschlossen im ${MONTHS[m - 1]}</div><div class="v">${done.length} / ${inMonth.length}</div></div>
    <div class="card kpi"><div class="l">Auszahlungen ${MONTHS[m - 1]}</div><div class="v">${eur(sum((r) => r.net.payout))}</div></div>
    <div class="card kpi"><div class="l">Personalkosten ${MONTHS[m - 1]}</div><div class="v">${eur(sum((r) => r.employer.totalCost))}</div></div>
  </div>
  <div class="card" style="margin-top:14px"><h2>Offene Daten und Aufgaben</h2>${tasks.length ? taskList(tasks) : '<p class="muted" style="margin:0">Alles erledigt – es fehlen keine Angaben, und kein Import oder Dokument wartet auf Sie.</p>'}</div>
  <p class="muted" style="margin-top:14px;font-size:13px">Zuletzt gespeichert: ${s.savedAt ? C.dateTime(s.savedAt) : "noch nichts gespeichert"}. Lohnsteuer nach amtlichem Programmablaufplan, Rechengrößen ${C.PARAM_YEARS.join(" und ")} (Berechnung ${esc(C.ENGINE_VERSION)}).</p>`;
};
