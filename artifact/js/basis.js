/* Grundlagen der Oberfläche: Zustand, Speichern, Formulare, Dialoge, Navigation, Ereignisse.
   Die Skripte in artifact/js teilen sich einen gemeinsamen Namensraum und werden von app.html in
   dieser Reihenfolge geladen. Gerechnet und geprüft wird ausschließlich in core.js (LohnCore). */
"use strict";

const C = window.LohnCore ?? LohnCore;
const root = document.getElementById("root");
const MONTHS = ["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Dezember"];
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const eur = (v) => C.formatEuro(v);
const deNum = (v) => (v === null || v === undefined || v === "" ? "" : String(v).replace(".", ","));
const deDate = (s) => C.formatDate(s);
const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const pad = (n) => String(n).padStart(2, "0");
const byName = (a, b) => a.lastName.localeCompare(b.lastName, "de") || a.firstName.localeCompare(b.firstName, "de");

const ICON = {
  start: '<path d="M3 11 12 4l9 7v9h-6v-6H9v6H3z"/>',
  ma: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.6-3.6 3.2-5.5 6.5-5.5s5.9 1.9 6.5 5.5M16 4.5a3.5 3.5 0 0 1 0 7M18 14.6c2 .7 3.2 2.5 3.5 5.4"/>',
  abr: '<path d="M5 3h10l4 4v14H5zM14 3v5h5M8 12h8M8 16h8"/>',
  url: '<path d="M4 5h16v16H4zM4 10h16M8 3v4M16 3v4M8 14h3M13 14h3M8 17h3"/>',
  arch: '<path d="M3 4h18v5H3zM5 9v11h14V9M10 13h4"/>',
  imp: '<path d="M12 3v12M7 10l5 5 5-5M4 20h16"/>',
  exp: '<path d="M12 16V4M7 9l5-5 5 5M4 20h16"/>',
  dok: '<path d="M4 6h6l2 2h8v11H4zM8 13h8"/>',
  ausw: '<path d="M4 20V4M4 20h16M8 16v-4M12 16V8M16 16v-6"/>',
  pk: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5"/>',
  sich: '<path d="M12 3 4 6v6c0 4.5 3.4 8 8 9 4.6-1 8-4.5 8-9V6zM8.5 12l2.5 2.5L15.5 10"/>',
  firma: '<path d="M3 21V8l6-3v16M9 21V3l12 4v14M13 9h4M13 13h4M13 17h4"/>',
  kk: '<path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10zM12 10v5M9.5 12.5h5"/>',
  tpl: '<path d="M6 3h12v18H6zM9 7h6M9 11h6M9 15h3"/><circle cx="16.5" cy="16.5" r="2.5"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16zM13 7l4 4"/>',
  open: '<path d="M14 4h6v6M20 4l-9 9M18 14v6H4V6h6"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="m16 16 5 5"/>',
  menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  back: '<path d="M15 5l-7 7 7 7"/>',
  undo: '<path d="M9 7H15a5 5 0 0 1 0 10H8M9 3 5 7l4 4"/>',
  folder: '<path d="M4 6h6l2 2h8v11H4z"/>',
};
const ico = (k) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[k]}</svg>`;

// ------------------------------------------------------------------ Zustand
const now0 = new Date();
const st = {
  desktop: null, store: null, files: null, user: "", view: "start", today: C.localToday(), busy: false, dirty: false,
  ui: { year: now0.getFullYear(), month: now0.getMonth() + 1 },
  /** Mehrfachauswahl je Liste */
  sel: {},
};
const S = () => st.store;
const emp = (id) => S().employees.find((e) => e.id === id);
const insurerName = (id) => S().insurers.find((i) => i.id === id)?.name ?? "";
const empName = (e) => C.employeeName(e);
const slipsOf = (empId, y, m) => S().payslips.filter((p) => p.employeeId === empId && p.year === y && p.month === m).sort((a, b) => b.version - a.version);
const latestSlip = (empId, y, m) => slipsOf(empId, y, m)[0] || null;
const employedIn = (e, y, m) => !!e.entryDate && e.entryDate <= C.monthEnd(y, m) && (!e.exitDate || e.exitDate >= C.monthStart(y, m));
const selection = (key) => (st.sel[key] ??= new Set());

/** Nach Mitternacht gelten ggf. neue Stände (Gehalt, Steuer, Krankenkasse) */
function rollDay() {
  const t = C.localToday();
  if (t === st.today && st.rolled) return;
  st.today = t;
  st.rolled = true;
  for (const e of S().employees) C.refreshCurrent(e, t);
}
const meta = (o = {}) => ({ user: st.user, source: "MANUELL", at: new Date().toISOString(), today: st.today, ...o });

/**
 * Jede Änderung läuft über diese Stelle: auf einer Kopie arbeiten, Datei schreiben, erst dann
 * übernehmen. Schlägt etwas fehl, bleibt der bisherige Stand vollständig erhalten.
 */
async function tx(fn, msg, undo) {
  const next = structuredClone(st.store);
  const out = await fn(next, meta());
  await st.files.save(next);
  st.store = next;
  st.dirty = false;
  if (msg) toast(typeof msg === "function" ? msg(out) : msg, "ok", undo ? { label: "Rückgängig", run: () => undo(out) } : null);
  return out;
}
/** Löschen mit „Rückgängig“: `fn` legt die Einträge in den Papierkorb und gibt sie zurück. */
const txDelete = (fn, msg) => tx(fn, msg, (items) => guarded(async () => {
  const notes = await tx((s, m) => C.restoreTrash(s, items.map((t) => t.id), m), "Wiederhergestellt.");
  if (notes.length) toast(notes.join(" "), "info");
  render();
}));

// ------------------------------------------------------------------ Meldungen, Arbeitsanzeige
let toastTimer = 0;
function toast(text, kind = "info", action = null) {
  clearTimeout(toastTimer);
  document.getElementById("toast")?.remove();
  const el = document.createElement("div");
  el.id = "toast";
  el.setAttribute("role", "status");
  el.className = `toast note ${kind === "info" ? "" : kind}`;
  const span = document.createElement("span");
  span.textContent = text;
  el.append(span);
  if (action) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "btn sm";
    b.textContent = action.label;
    b.onclick = () => { el.remove(); action.run(); };
    el.append(b);
  }
  (document.querySelector("dialog[open]") ?? document.body).append(el);
  toastTimer = setTimeout(() => el.remove(), kind === "err" ? 10000 : action ? 9000 : 5000);
}
function working(text) {
  let el = document.getElementById("work");
  if (!text) { el?.remove(); return; }
  if (!el) {
    el = document.createElement("div");
    el.id = "work";
    el.className = "work";
    el.setAttribute("role", "status");
    el.innerHTML = '<div class="spin"></div><span></span>';
    document.body.append(el);
  }
  el.lastChild.textContent = text;
}
async function guarded(fn) {
  if (st.busy) return;
  st.busy = true;
  try { await fn(); } catch (e) { report(e); } finally { st.busy = false; working(null); }
}
function report(e) {
  if (!(e instanceof C.UserError)) console.error(e);
  toast(friendly(e), "err");
}
function friendly(e) {
  const m = e?.message || String(e);
  if (/^EBUSY/.test(m)) return "Die Datei ist gerade in einem anderen Programm geöffnet. Bitte dort schließen und erneut versuchen.";
  if (/^(EACCES|EPERM)/.test(m)) return "Auf die Datei oder den Ordner kann nicht zugegriffen werden. Bitte prüfen, ob sie in einem anderen Programm geöffnet ist.";
  if (/^ENOSPC/.test(m)) return "Der Speicherplatz auf diesem Rechner ist voll.";
  if (/^ENOENT/.test(m)) return "Die Datei wurde nicht gefunden. Vermutlich wurde sie verschoben oder gelöscht.";
  if (/^EFBIG/.test(m)) return "Die Datei ist zu groß.";
  return m;
}

// ------------------------------------------------------------------ Dialog
/**
 * Dialog mit Formular. `submit(form)` liefert den Rückgabewert; ein Fehler hält den Dialog offen und
 * wird angezeigt. Abbrechen ergibt null.
 */
function dialog({ title, body = "", ok = "Speichern", cancel = "Abbrechen", danger = false, wide = false, extra = [], submit = () => true, onReady }) {
  return new Promise((resolve) => {
    const d = document.createElement("dialog");
    if (wide) d.className = "wide";
    d.setAttribute("aria-label", title);
    d.innerHTML = `<form novalidate><h2>${esc(title)}</h2>${body ? `<div class="stack">${body}</div>` : ""}<div class="note err errors" hidden></div>
      <div class="row end">${extra.map((x, i) => `<button type="button" class="btn" data-x="${i}">${esc(x.label)}</button>`).join("")}<button type="button" class="btn" data-cancel>${esc(cancel)}</button>${ok ? `<button type="submit" class="btn ${danger ? "del" : "pri"}">${esc(ok)}</button>` : ""}</div></form>`;
    const form = d.querySelector("form");
    const wasBusy = st.busy;
    st.busy = false;
    let sending = false;
    const close = (value) => {
      st.busy = wasBusy;
      // eine Meldung aus dem Dialog bleibt nach dem Schließen sichtbar
      const note = d.querySelector("#toast");
      if (note) document.body.append(note);
      d.close();
      d.remove();
      resolve(value);
    };
    form.addEventListener("submit", async (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      if (sending) return;
      sending = true;
      try {
        const value = await submit(form);
        if (value !== undefined) close(value);
      } catch (e) {
        if (!(e instanceof C.UserError)) console.error(e);
        showErrors(form, [[e.field ?? null, friendly(e)]]);
      } finally { sending = false; }
    });
    d.querySelector("[data-cancel]").onclick = () => close(null);
    d.querySelectorAll("[data-x]").forEach((b) => { b.onclick = () => close(extra[Number(b.dataset.x)].value); });
    d.addEventListener("cancel", (ev) => { ev.preventDefault(); close(null); });
    document.body.append(d);
    d.showModal();
    onReady?.(form, close);
    (form.querySelector("[autofocus]") ?? form.querySelector("input:not([type=hidden]),select") ?? form.querySelector("button[type=submit]"))?.focus();
  });
}
const ask = (title, text, ok = "Löschen", danger = true) => dialog({ title, body: text ? `<p>${text}</p>` : "", ok, danger });

// ------------------------------------------------------------------ Formulare
const fieldError = (name, message) => Object.assign(new C.UserError(message), { field: name });
function parseNum(v, label, errs, opts = {}) {
  let s = String(v ?? "").trim().replace(/\s/g, "").replace(/[€%]/g, "");
  if (s === "") { if (opts.req) errs.push([opts.name, `${label} fehlt.`]); return null; }
  if (s.includes(",")) s = s.replace(/\./g, "").replace(",", ".");
  else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, "");
  const n = Number(s);
  if (!Number.isFinite(n)) { errs.push([opts.name, `${label}: „${v}“ ist keine gültige Zahl.`]); return null; }
  if (opts.min !== undefined && n < opts.min) errs.push([opts.name, `${label}: mindestens ${deNum(opts.min)}.`]);
  if (opts.max !== undefined && n > opts.max) errs.push([opts.name, `${label}: höchstens ${deNum(opts.max)}.`]);
  if (opts.int && !Number.isInteger(n)) errs.push([opts.name, `${label}: bitte eine ganze Zahl.`]);
  return n;
}
const fv = (form, name) => { const el = form.elements[name]; if (!el) return ""; return el.type === "checkbox" ? el.checked : String(el.value ?? "").trim(); };
/** Fehler am Feld und als Liste anzeigen; gibt true zurück, wenn es Fehler gibt */
function showErrors(form, errs) {
  form.querySelectorAll(".f.bad").forEach((f) => f.classList.remove("bad"));
  const box = form.querySelector(".errors");
  if (!errs.length) { if (box) box.hidden = true; return false; }
  let first = null;
  for (const [name] of errs) {
    const el = name && form.elements[name];
    el?.closest?.(".f")?.classList.add("bad");
    if (el?.focus && !first) first = el;
  }
  if (box) {
    box.hidden = false;
    box.innerHTML = errs.length === 1 ? esc(errs[0][1]) : `<b>Bitte prüfen:</b><ul>${errs.map((e) => `<li>${esc(e[1])}</li>`).join("")}</ul>`;
    box.scrollIntoView({ block: "nearest" });
  }
  first?.focus();
  return true;
}
const span = (o) => (o.span ? ` style="grid-column:span ${o.span}"` : "");
const hint = (o) => (o.hint ? `<div class="hint">${esc(o.hint)}</div>` : "");
const field = (name, label, value, o = {}) => `<div class="f"${span(o)}><label for="${esc(name)}">${esc(label)}</label><input id="${esc(name)}" name="${esc(name)}" value="${esc(value ?? "")}" type="${o.type ?? "text"}"${o.mode ? ` inputmode="${o.mode}"` : ""}${o.ph ? ` placeholder="${esc(o.ph)}"` : ""}${o.focus ? " autofocus" : ""} autocomplete="off">${hint(o)}</div>`;
const numf = (name, label, value, o = {}) => field(name, label, deNum(value), { ...o, mode: "decimal" });
const datef = (name, label, value, o = {}) => field(name, label, value, { ...o, type: "date" });
/** options: Objekt oder Liste von [Wert, Text] */
const opts = (options, value) => (Array.isArray(options) ? options : Object.entries(options)).map(([k, v]) => `<option value="${esc(k)}"${String(k) === String(value ?? "") ? " selected" : ""}>${esc(v)}</option>`).join("");
const sel = (name, label, value, options, o = {}) => `<div class="f"${span(o)}><label for="${esc(name)}">${esc(label)}</label><select id="${esc(name)}" name="${esc(name)}">${opts(options, value)}</select>${hint(o)}</div>`;
const chk = (name, label, value, o = {}) => `<div class="f"${span(o)}><label class="chk"><input type="checkbox" id="${esc(name)}" name="${esc(name)}"${value ? " checked" : ""}>${esc(label)}</label></div>`;
const empOptions = (first, filter = () => true) => [...(first ? [["", first]] : []), ...S().employees.filter(filter).sort(byName).map((e) => [e.id, `${empName(e)} (${e.personnelNumber})${e.archived ? " – archiviert" : ""}`])];

// ------------------------------------------------------------------ Bausteine
const btn = (act, label, o = {}) => `<button type="button" class="btn ${o.cls ?? ""}" data-act="${act}"${data(o.data)}${o.off ? " disabled" : ""}${o.title ? ` title="${esc(o.title)}"` : ""}>${o.ico ? ico(o.ico) : ""}${esc(label)}</button>`;
const ibtn = (act, icon, label, d, danger) => `<button type="button" class="ib${danger ? " dan" : ""}" data-act="${act}"${data(d)} aria-label="${esc(label)}" title="${esc(label)}">${ico(icon)}</button>`;
const trash = (act, d, label = "Löschen") => ibtn(act, "pk", label, d, true);
const data = (d) => (d ? Object.entries(d).map(([k, v]) => ` data-${k}="${esc(v)}"`).join("") : "");
const chip = (text, kind = "") => `<span class="chip ${kind}">${esc(text)}</span>`;
const seg = (act, value, options) => `<div class="seg" role="group">${options.map(([k, t]) => `<button type="button" data-act="${act}" data-v="${esc(k)}" aria-pressed="${k === value}">${esc(t)}</button>`).join("")}</div>`;
const head = (title, sub, actions = "") => `<div class="head"><div><h1>${esc(title)}</h1>${sub ? `<p>${esc(sub)}</p>` : ""}</div><div class="row">${actions}</div></div>`;
const empty = (title, text, actions = "") => `<div class="card empty"><b>${esc(title)}</b>${esc(text)}${actions ? `<div class="row" style="justify-content:center;margin-top:14px">${actions}</div>` : ""}</div>`;
const checkAll = (key, ids) => `<input type="checkbox" data-all="${key}" data-ids="${esc(ids.join(","))}"${ids.length && ids.every((id) => selection(key).has(id)) ? " checked" : ""} aria-label="Alle auswählen">`;
const checkOne = (key, id, label) => `<input type="checkbox" data-sel="${key}" value="${esc(id)}"${selection(key).has(id) ? " checked" : ""} aria-label="${esc(label)} auswählen">`;
/** Leiste für die Mehrfachauswahl (nur sichtbar, wenn etwas gewählt ist) */
const bulkBar = (key, buttons) => { const n = selection(key).size; return n ? `<div class="bulk" role="toolbar" aria-label="Auswahl bearbeiten"><b>${n} ausgewählt</b>${buttons}<span class="sp"></span><button type="button" class="btn sm" data-act="clearSel" data-key="${key}">Auswahl aufheben</button></div>` : ""; };
const chosen = (key) => [...selection(key)];

const STATE_CHIP = { aktiv: "ok", ausgeschieden: "off", archiviert: "off" };
const stateChip = (e) => { const s = C.employeeState(e, st.today); return chip(s, STATE_CHIP[s]); };
const SLIP_STATUS = { ENTWURF: ["Entwurf", "warn"], ABGESCHLOSSEN: ["abgeschlossen", "ok"], KORRIGIERT: ["korrigiert", "off"] };
function slipChip(p) {
  if (!p) return chip("offen", "off");
  const [t, k] = SLIP_STATUS[p.status], stale = C.isStale(S(), p);
  return chip(`${t}${p.status === "ENTWURF" && !p.result ? " · nicht berechnet" : ""}${stale ? " · neu berechnen" : ""}`, stale ? "warn" : k) + (p.version > 1 ? ` ${chip(`Version ${p.version}`, "off")}` : "");
}

// ------------------------------------------------------------------ Navigation
const NAV = [
  ["Arbeit", [["start", "Übersicht"], ["ma", "Mitarbeiter"], ["abr", "Abrechnung"], ["url", "Urlaub"], ["arch", "Archiv"]]],
  ["Daten", [["imp", "Import"], ["exp", "Export"], ["dok", "Dokumente"], ["ausw", "Auswertungen"], ["pk", "Papierkorb"], ["sich", "Datensicherung"]]],
  ["Einrichtung", [["firma", "Firma"], ["kk", "Krankenkassen"], ["tpl", "PDF-Vorlage"]]],
];
const VIEWS = {}, ACTIONS = {}, FORMS = {}, CHANGES = {}, INPUTS = {}, AFTER = {};

function frame() {
  root.innerHTML = `<div class="shell"><nav class="side" id="side" aria-label="Hauptnavigation"></nav>
    <div><div class="top"><button type="button" class="btn menu" data-act="menu" aria-label="Menü öffnen">${ico("menu")}</button>
      <div class="find">${ico("search")}<input type="search" id="find" placeholder="Suchen: Name, Personalnummer, Steuer-ID, Krankenkasse, März 2026 …" aria-label="Alles durchsuchen" autocomplete="off"><div class="hits" id="hits" hidden></div></div></div>
      <main id="main"></main></div></div>`;
}
function renderNav() {
  const badge = {
    imp: S().imports.filter((r) => ["EINGELESEN", "IN_PRUEFUNG", "FEHLERHAFT"].includes(r.status)).length,
    dok: S().documents.filter((d) => !d.employeeId && !d.insurerId).length,
  };
  document.getElementById("side").innerHTML = `<img src="logo-white.svg" alt="Sectron Solutions">${NAV.map(([title, list]) => `<h2>${title}</h2>${list.map(([k, t]) => `<button type="button" data-act="nav" data-v="${k}"${st.view === k ? ' aria-current="page"' : ""}>${ico(k)}${t}${badge[k] ? `<span class="n">${badge[k]}</span>` : ""}</button>`).join("")}`).join("")}
    <div class="foot">Daten nur auf diesem Rechner<br><b>${esc(st.files.label)}</b></div>`;
}
/** Ansicht neu zeichnen; Eingabefokus und Scrollposition bleiben erhalten */
function render() {
  rollDay();
  if (!document.getElementById("main")) frame();
  renderNav();
  const active = document.activeElement, id = active?.id, main = document.getElementById("main");
  const caret = main.contains(active) && active.type === "text" ? [active.selectionStart, active.selectionEnd] : null;
  const y = window.scrollY;
  main.innerHTML = VIEWS[st.view]();
  AFTER[st.view]?.();
  if (id && !document.activeElement?.closest?.("#main")) {
    const el = document.getElementById(id);
    if (el && main.contains(el)) { el.focus({ preventScroll: true }); if (caret && el.type === "text") el.setSelectionRange(...caret); }
  }
  window.scrollTo(0, y);
}
/** Rückfrage bei nicht gespeicherten Eingaben; false = auf der Seite bleiben */
async function mayLeave() {
  if (st.dirty && !(await ask("Nicht gespeicherte Eingaben verwerfen?", "Die Eingaben auf dieser Seite sind noch nicht gespeichert.", "Verwerfen"))) return false;
  st.dirty = false;
  return true;
}
/** Wechsel in eine Ansicht. Ungespeicherte Eingaben werden nur nach Rückfrage verworfen. */
async function go(view, ui = {}) {
  if (!(await mayLeave())) return false;
  st.view = view;
  Object.assign(st.ui, { edit: null, kkEdit: null }, ui);
  closeMenu();
  render();
  window.scrollTo(0, 0);
  return true;
}
const HOME = { slip: null, emp: null, tab: "akte", run: null, restore: null };
function closeMenu() {
  document.getElementById("side")?.classList.remove("open");
  document.querySelector(".shade")?.remove();
}

/** Direkt zu einem Datensatz springen (Suche, Aufgaben, Verweise) */
function openRecord(type, id, o = {}) {
  if (type === "employee") return emp(id) ? go("ma", { ...HOME, emp: id, ...o }) : toast("Diese Personalakte wurde gelöscht. Sie finden sie im Papierkorb.", "info");
  if (type === "insurer") return go("kk", { ...HOME, kkEdit: id });
  if (type === "import") return S().imports.some((r) => r.id === id) ? openRun(id) : toast("Dieser Importvorgang wurde gelöscht.", "info");
  if (type === "document") return go("dok", { ...HOME, dokTab: "alle", dokQ: S().documents.find((d) => d.id === id)?.name ?? "", dokKind: "" });
  if (type === "payslip") {
    const p = S().payslips.find((x) => x.id === id);
    return p ? go("abr", { ...HOME, slip: id, year: p.year, month: p.month }) : toast("Diese Abrechnung wurde gelöscht.", "info");
  }
  if (type === "company") return go("firma", HOME);
}

ACTIONS.nav = (el) => go(el.dataset.v, HOME);
ACTIONS.rec = (el) => openRecord(el.dataset.type, el.dataset.id, el.dataset.tab ? { tab: el.dataset.tab } : {});
ACTIONS.menu = () => {
  document.getElementById("side").classList.add("open");
  const shade = document.createElement("button");
  shade.className = "shade";
  shade.setAttribute("aria-label", "Menü schließen");
  shade.onclick = closeMenu;
  document.body.append(shade);
};
ACTIONS.clearSel = (el) => { selection(el.dataset.key).clear(); render(); };

// ------------------------------------------------------------------ Suche
let hitList = [], hitPos = -1;
const HIT_GROUP = { employee: "Mitarbeiter", payslip: "Abrechnungen", insurer: "Krankenkassen", document: "Dokumente", import: "Importe" };
function showHits() {
  const box = document.getElementById("hits"), q = document.getElementById("find").value;
  hitList = C.searchStore(S(), q);
  hitPos = hitList.length ? 0 : -1;
  if (q.trim().length < 2) { box.hidden = true; return; }
  let last = "";
  box.innerHTML = hitList.length ? hitList.map((h, i) => `${h.type !== last ? `<h3>${HIT_GROUP[(last = h.type)]}</h3>` : ""}<button type="button" data-hit="${i}" class="${i === hitPos ? "on" : ""}">${esc(h.title)}<span>${esc(h.detail)}</span></button>`).join("") : '<h3>Nichts gefunden</h3>';
  box.hidden = false;
}
function pickHit(i) {
  const h = hitList[i];
  if (!h) return;
  const input = document.getElementById("find");
  input.value = "";
  input.blur();
  document.getElementById("hits").hidden = true;
  openRecord(h.type, h.id);
}

// ------------------------------------------------------------------ Ereignisse
document.addEventListener("click", (ev) => {
  const hit = ev.target.closest("[data-hit]");
  if (hit) return pickHit(Number(hit.dataset.hit));
  const hits = document.getElementById("hits");
  if (hits && !ev.target.closest(".find")) hits.hidden = true;
  const el = ev.target.closest("[data-act]");
  if (!el || el.matches("input,select,textarea") || !ACTIONS[el.dataset.act]) return;
  // Kästchen, Felder und Links innerhalb einer anklickbaren Zeile lösen die Zeile nicht aus
  const inner = ev.target.closest("input,select,textarea,label,a,button");
  if (inner && inner !== el && el.contains(inner)) return;
  ev.preventDefault();
  if (!el.disabled) ACTIONS[el.dataset.act](el, ev);
});
document.addEventListener("submit", (ev) => {
  const form = ev.target.closest("form[data-form]");
  if (!form) return;
  ev.preventDefault();
  FORMS[form.dataset.form]?.(form);
});
document.addEventListener("change", (ev) => {
  const t = ev.target;
  if (t.dataset.sel) { const s = selection(t.dataset.sel); if (t.checked) s.add(t.value); else s.delete(t.value); return render(); }
  if (t.dataset.all) { const s = selection(t.dataset.all); for (const id of t.dataset.ids.split(",").filter(Boolean)) if (t.checked) s.add(id); else s.delete(id); return render(); }
  // Filterfeld: Wert unter dem Namen in st.ui ablegen
  if (t.dataset.ui) { st.ui[t.dataset.ui] = t.type === "checkbox" ? t.checked : t.dataset.num !== undefined ? Number(t.value) : t.value; return render(); }
  const own = t.dataset.change ?? t.form?.dataset.form;
  if (own && CHANGES[own]) CHANGES[own](t, ev);
});
document.addEventListener("input", (ev) => {
  const t = ev.target;
  if (t.id === "find") return showHits();
  if (t.dataset.live) { st.ui[t.dataset.live] = t.value; return render(); }
  const form = t.form;
  if (form?.dataset.guard !== undefined) st.dirty = true;
  if (form && INPUTS[form.dataset.form]) INPUTS[form.dataset.form](t);
});
document.addEventListener("keydown", (ev) => {
  if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === "k") { ev.preventDefault(); document.getElementById("find")?.focus(); }
  if (ev.key === "Escape") closeMenu();
  if (ev.target.id === "find") {
    if (ev.key === "Escape") { document.getElementById("hits").hidden = true; }
    if (ev.key === "Enter") pickHit(hitPos);
    if (ev.key === "ArrowDown" || ev.key === "ArrowUp") {
      ev.preventDefault();
      hitPos = Math.max(0, Math.min(hitList.length - 1, hitPos + (ev.key === "ArrowDown" ? 1 : -1)));
      document.querySelectorAll("[data-hit]").forEach((b) => { b.classList.toggle("on", Number(b.dataset.hit) === hitPos); if (Number(b.dataset.hit) === hitPos) b.scrollIntoView({ block: "nearest" }); });
    }
    return;
  }
  // anklickbare Tabellenzeilen auch mit der Tastatur
  if ((ev.key === "Enter" || ev.key === " ") && ev.target.matches("tr[data-act]")) { ev.preventDefault(); ACTIONS[ev.target.dataset.act](ev.target, ev); }
});

// Dateien per Ziehen und Ablegen – überall im Fenster
document.addEventListener("dragover", (ev) => {
  if (!ev.dataTransfer?.types?.includes("Files")) return;
  ev.preventDefault();
  document.querySelector(".drop")?.classList.add("on");
});
document.addEventListener("dragleave", (ev) => { if (!ev.relatedTarget) document.querySelector(".drop")?.classList.remove("on"); });
document.addEventListener("drop", (ev) => {
  if (!ev.dataTransfer?.files?.length || !st.store) return;
  ev.preventDefault();
  if (document.querySelector("dialog[open]")) return;
  document.querySelector(".drop")?.classList.remove("on");
  const drop = document.querySelector(".drop");
  guarded(() => importFiles([...ev.dataTransfer.files], { employeeId: drop?.dataset.emp || null }));
});

// ------------------------------------------------------------------ Datenordner
/** Alle Daten liegen im Ordner „Lohnabrechnung-Daten“ des Benutzers */
function makeFiles(desktop, home, platform) {
  const sep = platform === "win32" ? "\\" : "/";
  const join = (...p) => p.join(sep);
  const base = join(home, "Lohnabrechnung-Daten");
  const dataFile = join(base, "daten.json");
  const dirs = { base, pdf: join(base, "Abrechnungen"), docs: join(base, "Dokumente"), imports: join(base, "Importe"), backup: join(base, "Sicherungen"), preview: join(base, "Vorschau"), exchange: join(base, "Austausch") };
  const fs = desktop.fs;
  let mtime = 0;
  const day = () => C.localToday();
  const time = () => { const d = new Date(); return `${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`; };
  const rel = (p) => join(base, ...p.split("/"));
  const parent = (path) => path.slice(0, path.lastIndexOf(sep));
  let lastOpen = 0;
  return {
    base, dataFile, dirs, join, rel,
    /** Anzeige „wo liegen meine Daten?“ */
    label: desktop.label ?? base,
    async init() { for (const d of Object.values(dirs)) await fs.mkdir(d, { recursive: true }); },
    async load() {
      if (!(await fs.exists(dataFile))) { mtime = 0; return C.emptyStore(); }
      const raw = JSON.parse(await fs.readFile(dataFile, "utf8"));
      mtime = (await fs.stat(dataFile)).mtimeMs;
      // Stand einer älteren Programmversion vor der Umstellung aufheben
      if ((raw.formatVersion ?? 1) < C.FORMAT_VERSION) await this.safetyCopy("vor-umstellung");
      return C.parseStore(raw);
    },
    async save(store) {
      if (await fs.exists(dataFile)) {
        const s = await fs.stat(dataFile);
        if (!mtime || s.mtimeMs > mtime + 1) throw new C.UserError("Die Datendatei wurde zwischenzeitlich in einem anderen Fenster geändert. Bitte die App neu laden (Strg+R), damit nichts überschrieben wird.");
        // Tagessicherung: der erste Speichervorgang eines Tages sichert den vorherigen Stand
        const daily = join(dirs.backup, `daten-${day()}.json`);
        if (!(await fs.exists(daily))) { await fs.copyFile(dataFile, daily); await this.prune(); }
      }
      store.savedAt = new Date().toISOString();
      const tmp = `${dataFile}.tmp`;
      await fs.writeFile(tmp, JSON.stringify(store, null, 1), "utf8");
      await fs.rename(tmp, dataFile);
      mtime = (await fs.stat(dataFile)).mtimeMs;
    },
    async safetyCopy(reason) {
      if (!(await fs.exists(dataFile))) return null;
      const name = `daten-${day()}_${time()}-${reason}.json`;
      await fs.copyFile(dataFile, join(dirs.backup, name));
      return name;
    },
    async listBackups() {
      const list = (await fs.readdir(dirs.backup)).filter((e) => e.isFile && (/^daten-.*\.json$/.test(e.name) || /^Sicherungspaket.*\.zip$/.test(e.name)));
      const out = [];
      for (const e of list) { const s = await fs.stat(join(dirs.backup, e.name)); out.push({ name: e.name, size: s.size, mtime: s.mtimeMs }); }
      return out.sort((a, b) => b.mtime - a.mtime);
    },
    /** Automatische Sicherungen begrenzen: 30 Tagesstände, 10 Stände vor einem Import */
    async prune() {
      const list = await this.listBackups();
      const old = [...list.filter((b) => /^daten-\d{4}-\d{2}-\d{2}\.json$/.test(b.name)).slice(30), ...list.filter((b) => /-vor-import\.json$/.test(b.name)).slice(10)];
      for (const b of old) await fs.rm(join(dirs.backup, b.name));
    },
    readBackup: (name) => fs.readFile(join(dirs.backup, name)),
    removeBackup: (name) => fs.rm(join(dirs.backup, name)),
    async write(path, bytes) { await fs.mkdir(parent(path), { recursive: true }); await fs.writeFile(path, bytes); return path; },
    writeRel(path, bytes) { return this.write(rel(path), bytes); },
    readRel: (path) => fs.readFile(rel(path)),
    existsRel: (path) => fs.exists(rel(path)),
    async removeRel(path) { const p = rel(path); if (await fs.exists(p)) await fs.rm(p); },
    async walk(folder) {
      const out = [];
      const visit = async (r) => { for (const e of await fs.readdir(rel(r))) { const p = `${r}/${e.name}`; if (e.isDirectory) await visit(p); else if (e.isFile) out.push(p); } };
      if (await fs.exists(rel(folder))) await visit(folder);
      return out;
    },
    exists: (p) => fs.exists(p),
    /** Datei mit dem Standardprogramm öffnen (höchstens einmal je Sekunde erlaubt) */
    async open(p) {
      const wait = lastOpen + 1050 - Date.now();
      if (wait > 0) await new Promise((r) => setTimeout(r, wait));
      lastOpen = Date.now();
      try { await desktop.shell.openPath(p); } catch (e) {
        if (!/^EBUSY/.test(e?.message ?? "")) throw e;
        await new Promise((r) => setTimeout(r, 1100));
        await desktop.shell.openPath(p);
      }
    },
    reveal: (p) => desktop.shell.showItemInFolder(p),
  };
}
/** Datei anzeigen, ohne die Bedienung bis zum Öffnen zu sperren */
const openFile = (path) => { st.files.open(path).catch(report); };
/** freier Dateiname im Ordner (vorhandene Dateien werden nie überschrieben) */
async function freePath(dir, base, ext) {
  for (let i = 1; i < 1000; i++) {
    const p = st.files.join(dir, i === 1 ? `${base}.${ext}` : `${base} (${i}).${ext}`);
    if (!(await st.files.exists(p))) return p;
  }
  throw new C.UserError("Kein freier Dateiname gefunden – bitte den Ordner „Austausch“ aufräumen.");
}
const cleanName = (s) => s.normalize("NFC").replace(/[\\/:*?"<>|\u0000-\u001f]+/g, "_").replace(/\s+/g, " ").replace(/^[. ]+|[. ]+$/g, "").slice(0, 90) || "Datei";

/** Name einer übernommenen Datei: gekürzt wird nur vor der Endung */
function cleanFile(name) {
  const m = /^(.*?)(\.[A-Za-z0-9]{1,5})?$/s.exec(name);
  return `${cleanName(m[1])}${(m[2] ?? "").toLowerCase()}`;
}

/** Erzeugte Datei im Ordner „Austausch“ ablegen und zum Öffnen anbieten */
async function deliver(base, ext, bytes) {
  const path = await st.files.write(await freePath(st.files.dirs.exchange, cleanName(base), ext), bytes);
  toast(`Gespeichert: ${path.slice(st.files.base.length + 1)}`, "ok", { label: "Öffnen", run: () => openFile(path) });
  return path;
}
