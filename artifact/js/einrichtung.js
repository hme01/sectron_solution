/* Einrichtung: Firma und Krankenkassen */
"use strict";

// ------------------------------------------------------------------ Firma
VIEWS.firma = () => {
  const c = S().company ?? { federalState: "HE", u1Participation: false }, logo = c.logoId && S().logos[c.logoId];
  return `${head("Firma", "Erscheint als Absender auf jeder Lohnabrechnung.", S().company ? btn("expSets", "Exportieren", { ico: "exp", data: { sets: "company" } }) : "")}
  <form data-form="firma" data-guard class="stack" novalidate>
    <div class="note err errors" hidden></div>
    <fieldset><legend>Unternehmen</legend><div class="grid g3">
      ${field("name", "Firmenname", c.name, { span: 2 })}${field("legalForm", "Rechtsform", c.legalForm, { ph: "GmbH" })}
      ${field("managingDirector", "Geschäftsführung", c.managingDirector, { span: 2 })}${sel("federalState", "Bundesland der Betriebsstätte", c.federalState, C.FEDERAL_STATES)}
      ${field("street", "Straße und Hausnummer", c.street, { span: 2 })}${field("zip", "PLZ", c.zip, { mode: "numeric" })}
      ${field("city", "Ort", c.city)}${field("phone", "Telefon", c.phone)}${field("email", "E-Mail", c.email)}</div></fieldset>
    <fieldset><legend>Behörden</legend><div class="grid g3">
      ${field("betriebsnummer", "Betriebsnummer", c.betriebsnummer, { mode: "numeric", hint: "8 Ziffern (Bundesagentur für Arbeit)" })}${field("taxNumber", "Steuernummer", c.taxNumber)}${field("taxOffice", "Finanzamt", c.taxOffice)}
      ${chk("u1Participation", "Teilnahme am Umlageverfahren U1 (bis 30 Beschäftigte)", c.u1Participation, { span: 3 })}</div></fieldset>
    <fieldset><legend>Bankverbindung der Firma</legend><div class="grid g3">
      ${field("iban", "IBAN", c.iban ? C.formatIban(c.iban) : "", { span: 2 })}${field("bic", "BIC", c.bic)}${field("bankName", "Bank", c.bankName)}</div></fieldset>
    <fieldset><legend>Logo auf der Abrechnung</legend><div class="row">
      ${logo ? `<img src="${esc(logo)}" alt="Firmenlogo" style="max-height:48px;max-width:220px;background:#fff;padding:4px;border-radius:6px">` : '<span class="muted">Kein Logo – die Abrechnung bleibt im neutralen Standardlayout.</span>'}
      <span class="sp"></span><label class="btn sm" style="margin:0">Logo wählen …<input type="file" accept="image/png,image/jpeg" data-change="logo" hidden></label>${logo ? btn("logoDel", "Logo entfernen", { cls: "sm dan" }) : ""}
    </div><p class="muted" style="margin:8px 0 0;font-size:13px">PNG oder JPEG, höchstens 1 MB. Größe und Ausrichtung unter „PDF-Vorlage“.</p></fieldset>
    <div class="row"><button class="btn pri" type="submit">Firmendaten speichern</button></div>
  </form>`;
};
const noSpace = (v) => v.replace(/\s/g, "").toUpperCase();
FORMS.firma = (form) => guarded(async () => {
  const errs = [], g = (n) => fv(form, n), c = { ...(S().company ?? {}) };
  for (const k of ["name", "legalForm", "managingDirector", "federalState", "street", "zip", "city", "phone", "email", "betriebsnummer", "taxNumber", "taxOffice", "u1Participation", "bankName"]) c[k] = g(k);
  c.iban = noSpace(g("iban"));
  c.bic = noSpace(g("bic"));
  if (!c.name) errs.push(["name", "Bitte den Firmennamen angeben."]);
  if (c.zip && !C.isValidGermanZip(c.zip)) errs.push(["zip", "Die PLZ hat 5 Ziffern."]);
  if (c.betriebsnummer && !C.isValidBetriebsnummer(c.betriebsnummer)) errs.push(["betriebsnummer", "Die Betriebsnummer hat 8 Ziffern."]);
  if (c.iban && !C.isValidIban(c.iban)) errs.push(["iban", "Die IBAN ist ungültig (Prüfziffer stimmt nicht)."]);
  if (c.bic && !C.isValidBic(c.bic)) errs.push(["bic", "Der BIC ist ungültig."]);
  if (showErrors(form, errs)) return;
  await tx((s, m) => C.saveCompany(s, c, m), "Firmendaten gespeichert.");
  render();
});
/** Alte Logos bleiben, solange abgeschlossene Abrechnungen darauf verweisen */
const dropLogo = (s, id) => { if (id && !s.payslips.some((p) => p.company?.logoDocumentId === id)) delete s.logos[id]; };
CHANGES.logo = (t) => guarded(async () => {
  const file = t.files?.[0];
  if (!file) return;
  if (!/^image\/(png|jpeg)$/.test(file.type)) throw new C.UserError("Bitte ein PNG- oder JPEG-Bild wählen.");
  if (file.size > 1024 * 1024) throw new C.UserError("Das Logo ist größer als 1 MB.");
  if (!S().company) throw new C.UserError("Bitte zuerst die Firmendaten speichern.");
  if (st.dirty) throw new C.UserError("Bitte zuerst die geänderten Firmendaten speichern.");
  const url = await new Promise((resolve, reject) => { const r = new FileReader(); r.onload = () => resolve(r.result); r.onerror = () => reject(new C.UserError("Das Bild konnte nicht gelesen werden.")); r.readAsDataURL(file); });
  await tx((s, m) => { const old = s.company.logoId, id = C.newId("logo"); s.logos[id] = url; C.saveCompany(s, { ...s.company, logoId: id }, m); dropLogo(s, old); }, "Logo gespeichert.");
  render();
});
ACTIONS.logoDel = () => guarded(async () => { await tx((s, m) => { const old = s.company.logoId; C.saveCompany(s, { ...s.company, logoId: null }, m); dropLogo(s, old); }, "Logo entfernt."); render(); });

// ------------------------------------------------------------------ Krankenkassen
const membersOf = (id) => S().employees.filter((e) => e.sv.insurerId === id && !e.archived);
VIEWS.kk = () => {
  const list = [...S().insurers].sort((a, b) => a.name.localeCompare(b.name, "de")), id = st.ui.kkEdit;
  for (const x of chosen("kk")) if (!list.some((i) => i.id === x)) selection("kk").delete(x);
  if (id) { const i = id === "neu" ? { id: "", name: "" } : list.find((x) => x.id === id); if (i) return insurerView(i); st.ui.kkEdit = null; }
  const pct = (v) => (v === null || v === undefined ? "" : `${deNum(v)} %`);
  return `${head("Krankenkassen", "Zusatzbeitrag und Umlagesätze laut Satzung der Kasse.", btn("nav", "Importieren", { ico: "imp", data: { v: "imp" } }) + (list.length ? btn("expSets", "Exportieren", { ico: "exp", data: { sets: "insurers" } }) : "") + btn("kkEdit", "Neue Krankenkasse", { cls: "pri", ico: "plus", data: { id: "neu" } }))}
  ${bulkBar("kk", btn("kkDel", "Löschen", { cls: "sm dan", ico: "pk" }))}
  ${list.length ? `<div class="tbl cards"><table><thead><tr><th class="c">${checkAll("kk", list.map((i) => i.id))}</th><th>Krankenkasse</th><th>Betriebsnummer</th><th class="n">Zusatzbeitrag</th><th class="n">U1</th><th class="n">U2</th><th class="n">Mitarbeiter</th><th></th></tr></thead><tbody>
    ${list.map((i) => { const r = C.currentRates(i, st.today); return `<tr class="click" tabindex="0" data-act="kkEdit" data-id="${esc(i.id)}"><td class="c">${checkOne("kk", i.id, i.name)}</td><td><b>${esc(i.name)}</b>${i.incomplete ? ` ${chip("Beitragssätze fehlen", "warn")}` : ""}</td><td data-l="Betriebsnummer">${esc(i.betriebsnummer ?? "")}</td><td class="n" data-l="Zusatzbeitrag">${i.incomplete ? "" : pct(r.additionalRate)}</td><td class="n" data-l="U1">${i.incomplete ? "" : pct(r.u1Rate)}</td><td class="n" data-l="U2">${i.incomplete ? "" : pct(r.u2Rate)}</td><td class="n" data-l="Mitarbeiter">${membersOf(i.id).length}</td><td class="a">${trash("kkDel", { id: i.id }, `${i.name} löschen`)}</td></tr>`; }).join("")}</tbody></table></div>`
  : empty("Noch keine Krankenkassen", "Zusatzbeitrag und Umlagesätze fließen in die Berechnung ein. Beim Import von Mitarbeitern werden fehlende Kassen automatisch angelegt.", btn("kkEdit", "Neue Krankenkasse", { cls: "pri", data: { id: "neu" } }))}`;
};
const RATE_FIELDS = [["additionalRate", "Zusatzbeitrag, %", 10], ["u1Rate", "Umlage U1, %", 10], ["u2Rate", "Umlage U2, %", 10]];
const RATE_MORE = [["generalRate", "Allgemeiner Beitragssatz, %", 30, "leer = gesetzlicher Satz"], ["insolvencyRate", "Insolvenzgeldumlage, %", 5, "leer = gesetzlicher Satz"], ["u1Reimbursement", "Erstattung U1, %", 100, "nur Dokumentation"]];
function periodRow(r, k) {
  return `<div class="grid g4" data-rate="${k}" style="border-top:1px solid var(--line);padding-top:12px;align-items:start">${datef(`r.${k}.validFrom`, "Gültig ab", r.validFrom)}${datef(`r.${k}.validTo`, "Gültig bis", r.validTo ?? "", { hint: "leer = unbefristet" })}${RATE_FIELDS.map(([f, l]) => numf(`r.${k}.${f}`, l, r[f])).join("")}${RATE_MORE.slice(0, 2).map(([f, l]) => numf(`r.${k}.${f}`, l, r[f])).join("")}<div style="padding-top:26px">${btn("rateDel", "Zeitraum entfernen", { cls: "sm dan", data: { k } })}</div></div>`;
}
function insurerView(i) {
  const blank = !i.id || i.incomplete, docs = S().documents.filter((d) => d.insurerId === i.id && i.id), people = i.id ? membersOf(i.id).sort(byName) : [];
  return `<button type="button" class="link" data-act="nav" data-v="kk" style="margin-bottom:10px">Alle Krankenkassen</button>
  ${head(i.id ? i.name : "Neue Krankenkasse", "", i.id ? trash("kkDel", { id: i.id }, "Krankenkasse löschen") : "")}
  <form data-form="kk" data-id="${esc(i.id)}" data-guard class="stack" novalidate><div class="note err errors" hidden></div>
    <fieldset><legend>Krankenkasse</legend><div class="grid g3">${field("name", "Name", i.name, { span: 2, focus: !i.id })}${field("betriebsnummer", "Betriebsnummer der Kasse", i.betriebsnummer, { mode: "numeric" })}
      ${RATE_FIELDS.map(([f, l]) => numf(f, l, blank ? "" : i[f], { hint: f === "additionalRate" ? "z. B. 2,9" : "" })).join("")}</div>
      <details class="grp" style="margin-top:12px"><summary>Weitere Angaben</summary><div class="grid g3">${RATE_MORE.map(([f, l, , h]) => numf(f, l, i[f], { hint: h })).join("")}${field("ik", "Institutionskennzeichen", i.ik, { mode: "numeric" })}${field("note", "Bemerkung", i.note, { span: 2 })}</div></details></fieldset>
    <fieldset><legend>Beitragssätze nach Zeitraum</legend><p class="muted" style="font-size:13.5px;margin:0 0 10px">Nur nötig, wenn sich Sätze ändern. Ohne passenden Zeitraum gelten die Angaben oben. Abgeschlossene Abrechnungen bleiben unverändert.</p>
      <div id="rates" class="stack">${(i.rates ?? []).map((r, k) => periodRow(r, k)).join("")}</div><div style="margin-top:10px">${btn("rateAdd", "Zeitraum hinzufügen", { cls: "sm", ico: "plus" })}</div></fieldset>
    <div class="row"><button class="btn pri" type="submit">Speichern</button>${btn("nav", "Abbrechen", { data: { v: "kk" } })}</div></form>
  ${i.id ? `<div class="grid g2" style="margin-top:16px"><div class="card"><h2>Mitarbeiter</h2>${people.length ? `<ul class="list">${people.map((e) => `<li><button type="button" class="link" data-act="rec" data-type="employee" data-id="${esc(e.id)}">${esc(empName(e))}</button></li>`).join("")}</ul>` : '<p class="muted" style="margin:0">Niemand zugeordnet.</p>'}</div>
    <div class="card"><h2>Schreiben und Dokumente</h2>${docs.length ? `<ul class="list">${docs.map((d) => `<li><button type="button" class="link" data-act="docOpen" data-id="${esc(d.id)}">${esc(d.name)}</button></li>`).join("")}</ul>` : '<p class="muted" style="margin:0">Keine Dokumente abgelegt.</p>'}</div></div>` : ""}`;
}
ACTIONS.kkEdit = (el) => go("kk", { kkEdit: el.dataset.id });
let rateKey = 1000;
ACTIONS.rateAdd = () => {
  const form = document.querySelector("form[data-form=kk]"), errs = [];
  // neue Zeile mit den bisherigen Sätzen vorbelegen
  const now = Object.fromEntries(RATE_FIELDS.map(([f, l]) => [f, parseNum(fv(form, f), l, errs)]));
  document.getElementById("rates").insertAdjacentHTML("beforeend", periodRow({ validFrom: "", ...now }, rateKey++));
  document.querySelector(`[data-rate="${rateKey - 1}"] input`).focus();
  st.dirty = true;
};
ACTIONS.rateDel = (el) => { el.closest("[data-rate]").remove(); st.dirty = true; };
FORMS.kk = (form) => guarded(async () => {
  const errs = [], g = (n) => fv(form, n), id = form.dataset.id, old = S().insurers.find((x) => x.id === id);
  const rates = (prefix, list, req) => Object.fromEntries(list.map(([f, l, max]) => [f, parseNum(g(prefix + f), l.replace(", %", ""), errs, { name: prefix + f, min: 0, max, req: req && f === "additionalRate" })]));
  // Name ohne Sätze ist erlaubt; die fehlenden Sätze erscheinen als Aufgabe
  const empty = RATE_FIELDS.every(([f]) => !g(f)), base = rates("", RATE_FIELDS, !empty);
  const next = { ...(old ?? {}), id, name: g("name"), betriebsnummer: noSpace(g("betriebsnummer")), additionalRate: base.additionalRate ?? 0, u1Rate: base.u1Rate ?? 0, u2Rate: base.u2Rate ?? 0, incomplete: empty, ...rates("", RATE_MORE), ik: g("ik") || null, note: g("note") || null, rates: [] };
  if (!next.name) errs.push(["name", "Bitte den Namen angeben."]);
  if (next.betriebsnummer && !C.isValidBetriebsnummer(next.betriebsnummer)) errs.push(["betriebsnummer", "Die Betriebsnummer hat 8 Ziffern."]);
  for (const box of form.querySelectorAll("[data-rate]")) {
    const p = `r.${box.dataset.rate}.`, before = old?.rates?.[Number(box.dataset.rate)], r = { ...rates(p, RATE_FIELDS, true), ...rates(p, RATE_MORE.slice(0, 2)) };
    if (!g(`${p}validFrom`)) errs.push([`${p}validFrom`, "Bitte angeben, ab wann der Zeitraum gilt."]);
    if (g(`${p}validTo`) && g(`${p}validTo`) < g(`${p}validFrom`)) errs.push([`${p}validTo`, "Das Ende liegt vor dem Beginn."]);
    next.rates.push({ ...(before ?? { u1Reimbursement: null }), ...r, u1Rate: r.u1Rate ?? 0, u2Rate: r.u2Rate ?? 0, validFrom: g(`${p}validFrom`), validTo: g(`${p}validTo`) || null });
  }
  next.rates.sort((a, b) => a.validFrom.localeCompare(b.validFrom));
  for (const [k, r] of next.rates.entries()) if (k && next.rates[k - 1].validFrom === r.validFrom) errs.push([null, `Es gibt zwei Zeiträume ab ${deDate(r.validFrom)}.`]);
  if (showErrors(form, errs)) return;
  try { await tx((s, m) => C.saveInsurer(s, next, m), "Krankenkasse gespeichert."); }
  catch (e) { if (!(e instanceof C.UserError)) throw e; showErrors(form, [["name", e.message]]); return; }
  go("kk", HOME);
});
ACTIONS.kkDel = async (el) => {
  const ids = el.dataset.id ? [el.dataset.id] : chosen("kk"), n = S().employees.filter((e) => ids.includes(e.sv.insurerId)).length;
  if (!(await ask(ids.length === 1 ? `${S().insurers.find((i) => i.id === ids[0]).name} löschen?` : `${ids.length} Krankenkassen löschen?`, n ? `${count(n, "Mitarbeiter ist", "Mitarbeiter sind")} dort versichert und ${n === 1 ? "braucht" : "brauchen"} danach eine neue Krankenkasse.` : "Es ist niemand zugeordnet."))) return;
  await guarded(async () => { await txDelete((s, m) => C.deleteInsurers(s, ids, m), ids.length === 1 ? "Krankenkasse gelöscht." : `${ids.length} Krankenkassen gelöscht.`); selection("kk").clear(); st.ui.kkEdit = null; render(); });
};
