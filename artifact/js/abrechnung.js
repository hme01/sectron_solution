/* Lohnabrechnung: Monatsübersicht, Einzelabrechnung, Abschluss, Korrektur, Archiv */
"use strict";

const pdfName = (p) => `${p.year}-${pad(p.month)}_${C.payslipPerson(S(), p).personnelNumber}_${(C.payslipPerson(S(), p).name.split(",")[0] || "").replace(/[^\wÄÖÜäöüß-]+/g, "")}_v${p.version}.pdf`;
const slipRel = (p) => C.payslipFile(p) || `Abrechnungen/${p.year}/${pdfName(p)}`;
const slipById = (id) => S().payslips.find((p) => p.id === id);

function periodPicker() {
  const ys = []; for (let y = Math.min(...C.PARAM_YEARS); y <= Math.max(...C.PARAM_YEARS); y++) ys.push(y);
  if (!ys.includes(st.ui.year)) ys.push(st.ui.year);
  return `<div class="f"><label for="pMonth">Monat</label><select id="pMonth" data-ui="month" data-num>${opts(MONTHS.map((n, i) => [i + 1, n]), st.ui.month)}</select></div>
    <div class="f"><label for="pYear">Jahr</label><select id="pYear" data-ui="year" data-num>${opts(ys.map((y) => [y, y]), st.ui.year)}</select></div>`;
}

// ------------------------------------------------------------------ Monatsübersicht
VIEWS.abr = () => {
  if (st.ui.slip) return slipView();
  const { year: y, month: m } = st.ui;
  const rows = S().employees.filter((e) => !e.archived && (employedIn(e, y, m) || !e.entryDate)).sort(byName).map((e) => ({ e, p: latestSlip(e.id, y, m), gaps: C.payrollGaps(S(), e, y, m) }));
  const fin = rows.filter((r) => r.p?.status === "ABGESCHLOSSEN"), tot = (k) => fin.reduce((a, r) => a + k(r.p.result), 0);
  const open = rows.filter((r) => !r.p && !r.gaps.length).length;
  return `${head(`Abrechnung ${MONTHS[m - 1]} ${y}`, `${count(rows.length, "Mitarbeiter", "Mitarbeiter")}, ${fin.length} abgeschlossen`, open ? btn("draftAll", `Entwürfe für alle anlegen (${open})`, { cls: "pri" }) : "")}
  <div class="filter">${periodPicker()}</div>
  ${!S().company ? `<div class="note warn row" style="margin-bottom:14px"><span class="sp">Bitte zuerst die Firmendaten erfassen.</span>${btn("nav", "Firma öffnen", { cls: "sm", data: { v: "firma" } })}</div>` : ""}
  ${rows.length ? `<div class="tbl cards"><table><thead><tr><th>Mitarbeiter</th><th>Status</th><th class="n">Brutto</th><th class="n">Steuern</th><th class="n">SV AN</th><th class="n">Auszahlung</th><th class="n">AG-Kosten</th><th></th></tr></thead><tbody>
    ${rows.map(({ e, p, gaps }) => {
      const r = p?.result, blocked = !p && gaps.length;
      return `<tr class="nosel${blocked ? "" : " click"}"${blocked ? "" : ` tabindex="0" data-act="abrFor" data-id="${esc(e.id)}"`}><td><b>${esc(empName(e))}</b><div class="sub">${esc(e.personnelNumber)}${e.employment.employmentType ? ` · ${esc(C.EMPLOYMENT_TYPES[e.employment.employmentType])}` : ""}</div></td>
      <td>${blocked ? `${chip("Angaben fehlen", "warn")}<div class="sub">${esc(gaps.join(", "))}</div>` : slipChip(p)}${r && C.hasBlockingIssues(r) ? ` ${chip("blockiert", "err")}` : ""}</td>
      <td class="n" data-l="Brutto">${r ? eur(r.totals.grossTotal) : ""}</td><td class="n" data-l="Steuern">${r ? eur(r.tax.total) : ""}</td><td class="n" data-l="SV AN">${r ? eur(r.sv.employeeTotal) : ""}</td><td class="n" data-l="Auszahlung">${r ? eur(r.net.payout) : ""}</td><td class="n" data-l="AG-Kosten">${r ? eur(r.employer.totalCost) : ""}</td>
      <td class="a">${blocked ? btn("task", "Ergänzen", { cls: "sm", data: { kind: "PAYROLL", id: e.id } }) : p?.status === "ENTWURF" ? trash("slipDel", { id: p.id }, "Entwurf löschen") : ""}</td></tr>`;
    }).join("")}
  </tbody>${fin.length ? `<tfoot><tr><td colspan="2">Summe abgeschlossen (${fin.length})</td><td class="n">${eur(tot((r) => r.totals.grossTotal))}</td><td class="n">${eur(tot((r) => r.tax.total))}</td><td class="n">${eur(tot((r) => r.sv.employeeTotal))}</td><td class="n">${eur(tot((r) => r.net.payout))}</td><td class="n">${eur(tot((r) => r.employer.totalCost))}</td><td></td></tr></tfoot>` : ""}</table></div>`
  : empty("Niemand abzurechnen", `Im ${MONTHS[m - 1]} ${y} ist kein aktiver Mitarbeiter beschäftigt.`, btn("maNew", "Mitarbeiter anlegen"))}`;
};

/** Neuer Entwurf: eingetragene Abwesenheiten des Monats sind bereits übernommen */
function newDraft(store, employeeId, year, month) {
  const a = C.monthAbsences(store, employeeId, year, month);
  return { id: C.newId("abr"), employeeId, year, month, version: 1, status: "ENTWURF", input: { time: { ...C.defaultTime(), vacationDays: a.URLAUB, sickDays: a.KRANK, otherAbsenceDays: a.SONSTIGES }, manualItems: [] } };
}
ACTIONS.abrFor = (el) => guarded(async () => {
  const { year: y, month: m } = st.ui, id = el.dataset.id, ex = latestSlip(id, y, m);
  if (ex) return go("abr", { ...HOME, slip: ex.id });
  const e = emp(id);
  if (!employedIn(e, y, m)) { if (!e.entryDate) return openRecord("employee", id, { edit: "fehlt" }); toast(`${empName(e)} ist im ${MONTHS[m - 1]} ${y} nicht beschäftigt. Bitte einen anderen Monat wählen.`, "warn"); return go("abr", HOME); }
  const gaps = C.payrollGaps(S(), e, y, m);
  if (gaps.length) { toast(`Noch nicht abrechenbar, es fehlt: ${gaps.join(", ")}.`, "warn"); return completeRecord(id); }
  const p = await tx((s) => { const d = newDraft(s, id, y, m); s.payslips.push(d); return d; });
  go("abr", { ...HOME, slip: p.id });
});
ACTIONS.draftAll = () => guarded(async () => {
  const { year: y, month: m } = st.ui;
  await tx((s) => {
    let n = 0, calc = 0;
    for (const e of s.employees.filter((x) => !x.archived && employedIn(x, y, m) && !latestSlip(x.id, y, m) && !C.payrollGaps(s, x, y, m).length)) {
      let p = newDraft(s, e.id, y, m);
      if (e.employment.payType === "SALARY") { try { p = C.calculate(s, p); calc++; } catch (err) { if (!(err instanceof C.UserError)) throw err; } }
      s.payslips.push(p); n++;
    }
    return { n, calc };
  }, ({ n, calc }) => `${count(n, "Entwurf", "Entwürfe")} angelegt, ${calc} davon berechnet.${n > calc ? " Bei Stundenlohn bitte die Stunden erfassen." : ""}`);
  render();
});

// ------------------------------------------------------------------ Einzelabrechnung
const TIME_FIELDS = [["regularHours", "Arbeitsstunden", "bei Stundenlohn"], ["overtimeHours", "Überstunden", ""], ["vacationDays", "Urlaubstage", ""], ["sickDays", "Krankheitstage", ""],
  ["sundayHours", "Sonntagsstunden", ""], ["holidayHours", "Feiertagsstunden", ""], ["nightHours", "Nachtstunden", ""], ["otherAbsenceDays", "Sonstige Fehltage", "nur Dokumentation"],
  ["sundayPercent", "Sonntagszuschlag %", ""], ["holidayPercent", "Feiertagszuschlag %", ""], ["nightPercent", "Nachtzuschlag %", ""], ["overtimePercent", "Überstundenzuschlag %", ""]];

function slipView() {
  const p = slipById(st.ui.slip);
  if (!p) { st.ui.slip = null; return VIEWS.abr(); }
  const e = emp(p.employeeId), who = C.payslipPerson(S(), p), r = p.result, draft = p.status === "ENTWURF", stale = C.isStale(S(), p);
  const blocking = r ? C.hasBlockingIssues(r) : false, warnings = r ? r.issues.filter((i) => i.level === "WARNING").length : 0;
  const newer = slipsOf(p.employeeId, p.year, p.month).find((v) => v.version > p.version);
  const later = S().payslips.filter((x) => x.employeeId === p.employeeId && x.status === "ABGESCHLOSSEN" && (x.year > p.year || (x.year === p.year && x.month > p.month))).length;
  const types = C.manualWageTypes(), items = p.input.manualItems ?? [];
  const planned = draft && e ? C.monthAbsences(S(), e.id, p.year, p.month) : null, t = p.input.time;
  const differs = planned && (planned.URLAUB !== (t.vacationDays ?? 0) || planned.KRANK !== (t.sickDays ?? 0) || planned.SONSTIGES !== (t.otherAbsenceDays ?? 0)) && (planned.URLAUB || planned.KRANK || planned.SONSTIGES);
  const pay = e && C.asOf(e, C.monthEnd(p.year, p.month)).employment;
  return `<button type="button" class="link" data-act="nav" data-v="abr" style="margin-bottom:10px">Monatsübersicht</button>
  <div class="head"><div><h1>${esc(who.name)} · ${MONTHS[p.month - 1]} ${p.year}</h1><p>${slipChip(p)} Abrechnung ${esc(C.payslipNumber(S(), p))}${p.correctionReason ? ` · Korrektur: ${esc(p.correctionReason)}` : ""}</p></div>
    <div class="row">${e ? btn("rec", "Personalakte", { data: { type: "employee", id: e.id } }) : chip("Personalakte gelöscht", "off")}${draft ? trash("slipDel", { id: p.id }, "Entwurf löschen") : ""}</div></div>
  ${newer ? `<div class="note warn row" style="margin-bottom:14px"><span class="sp">Es gibt eine neuere Version (${newer.version}).</span>${btn("rec", "Öffnen", { cls: "sm", data: { type: "payslip", id: newer.id } })}</div>` : ""}
  ${draft ? `<form data-form="slip" data-guard class="stack" novalidate>
    <div class="note err errors" hidden></div>
    ${differs ? `<div class="note row"><span class="sp">Eingetragene Abwesenheiten im ${MONTHS[p.month - 1]}: ${[planned.URLAUB ? `${deNum(planned.URLAUB)} Urlaub` : "", planned.KRANK ? `${deNum(planned.KRANK)} Krankheit` : "", planned.SONSTIGES ? `${deNum(planned.SONSTIGES)} sonstige` : ""].filter(Boolean).join(", ")} (Tage)</span>${btn("absenceTake", "Übernehmen", { cls: "sm" })}</div>` : ""}
    <fieldset><legend>Zeiten und Fehlzeiten</legend>
      <p class="muted">${pay?.payType === "SALARY" ? `Monatsgehalt ${eur(pay.monthlySalary)} wird automatisch angesetzt (bei Teilmonat anteilig).` : `Stundenlohn ${eur(pay?.hourlyWage)} × Arbeitsstunden; Urlaub und Krankheit werden mit dem Stundensatz fortgezahlt.`}</p>
      <div class="grid g4">${TIME_FIELDS.map(([k, l, h]) => numf(`t.${k}`, l, t[k], { hint: h })).join("")}</div></fieldset>
    <fieldset><legend>Weitere Lohnarten</legend>
      ${items.length ? `<div class="tbl"><table><thead><tr><th>Lohnart</th><th>Bezeichnung</th><th class="n">Menge</th><th class="n">Satz (€)</th><th class="n">Betrag (€)</th><th></th></tr></thead><tbody>
      ${items.map((it, i) => `<tr><td style="min-width:200px"><select name="i.${i}.code" aria-label="Lohnart">${opts(types.map((w) => [w.code, `${w.code} ${w.name}`]), it.code)}</select></td>
        <td style="min-width:160px"><input type="text" name="i.${i}.name" value="${esc(it.name)}" aria-label="Bezeichnung"></td>${["quantity", "rate", "amount"].map((k) => `<td style="min-width:90px"><input type="text" name="i.${i}.${k}" value="${deNum(it[k])}" inputmode="decimal" aria-label="${{ quantity: "Menge", rate: "Satz", amount: "Betrag" }[k]}" style="text-align:right"></td>`).join("")}
        <td>${trash("itemDel", { i }, "Zeile entfernen")}</td></tr>`).join("")}</tbody></table></div>` : '<p class="muted">Keine – z. B. Prämie, Weihnachtsgeld, Fahrtkostenzuschuss, Vorschuss.</p>'}
      <div class="row" style="margin-top:10px"><select id="newItem" aria-label="Lohnart hinzufügen" style="max-width:360px">${opts(types.map((w) => [w.code, `${w.code} ${w.name}`]), "")}</select>${btn("itemAdd", "Hinzufügen", { cls: "sm" })}<span class="muted" style="font-size:13px">Betrag leer lassen = Menge × Satz.</span></div>
    </fieldset>
    <div class="row"><button class="btn pri" type="submit">Berechnen</button>${r ? btn("preview", "Entwurf als PDF ansehen") : ""}</div>
  </form>` : ""}
  ${r ? resultBlock(p, r) : ""}
  ${draft && r ? `<div class="card stack" style="margin-top:14px"><h2>Abschließen</h2>
    ${stale ? '<div class="note warn">Stamm- oder Firmendaten wurden nach der Berechnung geändert – bitte neu berechnen.</div>' : ""}
    ${blocking ? '<div class="note err">Dieser Fall wird nicht unterstützt oder enthält Fehler (siehe Hinweise) und kann nicht abgeschlossen werden.</div>' : ""}
    ${warnings ? `<label class="chk"><input type="checkbox" id="ack">Ich habe ${warnings === 1 ? "den Warnhinweis" : `die ${warnings} Warnhinweise`} geprüft.</label>` : ""}
    <p class="muted">Abgeschlossene Abrechnungen sind unveränderlich. Änderungen danach sind nur als Korrektur (neue Version) möglich.</p>
    <div class="row">${btn("finalize", "Abrechnung abschließen", { cls: "acc", off: stale || blocking })}</div></div>` : ""}
  ${!draft ? `<div class="card stack" style="margin-top:14px"><h2>Abgeschlossen am ${esc(C.dateTime(p.finalizedAt))}</h2>
    <div class="row">${btn("slipPdf", "PDF öffnen", { cls: "pri", data: { id: p.id } })}${btn("slipShow", "Im Ordner zeigen", { data: { id: p.id } })}</div>
    <p class="muted mono" style="margin:0">SHA-256 ${esc(p.pdfSha256 ?? "")}</p>
    ${p.status === "ABGESCHLOSSEN" && !newer && e ? `<form data-form="correct" class="stack" novalidate style="margin-top:8px"><div class="note err errors" hidden></div>
      ${later ? `<div class="note warn">${later === 1 ? "Eine spätere Abrechnung ist" : `${later} spätere Abrechnungen sind`} bereits abgeschlossen. Nach einer Korrektur ggf. auch diese korrigieren (Jahreswerte).</div>` : ""}
      ${field("reason", "Korrekturgrund", "", { ph: "z. B. Stunden nachträglich geändert" })}
      <div class="row"><button class="btn" type="submit">Korrektur anlegen (Version ${p.version + 1})</button></div></form>` : ""}
  </div>` : ""}`;
}

function resultBlock(p, r) {
  return `<div class="card stack" style="margin-top:14px"><div class="row"><h2 style="margin:0">Ergebnis</h2><span class="sp"></span><span class="muted" style="font-size:13px">Berechnet ${p.calculatedAt ? esc(C.dateTime(p.calculatedAt)) : ""} · ${r.tax.papName ? `PAP ${esc(r.tax.papName)}` : "Pauschsteuer"} · BGRS ${esc(r.sv.contributionGroupKey)}</span></div>
    <div class="sum"><div><span>Gesamtbrutto</span><b>${eur(r.totals.grossTotal)}</b></div><div><span>Steuern (LSt ${eur(r.tax.incomeTax + r.tax.incomeTaxOther)})</span><b>${eur(r.tax.total)}</b></div>
      <div><span>Sozialversicherung AN</span><b>${eur(r.sv.employeeTotal)}</b></div><div class="pay"><span>Auszahlung</span><b>${eur(r.net.payout)}</b></div>
      <div><span>Nettoentgelt</span><b>${eur(r.net.netEarnings)}</b></div><div><span>SV Arbeitgeber</span><b>${eur(r.sv.employerTotal)}</b></div>
      <div><span>Umlagen / Pauschsteuer</span><b>${eur(r.employer.additionalCosts)}</b></div><div><span>Gesamtkosten Arbeitgeber</span><b>${eur(r.employer.totalCost)}</b></div></div>
    <div class="tbl"><table><thead><tr><th>Lohnart</th><th>Bezeichnung</th><th class="n">Menge</th><th class="n">Satz</th><th class="n">Betrag</th><th>St / SV</th></tr></thead><tbody>
      ${r.lines.map((l) => `<tr><td>${esc(l.code)}</td><td>${esc(l.name)}</td><td class="n">${l.quantity != null ? deNum(l.quantity) + (l.unit === "STD" ? " Std" : l.unit === "TAG" ? " Tg" : "") : ""}</td><td class="n">${l.rate != null ? eur(l.rate) : ""}${l.percent != null ? ` · ${deNum(l.percent)} %` : ""}</td><td class="n">${eur(l.amount)}</td><td>${esc(l.taxFlag)} / ${esc(l.svFlag)}</td></tr>`).join("")}
    </tbody></table></div>
    <div class="grid g2"><div class="tbl"><table><tbody>
      <tr><td>Lohnsteuer</td><td class="n">${eur(r.tax.incomeTax + r.tax.incomeTaxOther)}</td></tr><tr><td>Solidaritätszuschlag</td><td class="n">${eur(r.tax.solidarity + r.tax.solidarityOther)}</td></tr>
      <tr><td>Kirchensteuer${r.tax.churchRate ? ` (${deNum(r.tax.churchRate)} %)` : ""}</td><td class="n">${eur(r.tax.churchTax + r.tax.churchTaxOther)}</td></tr></tbody></table></div>
      <div class="tbl"><table><thead><tr><th>Zweig</th><th class="n">Brutto</th><th class="n">AN</th><th class="n">AG</th></tr></thead><tbody>
      ${[["KV", r.sv.kv], ["RV", r.sv.rv], ["AV", r.sv.av], ["PV", r.sv.pv]].map(([n, c]) => `<tr><td>${n}</td><td class="n">${eur(c.gross)}</td><td class="n">${eur(c.employee)}</td><td class="n">${eur(c.employer)}</td></tr>`).join("")}
      </tbody></table></div></div>
    ${r.issues.length ? `<div><h3>Hinweise</h3><ul class="issues">${r.issues.map((i) => `<li class="${esc(i.level)}"><b>${{ BLOCKING: "Fehler", WARNING: "Warnung", INFO: "Hinweis" }[i.level]}:</b> ${esc(i.message)}</li>`).join("")}</ul></div>` : ""}
    ${r.explanation?.length ? `<details><summary style="cursor:pointer;font-weight:600">Rechenweg anzeigen</summary><ul style="margin:8px 0 0;padding-left:20px;font-size:14px">${r.explanation.map((x) => `<li>${esc(x)}</li>`).join("")}</ul></details>` : ""}
  </div>`;
}

function readTime(form, errs) {
  const time = {};
  for (const [k, l] of TIME_FIELDS) time[k] = parseNum(fv(form, `t.${k}`), l, errs, { name: `t.${k}`, min: 0, max: k.endsWith("Percent") ? 300 : k.endsWith("Days") ? 31 : 744 }) ?? 0;
  return time;
}
function readItems(form, p, errs, strict = true) {
  const cat = Object.fromEntries(C.DEFAULT_WAGE_TYPES.map((w) => [w.code, w]));
  return (p.input.manualItems ?? []).map((it, i) => {
    const code = fv(form, `i.${i}.code`) || it.code, w = cat[code];
    const num = (k, label) => parseNum(fv(form, `i.${i}.${k}`), `Zeile ${i + 1}, ${label}`, errs, { name: `i.${i}.${k}` });
    const quantity = num("quantity", "Menge"), rate = num("rate", "Satz"), amount = num("amount", "Betrag");
    if (strict && amount === null && (quantity === null || rate === null)) errs.push([`i.${i}.amount`, `Zeile ${i + 1}: Betrag oder Menge und Satz angeben.`]);
    const name = fv(form, `i.${i}.name`) || w.name;
    return { ...itemOf(w), name: it.code !== code && it.name === cat[it.code]?.name ? w.name : name, quantity, rate, amount };
  });
}
const itemOf = (w) => ({ code: w.code, name: w.name, category: w.category, unit: w.unit, quantity: null, rate: null, percent: null, amount: null, taxTreatment: w.taxTreatment, svTreatment: w.svTreatment, isAutomatic: false });
/** Eingaben des Formulars in den Entwurf im Speicher übernehmen (vor dem Neuzeichnen) */
function keepInput(change) {
  const p = slipById(st.ui.slip), form = document.querySelector("form[data-form=slip]");
  p.input = { time: readTime(form, []), manualItems: readItems(form, p, [], false) };
  change(p.input);
  render();
  st.dirty = true;
}
ACTIONS.itemAdd = () => { const code = document.getElementById("newItem").value; keepInput((i) => i.manualItems.push(itemOf(C.DEFAULT_WAGE_TYPES.find((w) => w.code === code)))); };
ACTIONS.itemDel = (el) => keepInput((i) => i.manualItems.splice(Number(el.dataset.i), 1));
ACTIONS.absenceTake = () => { const p = slipById(st.ui.slip), a = C.monthAbsences(S(), p.employeeId, p.year, p.month); keepInput((i) => Object.assign(i.time, { vacationDays: a.URLAUB, sickDays: a.KRANK, otherAbsenceDays: a.SONSTIGES })); };
FORMS.slip = (form) => guarded(async () => {
  const id = st.ui.slip, errs = [], p = slipById(id), input = { time: readTime(form, errs), manualItems: readItems(form, p, errs) };
  if (showErrors(form, errs)) return;
  try {
    const done = await tx((s) => { const k = s.payslips.findIndex((x) => x.id === id); s.payslips[k] = C.calculate(s, { ...s.payslips[k], input }); return s.payslips[k]; });
    toast(C.hasBlockingIssues(done.result) ? "Berechnet – bitte die Fehlerhinweise beachten." : "Berechnet.", C.hasBlockingIssues(done.result) ? "warn" : "ok");
  } catch (e) {
    if (!(e instanceof C.UserError)) throw e;
    showErrors(form, [[null, e.message]]);
    return;
  }
  render();
  document.querySelector(".sum")?.scrollIntoView({ block: "center" });
});
ACTIONS.preview = () => guarded(async () => {
  const p = slipById(st.ui.slip);
  openFile(await st.files.write(st.files.join(st.files.dirs.preview, `ENTWURF_${pdfName(p)}`), await C.renderPdf(S(), p, { draft: true })));
});
ACTIONS.slipDel = async (el) => {
  const p = slipById(el.dataset.id), draft = p.status === "ENTWURF";
  if (!(await ask(draft ? "Entwurf löschen?" : "Abrechnung löschen?", `${esc(C.payslipPerson(S(), p).name)}, ${MONTHS[p.month - 1]} ${p.year}.${draft ? "" : " Die Aufbewahrungsfrist ist abgelaufen."}`))) return;
  await guarded(async () => { await txDelete((s, m) => C.deletePayslips(s, [p.id], m), draft ? "Entwurf gelöscht." : "Abrechnung gelöscht."); st.ui.slip = null; render(); });
};
ACTIONS.finalize = () => guarded(async () => {
  const p = slipById(st.ui.slip);
  if (st.dirty) throw new C.UserError("Die Eingaben wurden geändert. Bitte zuerst neu berechnen.");
  if (!p.result) throw new C.UserError("Bitte zuerst berechnen.");
  if (C.isStale(S(), p)) throw new C.UserError("Stamm- oder Firmendaten wurden geändert. Bitte neu berechnen.");
  if (C.hasBlockingIssues(p.result)) throw new C.UserError("Die Abrechnung enthält Fehler und kann nicht abgeschlossen werden.");
  if (p.result.issues.some((i) => i.level === "WARNING") && !document.getElementById("ack")?.checked) throw new C.UserError("Bitte bestätigen, dass die Warnhinweise geprüft wurden.");
  const rel = `Abrechnungen/${p.year}/${pdfName(p)}`;
  await tx(async (s, m) => {
    const x = s.payslips.find((q) => q.id === p.id);
    // Vorlage und Urlaubsstand einfrieren: die PDF bleibt reproduzierbar, auch wenn sich später etwas ändert
    x.template = s.template ? structuredClone(s.template) : null;
    x.vacation = C.vacationSummary(s, x);
    const bytes = await C.renderPdf(s, x, { draft: false, finalizedAt: m.at, template: x.template });
    await st.files.writeRel(rel, bytes);
    x.pdfFile = rel;
    x.pdfSha256 = await C.sha256Hex(bytes);
    x.status = "ABGESCHLOSSEN";
    x.finalizedAt = m.at;
    const old = s.payslips.find((q) => q.id === x.supersedesId);
    if (old) old.status = "KORRIGIERT";
    C.log(s, m, { entity: "payslip", entityId: x.id, employeeId: x.employeeId, label: C.payslipNumber(s, x), field: "status", header: `Abrechnung ${pad(x.month)}/${x.year}`, from: "Entwurf", to: x.version > 1 ? `Korrektur Version ${x.version} abgeschlossen` : "abgeschlossen" });
  }, "Abrechnung abgeschlossen, PDF abgelegt.");
  render();
  openFile(st.files.rel(rel));
});
/** Pfad der PDF; fehlt sie, wird sie aus der gespeicherten Abrechnung identisch neu erzeugt */
async function ensurePdf(p) {
  const rel = slipRel(p);
  if (!(await st.files.existsRel(rel))) {
    await st.files.writeRel(rel, await C.renderPdf(S(), p, { draft: false, finalizedAt: p.finalizedAt }));
    toast("Die PDF fehlte im Ordner und wurde aus der gespeicherten Abrechnung neu erzeugt.");
  }
  return rel;
}
ACTIONS.slipPdf = (el) => guarded(async () => { openFile(st.files.rel(await ensurePdf(slipById(el.dataset.id)))); });
ACTIONS.slipShow = (el) => guarded(async () => { await st.files.reveal(st.files.rel(await ensurePdf(slipById(el.dataset.id)))); });
FORMS.correct = (form) => guarded(async () => {
  const reason = fv(form, "reason");
  if (showErrors(form, reason.length < 5 ? [["reason", "Bitte den Grund der Korrektur kurz angeben."]] : [])) return;
  const p = slipById(st.ui.slip);
  const c = await tx((s) => { const d = { id: C.newId("abr"), employeeId: p.employeeId, year: p.year, month: p.month, version: p.version + 1, status: "ENTWURF", supersedesId: p.id, correctionReason: reason.slice(0, 500), input: structuredClone(p.input) }; s.payslips.push(d); return d; }, `Korrektur Version ${p.version + 1} angelegt.`);
  go("abr", { ...HOME, slip: c.id });
});

// ------------------------------------------------------------------ Archiv
/** Tabelle von Abrechnungen (Archiv, Personalakte) */
function slipTable(list, o = {}) {
  return `<div class="tbl cards"><table><thead><tr>${o.person === false ? "" : "<th>Mitarbeiter</th>"}<th>Monat</th><th>Nummer</th><th>Status</th><th class="n">Brutto</th><th class="n">Auszahlung</th><th></th></tr></thead><tbody>
    ${list.map((p) => {
      const who = C.payslipPerson(S(), p), free = p.status === "ENTWURF" || C.retentionOf(S(), p.employeeId, emp(p.employeeId)?.exitDate)?.bound === false;
      return `<tr class="nosel click" tabindex="0" data-act="rec" data-type="payslip" data-id="${esc(p.id)}">${o.person === false ? "" : `<td><b>${esc(who.name)}</b>${who.exists ? "" : ` ${chip("Personalakte gelöscht", "off")}`}</td>`}<td>${MONTHS[p.month - 1]} ${p.year}</td><td class="muted">${esc(C.payslipNumber(S(), p))}</td><td>${slipChip(p)}</td>
      <td class="n" data-l="Brutto">${p.result ? eur(p.result.totals.grossTotal) : ""}</td><td class="n" data-l="Auszahlung">${p.result ? eur(p.result.net.payout) : ""}</td><td class="a">${p.status !== "ENTWURF" ? ibtn("slipPdf", "open", "PDF öffnen", { id: p.id }) : ""}${free ? trash("slipDel", { id: p.id }) : ""}</td></tr>`;
    }).join("")}</tbody></table></div>`;
}
VIEWS.arch = () => {
  const done = S().payslips.filter((p) => p.status !== "ENTWURF"), years = [...new Set(done.map((p) => p.year))].sort((a, b) => b - a), y = st.ui.archYear ?? "", q = (st.ui.archQ ?? "").toLowerCase();
  const list = done.filter((p) => (!y || p.year === Number(y)) && (!q || `${C.payslipPerson(S(), p).name} ${C.payslipNumber(S(), p)} ${MONTHS[p.month - 1]} ${p.year}`.toLowerCase().includes(q)))
    .sort((a, b) => b.year - a.year || b.month - a.month || C.payslipPerson(S(), a).name.localeCompare(C.payslipPerson(S(), b).name, "de") || b.version - a.version);
  return `${head("Archiv", "Abgeschlossene Abrechnungen. Sie bleiben auch erhalten, wenn ein Mitarbeiter gelöscht wird.", done.length ? btn("expPdfs", "Alle PDFs als ZIP", { ico: "exp" }) : "")}
  ${done.length ? `<div class="filter"><div class="f w"><label for="archQ">Suchen</label><input type="text" id="archQ" data-live="archQ" value="${esc(st.ui.archQ ?? "")}" placeholder="Name, Abrechnungsnummer, Monat" autocomplete="off"></div>
    <div class="f"><label for="archYear">Jahr</label><select id="archYear" data-ui="archYear">${opts([["", "Alle"], ...years.map((x) => [x, x])], y)}</select></div></div>
  ${list.length ? slipTable(list) : '<div class="card empty">Keine Treffer.</div>'}
  <p class="muted" style="margin-top:12px;font-size:13px">Lohnunterlagen sind aufbewahrungspflichtig. Löschen ist deshalb erst nach Ablauf der Frist möglich; bis dahin sind Änderungen nur als Korrektur vorgesehen.</p>`
  : empty("Noch keine abgeschlossenen Abrechnungen", "Abgeschlossene Abrechnungen erscheinen hier mit ihrer PDF.", btn("nav", "Zur Abrechnung", { data: { v: "abr" } }))}`;
};
