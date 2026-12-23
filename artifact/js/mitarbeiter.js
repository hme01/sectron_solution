/* Mitarbeiterliste mit Mehrfachbearbeitung und digitale Personalakte */
"use strict";

// ------------------------------------------------------------------ Liste
function filteredEmployees() {
  const { maQ = "", maState = "aktiv", maCheck = "" } = st.ui;
  const words = maQ.toLowerCase().split(/\s+/).filter(Boolean);
  return S().employees.filter((e) => {
    if (maState !== "alle" && C.employeeState(e, st.today) !== maState) return false;
    if (maCheck === "luecken" && !C.employeeGaps(S(), e).length) return false;
    if (maCheck === "fehler" && !C.employeeProblems(S(), e).length) return false;
    const text = [e.firstName, e.lastName, e.personnelNumber, e.jobTitle, e.department, e.city, insurerName(e.sv.insurerId)].join(" ").toLowerCase();
    return words.every((w) => text.includes(w));
  }).sort(byName);
}
const payText = (e) => (e.employment.payType === "HOURLY" ? (e.employment.hourlyWage ? `${eur(e.employment.hourlyWage)} / Std.` : "") : e.employment.monthlySalary ? eur(e.employment.monthlySalary) : "");

VIEWS.ma = () => {
  if (st.ui.emp && emp(st.ui.emp)) return profile(emp(st.ui.emp));
  st.ui.emp = null;
  const list = filteredEmployees(), ids = list.map((e) => e.id), { maQ = "", maState = "aktiv", maCheck = "" } = st.ui;
  for (const id of chosen("ma")) if (!emp(id)) selection("ma").delete(id);
  const buttons = btn("maDel", "Löschen", { cls: "sm dan", ico: "pk" }) + btn("maArch", "Archivieren", { cls: "sm", data: { on: 1 } }) + btn("maArch", "Reaktivieren", { cls: "sm", data: { on: 0 } })
    + btn("maBulk", "Daten ändern", { cls: "sm" }) + btn("maDocs", "Dokumente zuordnen", { cls: "sm" }) + btn("maCheck", "Daten prüfen", { cls: "sm" }) + btn("maExport", "Exportieren", { cls: "sm", ico: "exp" });
  return `${head("Mitarbeiter", `${count(S().employees.filter((e) => C.employeeState(e, st.today) === "aktiv").length, "aktiver Mitarbeiter", "aktive Mitarbeiter")}`, btn("nav", "Importieren", { ico: "imp", data: { v: "imp" } }) + btn("maExport", "Exportieren", { ico: "exp" }) + btn("maNew", "Neuer Mitarbeiter", { cls: "pri", ico: "plus" }))}
  ${S().employees.length ? `<div class="filter"><div class="f w"><label for="maQ">Suchen</label><input id="maQ" type="text" data-live="maQ" value="${esc(maQ)}" placeholder="Name, Personalnummer, Abteilung, Krankenkasse …" autocomplete="off"></div>
    <div class="f"><label for="maState">Status</label><select id="maState" data-ui="maState">${opts({ aktiv: "Aktiv", ausgeschieden: "Ausgeschieden", archiviert: "Archiviert", alle: "Alle" }, maState)}</select></div>
    <div class="f"><label for="maCheckF">Angaben</label><select id="maCheckF" data-ui="maCheck">${opts([["", "Alle"], ["luecken", "Mit fehlenden Angaben"], ["fehler", "Mit Fehlern"]], maCheck)}</select></div></div>
  ${bulkBar("ma", buttons)}
  ${list.length ? `<div class="tbl cards"><table><thead><tr><th class="c">${checkAll("ma", ids)}</th><th>Name</th><th>Beschäftigung</th><th>Krankenkasse</th><th class="n">Vergütung</th><th>Status</th><th></th></tr></thead><tbody>
    ${list.map((e) => { const gaps = C.employeeGaps(S(), e), bad = C.employeeProblems(S(), e); return `<tr class="click" tabindex="0" data-act="maOpen" data-id="${esc(e.id)}"><td class="c">${checkOne("ma", e.id, empName(e))}</td>
      <td><b>${esc(empName(e))}</b><div class="sub">${esc(e.personnelNumber)}${e.jobTitle ? ` · ${esc(e.jobTitle)}` : ""}</div></td><td>${esc(C.EMPLOYMENT_TYPES[e.employment.employmentType] ?? "")}</td><td>${esc(insurerName(e.sv.insurerId))}</td>
      <td class="n">${payText(e)}</td><td>${stateChip(e)}${bad.length ? ` ${chip("Fehler", "err")}` : ""}${gaps.length ? ` ${chip(count(gaps.length, "Angabe fehlt", "Angaben fehlen"), gaps.some((g) => g.level === "ABRECHNUNG") ? "warn" : "")}` : ""}</td>
      <td class="a">${trash("maDel", { id: e.id }, `${empName(e)} löschen`)}</td></tr>`; }).join("")}
  </tbody></table></div>` : empty("Keine Treffer", "Zu dieser Suche und diesen Filtern gibt es keine Mitarbeiter.", btn("maReset", "Filter zurücksetzen"))}`
  : empty("Noch keine Mitarbeiter", "Legen Sie Mitarbeiter einzeln an oder übernehmen Sie sie aus einer CSV-, Excel- oder PDF-Datei.", btn("maNew", "Neuer Mitarbeiter", { cls: "pri" }) + btn("nav", "Importieren", { data: { v: "imp" } }))}`;
};
ACTIONS.maReset = () => { Object.assign(st.ui, { maQ: "", maState: "alle", maCheck: "" }); render(); };
ACTIONS.maOpen = (el) => go("ma", { emp: el.dataset.id, tab: "akte", slip: null });

// ------------------------------------------------------------------ Neu anlegen
ACTIONS.maNew = async () => {
  const id = await dialog({
    title: "Neuer Mitarbeiter", ok: "Anlegen",
    body: `<p class="muted">Nur der Name ist nötig. Alles Weitere lässt sich jetzt oder später ergänzen.</p><div class="grid g2">
      ${field("firstName", "Vorname", "", { focus: true })}${field("lastName", "Nachname", "")}
      ${field("personnelNumber", "Personalnummer", C.nextPersonnelNumber(S()))}${datef("birthDate", "Geburtsdatum", "")}
      ${datef("entryDate", "Eintritt", "")}${sel("type", "Beschäftigungsart", "", [["", "– später –"], ...Object.entries(C.EMPLOYMENT_TYPES)])}
      ${sel("payType", "Vergütungsart", "SALARY", { SALARY: "Monatsgehalt", HOURLY: "Stundenlohn" })}${numf("amount", "Betrag (brutto, €)", "")}</div>`,
    onReady: (form) => { form.elements.type.onchange = () => { if (["MINIJOB", "KURZFRISTIG", "AUSHILFE"].includes(form.elements.type.value)) form.elements.payType.value = "HOURLY"; }; },
    submit: async (form) => {
      const errs = [], g = (n) => fv(form, n);
      const e = C.newEmployeeDefaults({ personnelNumber: g("personnelNumber") || C.nextPersonnelNumber(S()), federalState: S().company?.federalState ?? "", insurerId: null });
      Object.assign(e, { firstName: g("firstName"), lastName: g("lastName"), birthDate: g("birthDate"), entryDate: g("entryDate") });
      // Unbekanntes bleibt leer und wird in der Akte als fehlend angezeigt
      e.tax.taxClass = 0;
      e.tax.denomination = "";
      e.employment.employmentType = "";
      if (g("type")) C.applyEmploymentTypeDefaults(e, g("type"));
      e.employment.payType = g("payType");
      const amount = parseNum(g("amount"), "Betrag", errs, { name: "amount", min: 0 });
      if (e.employment.payType === "HOURLY") e.employment.hourlyWage = amount; else e.employment.monthlySalary = amount;
      for (const f of C.checkEmployee(S(), e, null)) errs.push([f.field, f.message]);
      if (showErrors(form, errs)) return undefined;
      return (await tx((s, m) => C.createEmployee(s, e, m, { assumed: ["40 Wochenstunden", "30 Urlaubstage"] }), "Mitarbeiter angelegt.")).id;
    },
  });
  if (id) go("ma", { ...HOME, emp: id });
};

// ------------------------------------------------------------------ Löschen, Archivieren, Sammelbearbeitung
ACTIONS.maDel = async (el) => {
  const ids = el.dataset.id ? [el.dataset.id] : chosen("ma");
  const info = C.employeeDeletionInfo(S(), ids);
  const title = ids.length === 1 ? `${empName(emp(ids[0]))} löschen?` : `${ids.length} Mitarbeiter löschen?`;
  const parts = [info.drafts ? count(info.drafts, "Entwurf", "Entwürfe") : "", info.documents ? count(info.documents, "Dokument", "Dokumente") : ""].filter(Boolean);
  const text = `${parts.length ? `Dazugehörig: ${parts.join(" und ")}. ` : ""}Die Personalakte kommt in den Papierkorb und lässt sich dort wiederherstellen.${info.finalized ? ` ${count(info.finalized, "abgeschlossene Abrechnung bleibt", "abgeschlossene Abrechnungen bleiben")} unverändert im Archiv.` : ""}`;
  if (!(await ask(title, text))) return;
  await guarded(async () => {
    await txDelete((s, m) => C.deleteEmployees(s, ids, m), ids.length === 1 ? "Mitarbeiter gelöscht." : `${ids.length} Mitarbeiter gelöscht.`);
    selection("ma").clear();
    if (st.view === "ma") st.ui.emp = null;
    render();
  });
};
ACTIONS.maArch = (el) => guarded(async () => {
  const on = el.dataset.on === "1", ids = el.dataset.id ? [el.dataset.id] : chosen("ma");
  await tx((s, m) => C.setArchived(s, ids, on, m), (n) => (n ? `${count(n, "Mitarbeiter", "Mitarbeiter")} ${on ? "archiviert" : "reaktiviert"}.` : `Die gewählten Mitarbeiter sind bereits ${on ? "archiviert" : "aktiv"}.`));
  selection("ma").clear();
  render();
});
ACTIONS.maExport = (el) => {
  const ids = el.dataset.id ? [el.dataset.id] : chosen("ma");
  return go("exp", { expSets: el.dataset.sets ? el.dataset.sets.split(",") : ["employees"], expWho: ids.length ? "auswahl" : "alle", expIds: ids, expShow: null, expCols: {} });
};
ACTIONS.maBulk = async () => {
  const ids = chosen("ma"), fields = C.EMPLOYEE_SECTIONS.flatMap((s) => s.fields.filter((f) => f.bulk).map((f) => ({ ...f, validity: s.validity && C.hasValidity(f.column) })));
  const done = await dialog({
    title: `${ids.length} Mitarbeiter ändern`, ok: "Übernehmen",
    body: `<div class="grid g2">${sel("path", "Angabe", fields[0].path, fields.map((f) => [f.path, f.label]))}<div id="bulkValue"></div></div>
      <div id="bulkFrom">${datef("validFrom", "Gültig ab", "", { hint: "leer = nach der letzten abgeschlossenen Abrechnung" })}</div>`,
    onReady: (form) => {
      const draw = () => {
        const f = fields.find((x) => x.path === form.elements.path.value);
        form.querySelector("#bulkValue").innerHTML = editField(f, f.kind === "select" ? (C.fieldOptions(S(), f)[1]?.[0] ?? "") : "");
        form.querySelector("#bulkFrom").hidden = !f.validity;
      };
      form.elements.path.onchange = draw;
      draw();
    },
    submit: (form) => {
      const f = fields.find((x) => x.path === fv(form, "path")), errs = [], value = readField(form, f, errs);
      if ((value === "" || value === null) && !["exitDate"].includes(f.path)) errs.push([f.path, `Bitte einen Wert für „${f.label}“ angeben.`]);
      if (showErrors(form, errs)) return undefined;
      return tx((s, m) => {
        let n = 0;
        for (const id of ids) {
          const from = f.validity ? fv(form, "validFrom") || C.defaultValidFrom(s, id) : "";
          const next = C.masterOnly(C.asOf(s.employees.find((e) => e.id === id), from || st.today));
          C.setPath(next, f.path, value);
          try { if (C.updateEmployee(s, id, next, m, { validFrom: from }).length) n++; } catch (e) { throw new C.UserError(`${C.employeeName(next)}: ${e.message}`); }
        }
        return n;
      }, (n) => `${f.label} bei ${count(n, "Mitarbeiter", "Mitarbeitern")} geändert.`).then(() => true);
    },
  });
  if (done) { selection("ma").clear(); render(); }
};
ACTIONS.maDocs = async () => {
  const ids = chosen("ma"), open = S().documents.filter((d) => !d.employeeId);
  if (!open.length) return toast("Es gibt keine Dokumente ohne Zuordnung. Neue Dokumente fügen Sie unter „Import“ oder in der Personalakte hinzu.");
  const done = await dialog({
    title: "Dokumente zuordnen", ok: "Zuordnen", wide: true,
    body: `<table class="cmp"><tbody>${open.map((d) => `<tr><td>${esc(d.name)}<div class="msg">${esc(C.DOCUMENT_KINDS[d.kind])}</div></td><td><select name="d.${esc(d.id)}" aria-label="Mitarbeiter für ${esc(d.name)}">${opts([["", "– nicht zuordnen –"], ...ids.map((id) => [id, empName(emp(id))])], ids.includes(d.suggestion?.employeeId) ? d.suggestion.employeeId : "")}</select></td></tr>`).join("")}</tbody></table>`,
    submit: (form) => tx((s, m) => { let n = 0; for (const d of open) { const id = fv(form, `d.${d.id}`); if (id) { C.assignDocument(s, d.id, { employeeId: id }, m); n++; } } return n; }, (n) => `${count(n, "Dokument", "Dokumente")} zugeordnet.`).then(() => true),
  });
  if (done) { selection("ma").clear(); render(); }
};
ACTIONS.maCheck = () => {
  const rows = chosen("ma").map((id) => emp(id)).sort(byName).map((e) => ({ e, bad: C.employeeProblems(S(), e), gaps: C.employeeGaps(S(), e) }));
  dialog({
    title: "Daten prüfen", ok: "", cancel: "Schließen", wide: true,
    body: `<table class="cmp"><tbody>${rows.map(({ e, bad, gaps }) => `<tr><td>${esc(empName(e))}</td><td>${!bad.length && !gaps.length ? chip("vollständig", "ok") : [...bad.map((b) => `<div>${chip("Fehler", "err")} ${esc(b.message)}</div>`), ...gaps.map((g) => `<div>${chip(g.level === "ABRECHNUNG" ? "Warnung" : "Hinweis", g.level === "ABRECHNUNG" ? "warn" : "")} ${esc(g.label)} fehlt</div>`)].join("")}</td><td class="a">${bad.length || gaps.length ? `<button type="button" class="btn sm" data-go="${esc(e.id)}">Vervollständigen</button>` : ""}</td></tr>`).join("")}</tbody></table>`,
    onReady: (form, close) => form.querySelectorAll("[data-go]").forEach((b) => { b.onclick = () => { close(null); openRecord("employee", b.dataset.go, { edit: "fehlt" }); }; }),
  });
};

// ------------------------------------------------------------------ Felder der Personalakte
/** Eingabefeld zu einer Felddefinition aus LohnCore (EMPLOYEE_SECTIONS) */
function editField(f, value, bad) {
  const o = { hint: f.hint, span: f.wide ? 2 : 0 };
  let html;
  if (f.kind === "select") html = sel(f.path, f.label, value ?? "", C.fieldOptions(S(), f), o);
  else if (f.kind === "check") html = chk(f.path, f.label, !!value, o);
  else if (f.kind === "date") html = datef(f.path, f.label, value, o);
  else if (f.kind === "text") html = field(f.path, f.label, f.path === "bank.iban" && value ? C.formatIban(value) : value, o);
  else html = numf(f.path, f.kind === "eur" ? `${f.label}, €` : f.label, value, o);
  return bad ? html.replace('class="f"', 'class="f bad"') : html;
}
function readField(form, f, errs) {
  const v = fv(form, f.path);
  if (f.kind === "check") return v;
  if (f.kind === "eur" || f.kind === "num" || f.kind === "int") return parseNum(v, f.label, errs, { name: f.path, min: 0, int: f.kind === "int" });
  if (f.path === "tax.taxClass") return Number(v);
  if (f.path === "bank.iban" || f.path === "bank.bic") return v.replace(/\s/g, "").toUpperCase();
  if (f.path === "tax.taxId" || f.path === "sv.svNumber") return v.replace(/[\s/]/g, "").toUpperCase();
  if ((f.path === "exitDate" || f.path === "sv.insurerId") && !v) return null;
  return v;
}
const NUMBER_DEFAULT = { "tax.childAllowances": 0, "tax.monthlyAllowance": 0, "tax.monthlyAddition": 0, "sv.numberOfChildren": 0, "sv.childrenUnder25": 0 };

/** Werte eines Formulars in eine Kopie der Personalakte übernehmen (nur sichtbare Felder) */
function readFields(form, fields, base, errs) {
  const next = structuredClone(base);
  // Beschäftigungsart zuerst: sie setzt die passenden SV-Schlüssel, danach gelten die einzelnen Felder
  const type = fields.find((f) => f.path === "employment.employmentType");
  if (type) { const v = fv(form, type.path); if (v && v !== base.employment.employmentType) C.applyEmploymentTypeDefaults(next, v); else next.employment.employmentType = v; }
  for (const f of fields) {
    if (f === type || !form.elements[f.path] || form.elements[f.path].closest("[hidden]")) continue;
    C.setPath(next, f.path, readField(form, f, errs) ?? NUMBER_DEFAULT[f.path] ?? null);
  }
  if (next.employment.payType === "HOURLY") next.employment.monthlySalary = null; else next.employment.hourlyWage = null;
  return next;
}
const sectionOf = (key) => C.EMPLOYEE_SECTIONS.find((s) => s.key === key);

/** Fehlende Angaben als Formularfelder (Monatsgehalt/Stundenlohn gemeinsam mit der Vergütungsart) */
function missingFields(e) {
  const paths = [];
  for (const g of C.employeeGaps(S(), e)) {
    if (/^employment\.(monthlySalary|hourlyWage)$/.test(g.field)) paths.push("employment.payType", "employment.monthlySalary", "employment.hourlyWage");
    else if (C.FIELD_BY_PATH.has(g.field)) paths.push(g.field);
  }
  return [...new Set(paths)].map((p) => C.FIELD_BY_PATH.get(p));
}

/** Bearbeitungsformular für einen Bereich bzw. für alle fehlenden Angaben */
function sectionForm(e, key) {
  const missing = key === "fehlt", s = missing ? null : sectionOf(key);
  const fields = missing ? missingFields(e) : s.fields, main = fields.filter((f) => missing || !f.rare), rare = missing ? [] : fields.filter((f) => f.rare);
  const from = C.defaultValidFrom(S(), e.id), value = (f) => C.getPath(C.asOf(e, from || st.today), f.path);
  const bad = new Set(C.employeeProblems(S(), e).map((p) => p.field));
  const draw = (f) => `<div data-when="${esc(f.path)}" style="${f.wide ? "grid-column:span 2" : ""}"${f.when && !f.when(e) ? " hidden" : ""}>${editField({ ...f, wide: false }, value(f), bad.has(f.path))}</div>`;
  return `<form data-form="akte" data-key="${key}" data-guard novalidate class="stack">
    <div class="note err errors" hidden></div>
    <div class="grid g2">${main.map(draw).join("")}</div>
    ${rare.length ? `<details class="grp"${rare.some((f) => bad.has(f.path)) ? " open" : ""}><summary>Weitere Angaben</summary><div class="grid g2">${rare.map(draw).join("")}</div></details>` : ""}
    ${s?.validity ? `<div class="grid g2">${datef("validFrom", "Änderung gültig ab", from, { hint: from ? `Bis ${deDate(prevDay(from))} ist bereits abgerechnet` : "leer = Berichtigung, gilt von Beginn an" })}</div>` : ""}
    <div class="row"><button class="btn pri" type="submit">Speichern</button>${btn("editEnd", "Abbrechen")}</div></form>`;
}
const prevDay = (iso) => { const d = new Date(`${iso}T12:00:00Z`); d.setUTCDate(d.getUTCDate() - 1); return d.toISOString().slice(0, 10); };

/** Abhängige Felder ein- und ausblenden, sobald sich eine Auswahl ändert */
CHANGES.akte = (t) => {
  const form = t.form, e = emp(st.ui.emp), key = form.dataset.key;
  if (!t.matches("select,input[type=checkbox]")) return;
  const fields = key === "fehlt" ? missingFields(e) : sectionOf(key).fields;
  const next = readFields(form, fields, C.masterOnly(e), []);
  if (t.name === "employment.employmentType") for (const f of fields) if (f.path !== t.name && f.path !== "entryDate" && form.elements[f.path] && /^(sv\.|tax\.(minijob|shortTerm)|employment\.payType)/.test(f.path)) {
    const el = form.elements[f.path], v = C.getPath(next, f.path);
    if (el.type === "checkbox") el.checked = !!v; else el.value = v ?? "";
  }
  for (const box of form.querySelectorAll("[data-when]")) { const f = fields.find((x) => x.path === box.dataset.when); box.hidden = !!f.when && !f.when(next); }
};
FORMS.akte = (form) => guarded(async () => {
  const id = st.ui.emp, key = form.dataset.key, errs = [], from = fv(form, "validFrom");
  const fields = key === "fehlt" ? missingFields(emp(id)) : sectionOf(key).fields;
  const base = C.masterOnly(C.asOf(emp(id), from || st.today));
  const next = readFields(form, fields, base, errs);
  if (!errs.length) for (const f of C.checkEmployee(S(), next, id)) errs.push([f.field, f.message]);
  if (showErrors(form, errs)) return;
  const settled = C.defaultValidFrom(S(), id);
  const diffs = await tx((s, m) => C.updateEmployee(s, id, next, m, { validFrom: from }), (d) => (!d.length ? "Keine Änderungen." : `Gespeichert${from && d.some((x) => C.hasValidity(x.id)) ? ` – gültig ab ${deDate(from)}` : ""}.`));
  if (diffs.some((d) => C.hasValidity(d.id)) && settled && (!from || from < settled)) toast(`Gespeichert. Abgeschlossene Abrechnungen bis ${deDate(prevDay(settled))} bleiben unverändert – falls nötig dort eine Korrektur anlegen.`);
  st.ui.edit = key === "fehlt" && missingFields(emp(id)).length && diffs.length ? "fehlt" : null;
  render();
});
ACTIONS.edit = async (el) => {
  if (st.dirty && !(await ask("Nicht gespeicherte Eingaben verwerfen?", "", "Verwerfen"))) return;
  st.dirty = false;
  st.ui.edit = el.dataset.key;
  render();
  const form = document.querySelector('form[data-form="akte"]');
  form?.scrollIntoView({ block: "nearest" });
  form?.querySelector("input,select")?.focus();
};
ACTIONS.editEnd = () => { st.dirty = false; st.ui.edit = null; render(); };

// ------------------------------------------------------------------ Personalakte
const TABS = [["akte", "Personalakte"], ["urlaub", "Urlaub und Fehlzeiten"], ["abr", "Lohnabrechnungen"], ["dok", "Dokumente"], ["verlauf", "Änderungen"]];

function profile(e) {
  const tab = st.ui.tab ?? "akte", gaps = C.employeeGaps(S(), e), bad = C.employeeProblems(S(), e);
  const docs = S().documents.filter((d) => d.employeeId === e.id).length;
  const actions = btn("abrFor", "Abrechnen", { cls: "pri", data: { id: e.id }, off: e.archived }) + btn("pickFiles", "Dokument hinzufügen", { ico: "plus", data: { emp: e.id } })
    + btn("maExport", "Exportieren", { data: { id: e.id, sets: "employees,payHistory,payslips,vacation" } }) + btn("maArch", e.archived ? "Reaktivieren" : "Archivieren", { data: { id: e.id, on: e.archived ? 0 : 1 } }) + trash("maDel", { id: e.id }, "Mitarbeiter löschen");
  return `<button type="button" class="link" data-act="nav" data-v="ma" style="margin-bottom:10px">Alle Mitarbeiter</button>
  <div class="head"><div><h1>${esc(empName(e))}</h1><p>Personalnummer ${esc(e.personnelNumber)} ${stateChip(e)}</p></div><div class="row">${actions}</div></div>
  ${bad.length ? `<div class="note err" style="margin-bottom:12px">${bad.map((b) => esc(b.message)).join("<br>")}</div>` : ""}
  ${gaps.length && st.ui.edit !== "fehlt" ? `<div class="note ${gaps.some((g) => g.level === "ABRECHNUNG") ? "warn" : ""} row" style="margin-bottom:12px"><span class="sp">Es fehlt noch: ${esc(gaps.map((g) => g.label).join(", "))}</span>${missingFields(e).length ? btn("edit", "Mitarbeiterdaten vervollständigen", { cls: "sm", data: { key: "fehlt" } }) : btn("rec", "Krankenkasse öffnen", { cls: "sm", data: { type: "insurer", id: e.sv.insurerId } })}</div>` : ""}
  ${st.ui.edit === "fehlt" && missingFields(e).length ? `<div class="card sec" style="margin-bottom:14px"><header><h2>Fehlende Angaben ergänzen</h2></header>${sectionForm(e, "fehlt")}</div>` : ""}
  <div class="tabs">${seg("tab", tab, TABS.map(([k, t]) => [k, k === "dok" && docs ? `${t} (${docs})` : t]))}</div>
  ${PROFILE[tab](e, gaps)}`;
}
ACTIONS.tab = (el) => go("ma", { tab: el.dataset.v });
ACTIONS.showSource = () => { st.ui.src = !st.ui.src; render(); };
const PROFILE = {};

PROFILE.akte = (e, gaps) => `<div class="akte"><div class="stack">
    ${C.EMPLOYEE_SECTIONS.map((s) => sectionCard(e, s, gaps)).join("")}
    ${btn("showSource", st.ui.src ? "Herkunft der Angaben ausblenden" : "Herkunft der Angaben anzeigen", { cls: "sm" })}
  </div><aside class="sideinfo">${sideInfo(e)}</aside></div>`;

function sectionCard(e, s, gaps) {
  if (st.ui.edit === s.key) return `<section class="card sec"><header><h2>${esc(s.title)}</h2></header>${sectionForm(e, s.key)}</section>`;
  const need = new Set(gaps.filter((g) => C.FIELD_BY_PATH.get(g.field)?.section === s.key).map((g) => g.field));
  const shown = s.fields.filter((f) => {
    if (f.when && !f.when(e)) return false;
    const v = C.getPath(e, f.path);
    if (f.kind === "check") return !!v;
    if (f.path === "sv.numberOfChildren" || f.path === "tax.childAllowances") return true;
    if (f.path === "sv.childrenUnder25") return !!e.sv.numberOfChildren;
    return need.has(f.path) || !(v === null || v === undefined || v === "" || v === 0) || f.path === "sv.insurerId";
  });
  const keys = ["sv.kvKey", "sv.rvKey", "sv.avKey", "sv.pvKey"];
  const list = shown.filter((f) => !keys.includes(f.path));
  const rows = list.map((f) => `<div class="${f.wide ? "w" : ""}"><dt>${esc(f.label)}</dt><dd>${need.has(f.path) ? chip("fehlt", "warn") : esc(valueText(e, f)) || "–"}${st.ui.src ? sourceText(e, f) : ""}</dd></div>`);
  if (s.key === "sv") rows.push(`<div><dt>Beitragsgruppe (KV RV AV PV)</dt><dd>${esc(e.sv.kvKey + e.sv.rvKey + e.sv.avKey + e.sv.pvKey)}</dd></div>`);
  return `<section class="card sec"><header><h2>${esc(s.title)}</h2>${btn("edit", "Bearbeiten", { cls: "sm", ico: "edit", data: { key: s.key } })}</header>
    <dl class="kv">${rows.join("")}</dl>${s.validity ? periodList(e, s.key) : ""}</section>`;
}
function valueText(e, f) {
  const v = C.getPath(e, f.path);
  if (f.kind === "check") return v ? "ja" : "nein";
  if (f.kind === "eur") return v === null || v === undefined ? "" : eur(v);
  if (f.kind === "date") return deDate(v);
  if (f.path === "sv.insurerId") return insurerName(v) || (e.sv.kvKey === "0" && !e.tax.minijobFlatTax && !e.tax.shortTermFlatTax ? "privat versichert" : "");
  if (f.kind === "select") return C.fieldOptions(S(), f).find(([k]) => k === String(v ?? ""))?.[1] ?? String(v ?? "");
  if (f.path === "bank.iban") return v ? C.formatIban(v) : "";
  return deNum(v);
}
function sourceText(e, f) {
  const h = C.fieldSource(S(), e.id, f.column);
  if (!h) return "";
  const file = C.originName(S(), h);
  return `<span class="src">${h.source === "IMPORT" ? `Import${file ? ` „${esc(file)}“` : ""}` : "manuell"}, ${esc(C.dateTime(h.at))}${h.validFrom ? `, gültig ab ${deDate(h.validFrom)}` : ""}</span>`;
}
/** Stände eines Bereichs mit Gültigkeit (z. B. Vergütungshistorie) */
const BLOCK_OF = { gehalt: "employment", beschaeftigung: "employment", steuer: "tax", sv: "sv", kasse: "sv" };
const PERIOD_TEXT = {
  gehalt: (v) => (v.payType === "HOURLY" ? `${eur(v.hourlyWage)} je Stunde` : eur(v.monthlySalary)),
  beschaeftigung: (v) => [C.EMPLOYMENT_TYPES[v.employmentType], v.weeklyHours ? `${deNum(v.weeklyHours)} Std./Woche` : "", v.vacationDaysPerYear ? `${deNum(v.vacationDaysPerYear)} Urlaubstage` : ""].filter(Boolean).join(", "),
  steuer: (v) => [`Steuerklasse ${v.taxClass || "unbekannt"}`, `Kinderfreibeträge ${deNum(v.childAllowances)}`, C.DENOMINATIONS[v.denomination] ?? ""].filter(Boolean).join(", "),
  sv: (v) => `Kinder ${v.numberOfChildren}, Beitragsgruppe ${v.kvKey}${v.rvKey}${v.avKey}${v.pvKey}`,
  kasse: (v) => insurerName(v.insurerId) || "keine gesetzliche Kasse",
};
function periodList(e, key) {
  const block = BLOCK_OF[key], text = PERIOD_TEXT[key], all = C.blockPeriods(e, block);
  // Stände, die sich nur in einem anderen Bereich unterscheiden, zusammenfassen
  const list = all.filter((p, i) => i === 0 || text(p.value) !== text(all[i - 1].value));
  if (list.length < 2) return "";
  const current = [...list].reverse().find((p) => p.validFrom <= st.today) ?? list[0];
  return `<details class="grp" style="margin-top:12px"${key === "gehalt" ? " open" : ""}><summary>${key === "gehalt" ? "Vergütungshistorie" : "Frühere und künftige Stände"}</summary><div><ul class="list">
    ${[...list].reverse().map((p) => `<li><span>${p.validFrom ? `ab ${deDate(p.validFrom)}` : "von Beginn an"}: <b>${esc(text(p.value))}</b></span>${p === current ? chip("gilt heute", "ok") : p.validFrom > st.today ? chip("künftig") : ""}${p !== list[0] && all.filter((x) => x.validFrom === p.validFrom).length ? trash("periodDel", { block, from: p.validFrom }, "Stand entfernen") : ""}</li>`).join("")}</ul></div></details>`;
}
ACTIONS.periodDel = async (el) => {
  const { block, from } = el.dataset;
  if (!(await ask(`Stand ab ${deDate(from)} entfernen?`, "Danach gilt wieder der vorherige Stand. Abgeschlossene Abrechnungen bleiben unverändert."))) return;
  await guarded(async () => {
    await tx((s, m) => {
      const e = s.employees.find((x) => x.id === st.ui.emp);
      const p = C.blockPeriods(e, block).find((x) => x.validFrom === from);
      const text = PERIOD_TEXT[{ employment: "gehalt", tax: "steuer", sv: "kasse" }[block]](p.value);
      C.removePeriod(e, block, from, st.today);
      C.log(s, m, { entity: "employee", entityId: e.id, employeeId: e.id, label: C.employeeName(e), field: block, header: { employment: "Vergütung und Beschäftigung", tax: "Steuerdaten", sv: "Sozialversicherung" }[block], from: `ab ${deDate(from)}: ${text}`, to: "Stand entfernt" });
    }, "Stand entfernt.");
    render();
  });
};

function sideInfo(e) {
  const y = Number(st.today.slice(0, 4)), v = C.vacationAccount(S(), e, y), total = v.entitlement + v.carryOver;
  const last = S().payslips.filter((p) => p.employeeId === e.id && p.status === "ABGESCHLOSSEN").sort((a, b) => b.year - a.year || b.month - a.month)[0];
  const docs = S().documents.filter((d) => d.employeeId === e.id).sort((a, b) => b.uploadedAt.localeCompare(a.uploadedAt));
  const log = C.historyOf(S(), "employee", e.id).slice(0, 5);
  return `<div class="card"><h2>Urlaubskonto ${y}</h2><div>${unknownVacation(e) ? `${deNum(v.taken)} Tage eingetragen, Anspruch noch offen` : `<b style="font-size:20px">${deNum(v.remaining)}</b> von ${deNum(total)} Tagen übrig`}</div><div class="bar"><i style="width:${total ? Math.min(100, (v.taken / total) * 100) : 0}%"></i></div><button type="button" class="link" data-act="tab" data-v="urlaub">Urlaub öffnen</button></div>
  <div class="card"><h2>Letzte Abrechnung</h2>${last ? `<p>${MONTHS[last.month - 1]} ${last.year}: <b>${eur(last.result.net.payout)}</b> ausgezahlt</p><button type="button" class="link" data-act="rec" data-type="payslip" data-id="${esc(last.id)}">Abrechnung öffnen</button>` : '<p class="muted" style="margin:0">Noch keine abgeschlossene Abrechnung.</p>'}</div>
  <div class="card"><h2>Dokumente</h2>${docs.length ? `<ul class="list">${docs.slice(0, 5).map((d) => `<li><button type="button" class="link" data-act="docOpen" data-id="${esc(d.id)}">${esc(d.name)}</button><span class="muted">${esc(C.DOCUMENT_KINDS[d.kind])}</span></li>`).join("")}</ul>` : '<p class="muted" style="margin:0">Keine Dokumente abgelegt.</p>'}</div>
  <div class="card"><h2>Letzte Änderungen</h2><ul class="list">${log.map((h) => `<li><span>${esc(h.header)}<br><span class="muted">${esc(C.dateTime(h.at))}</span></span></li>`).join("")}</ul><button type="button" class="link" data-act="tab" data-v="verlauf" style="margin-top:8px">Alle Änderungen</button></div>`;
}

PROFILE.urlaub = (e) => absencePanel(e);
PROFILE.abr = (e) => {
  const list = S().payslips.filter((p) => p.employeeId === e.id).sort((a, b) => b.year - a.year || b.month - a.month || b.version - a.version);
  const years = [...new Set(list.filter((p) => p.status === "ABGESCHLOSSEN").map((p) => p.year))];
  return `${years.length ? `<div class="row" style="margin-bottom:12px">${years.map((y) => btn("lohnkonto", `Lohnkonto ${y} (PDF)`, { cls: "sm", data: { id: e.id, y } })).join("")}</div>` : ""}
  ${list.length ? slipTable(list, { person: false }) : empty("Noch keine Abrechnungen", "Abrechnungen dieses Mitarbeiters erscheinen hier.", btn("abrFor", "Jetzt abrechnen", { cls: "pri", data: { id: e.id } }))}`;
};
PROFILE.dok = (e) => {
  const list = S().documents.filter((d) => d.employeeId === e.id).sort((a, b) => b.uploadedAt.localeCompare(a.uploadedAt));
  return `${dropZone({ emp: e.id, title: "Dokument zu dieser Akte hinzufügen", text: "Fragebogen, Arbeitsvertrag, Gehaltsänderung, Steuer- oder SV-Bescheinigung als PDF oder Foto. Erkannte Angaben werden erst nach Ihrer Prüfung übernommen." })}
  <div style="margin-top:14px">${list.length ? docTable(list, { person: false }) : ""}</div>`;
};
PROFILE.verlauf = (e) => historyTable(C.historyOf(S(), "employee", e.id));

/** Verlaufstabelle: was, bisher, neu, wann, woher, wer */
function historyTable(list, o = {}) {
  if (!list.length) return empty("Noch keine Änderungen", "Änderungen erscheinen hier mit Zeitpunkt, Herkunft und Benutzer.");
  const shown = list.slice(0, st.ui.histAll ? 5000 : 100);
  return `<div class="tbl cards"><table><thead><tr><th>Zeitpunkt</th>${o.who ? "<th>Datensatz</th>" : ""}<th>Angabe</th><th>Bisher</th><th>Neu</th><th>Herkunft</th><th>Benutzer</th></tr></thead><tbody>
    ${shown.map((h) => { const file = C.originName(S(), h); return `<tr class="nosel"><td class="muted">${esc(C.dateTime(h.at))}</td>${o.who ? `<td>${esc(h.label)}</td>` : ""}<td><b>${esc(h.header)}</b>${h.validFrom ? `<div class="sub">gültig ab ${deDate(h.validFrom)}</div>` : ""}</td><td data-l="Bisher">${esc(h.from)}</td><td data-l="Neu">${esc(h.to)}</td>
      <td data-l="Herkunft">${esc(C.SOURCE_LABEL[h.source])}${file ? (h.importId && S().imports.some((r) => r.id === h.importId) ? ` <button type="button" class="link" data-act="rec" data-type="import" data-id="${esc(h.importId)}">${esc(file)}</button>` : `: ${esc(file)}`) : ""}</td><td data-l="Benutzer">${esc(h.user)}</td></tr>`; }).join("")}
  </tbody></table></div>${list.length > shown.length ? `<div class="row" style="margin-top:12px">${btn("histAll", `Alle ${list.length} anzeigen`)}</div>` : ""}`;
}
ACTIONS.histAll = () => { st.ui.histAll = true; render(); };
