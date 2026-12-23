/* Urlaub und Fehlzeiten: Konten aller Mitarbeiter, Einträge, Übertrag */
"use strict";

/** Ohne Angabe der Urlaubstage lässt sich kein Resturlaub nennen */
const unknownVacation = (e) => (e.employment.vacationDaysPerYear ?? null) === null;

VIEWS.url = () => {
  const y = st.ui.urlYear ?? st.ui.year, people = S().employees.filter((e) => !e.archived && (!e.exitDate || e.exitDate >= `${y}-01-01`)).sort(byName);
  const years = [...new Set([y, st.ui.year - 1, st.ui.year, st.ui.year + 1])].sort((a, b) => b - a);
  const rows = people.map((e) => ({ e, v: C.vacationAccount(S(), e, y) }));
  return `${head("Urlaub", "Genommene Tage kommen aus abgeschlossenen Abrechnungen, geplante aus den Einträgen.", btn("absNew", "Abwesenheit eintragen", { cls: "pri", ico: "plus", off: !people.length }))}
  <div class="filter"><div class="f"><label for="urlYear">Jahr</label><select id="urlYear" data-ui="urlYear" data-num>${opts(years.map((x) => [x, x]), y)}</select></div></div>
  ${rows.length ? `<div class="tbl cards"><table><thead><tr><th>Mitarbeiter</th><th class="n">Anspruch</th><th class="n">Übertrag</th><th class="n">Genommen</th><th class="n">Geplant</th><th class="n">Rest</th></tr></thead><tbody>
    ${rows.map(({ e, v }) => { const open = unknownVacation(e); return `<tr class="nosel click" tabindex="0" data-act="rec" data-type="employee" data-id="${esc(e.id)}" data-tab="urlaub"><td><b>${esc(empName(e))}</b></td><td class="n" data-l="Anspruch">${open ? chip("Urlaubstage fehlen", "warn") : deNum(v.entitlement)}</td><td class="n" data-l="Übertrag">${deNum(v.carryOver)}</td><td class="n" data-l="Genommen">${deNum(v.taken - v.planned)}</td><td class="n" data-l="Geplant">${deNum(v.planned)}</td><td class="n" data-l="Rest"><b>${open ? "–" : v.remaining < 0 ? chip(deNum(v.remaining), "err") : deNum(v.remaining)}</b></td></tr>`; }).join("")}</tbody></table></div>` : empty("Noch keine Mitarbeiter", "Urlaubskonten entstehen automatisch mit jedem Mitarbeiter.", btn("maNew", "Mitarbeiter anlegen"))}
  <h2 style="margin:24px 0 10px">Einträge ${y}</h2>${absenceTable(S().absences.filter((a) => a.from.slice(0, 4) <= String(y) && a.to.slice(0, 4) >= String(y)), true)}`;
};

function absenceTable(list, person) {
  if (!list.length) return '<div class="card empty">Keine Einträge.</div>';
  return `<div class="tbl cards"><table><thead><tr>${person ? "<th>Mitarbeiter</th>" : ""}<th>Art</th><th>Zeitraum</th><th class="n">Tage</th><th>Notiz</th><th></th></tr></thead><tbody>
    ${[...list].sort((a, b) => b.from.localeCompare(a.from)).map((a) => `<tr class="nosel click" tabindex="0" data-act="absEdit" data-id="${esc(a.id)}">${person ? `<td><b>${esc(emp(a.employeeId) ? empName(emp(a.employeeId)) : "")}</b></td>` : ""}<td>${chip(C.ABSENCE_TYPES[a.type], { URLAUB: "ok", KRANK: "warn", SONSTIGES: "off" }[a.type])}</td><td>${deDate(a.from)}${a.to !== a.from ? ` – ${deDate(a.to)}` : ""}</td><td class="n" data-l="Tage">${deNum(a.days)}</td><td>${esc(a.note ?? "")}</td><td class="a">${trash("absDel", { id: a.id }, "Eintrag löschen")}</td></tr>`).join("")}</tbody></table></div>`;
}

/** Bereich „Urlaub und Fehlzeiten“ der Personalakte */
function absencePanel(e) {
  const y = st.ui.urlYear ?? Number(st.today.slice(0, 4)), v = C.vacationAccount(S(), e, y), list = S().absences.filter((a) => a.employeeId === e.id);
  const kv = (l, n) => `<div><span>${l}</span><b>${deNum(n)}</b></div>`;
  return `<div class="filter"><div class="f"><label for="urlYear">Jahr</label><select id="urlYear" data-ui="urlYear" data-num>${opts([...new Set([y, st.ui.year - 1, st.ui.year, st.ui.year + 1])].sort((a, b) => b - a).map((x) => [x, x]), y)}</select></div><span class="sp"></span>${btn("carryOver", "Resturlaub aus Vorjahr ändern", { data: { id: e.id, y } })}${btn("absNew", "Abwesenheit eintragen", { cls: "pri", ico: "plus", data: { emp: e.id } })}</div>
  ${unknownVacation(e) ? '<div class="note warn" style="margin-bottom:12px">Die Urlaubstage pro Jahr fehlen noch (Personalakte, Beschäftigung und Vertrag). Bis dahin ist der Resturlaub nicht aussagekräftig.</div>' : ""}
  <div class="sum" style="margin-bottom:14px">${kv("Anspruch", v.entitlement)}${kv(`Übertrag aus ${y - 1}`, v.carryOver)}${kv("Genommen und geplant", v.taken)}<div class="pay"><span>Rest</span><b>${deNum(v.remaining)}</b></div></div>
  <div class="tbl" style="margin-bottom:14px"><table><thead><tr>${MONTHS.map((m) => `<th class="n">${m.slice(0, 3)}</th>`).join("")}</tr></thead><tbody><tr>${v.months.map((m) => `<td class="n"${m.settled ? "" : ' style="color:var(--soft)"'}>${m.days ? deNum(m.days) : "–"}</td>`).join("")}</tr></tbody></table></div>
  <p class="muted" style="font-size:13px">Urlaubstage je Monat; abgerechnete Monate zählen nach der Abrechnung, die übrigen nach den Einträgen unten.</p>
  ${absenceTable(list, false)}`;
}

async function absenceDialog(a) {
  const isNew = !a.id;
  let auto = isNew;
  const saved = await dialog({
    title: isNew ? "Abwesenheit eintragen" : "Eintrag bearbeiten",
    body: `<div class="grid g2">${sel("employeeId", "Mitarbeiter", a.employeeId, empOptions(a.employeeId ? null : "– bitte wählen –", (e) => !e.archived || e.id === a.employeeId), { span: 2 })}${sel("type", "Art", a.type, C.ABSENCE_TYPES, { span: 2 })}
      ${datef("from", "Von", a.from)}${datef("to", "Bis", a.to)}${numf("days", "Arbeitstage", a.days || "", { hint: "Montag bis Freitag; Feiertage bitte abziehen" })}${field("note", "Notiz", a.note)}</div>`,
    onReady: (form) => {
      const calc = () => { const f = fv(form, "from"), t = fv(form, "to"); if (auto && f && t && t >= f) form.elements.days.value = deNum(C.weekdays(f, t)); };
      form.elements.from.onchange = () => { if (!fv(form, "to") || fv(form, "to") < fv(form, "from")) form.elements.to.value = fv(form, "from"); auto = true; calc(); };
      form.elements.to.onchange = () => { auto = true; calc(); };
      form.elements.days.oninput = () => { auto = false; };
    },
    submit: async (form) => {
      const errs = [], days = parseNum(fv(form, "days"), "Arbeitstage", errs, { name: "days", req: true, min: 0.5, max: 366 });
      if (!fv(form, "employeeId")) errs.unshift(["employeeId", "Bitte einen Mitarbeiter wählen."]);
      if (!fv(form, "from")) errs.unshift(["from", "Bitte den Beginn angeben."]);
      if (showErrors(form, errs)) return undefined;
      const next = { id: a.id ?? "", employeeId: fv(form, "employeeId"), type: fv(form, "type"), from: fv(form, "from"), to: fv(form, "to") || fv(form, "from"), days, note: fv(form, "note") };
      return tx((s, m) => C.saveAbsence(s, next, m), "Gespeichert.");
    },
  });
  if (!saved) return;
  render();
  const settled = S().payslips.some((p) => p.employeeId === saved.employeeId && p.status === "ABGESCHLOSSEN" && C.absenceDaysInMonth(saved, p.year, p.month) > 0);
  if (settled) toast("Gespeichert. Für diesen Zeitraum gibt es bereits eine abgeschlossene Abrechnung – sie bleibt unverändert. Falls nötig dort eine Korrektur anlegen.", "warn");
}
ACTIONS.absNew = (el) => absenceDialog({ employeeId: el.dataset.emp ?? "", type: "URLAUB", from: "", to: "", days: "" });
ACTIONS.absEdit = (el) => absenceDialog(S().absences.find((a) => a.id === el.dataset.id));
ACTIONS.absDel = async (el) => {
  const a = S().absences.find((x) => x.id === el.dataset.id);
  if (!(await ask("Eintrag löschen?", `${C.ABSENCE_TYPES[a.type]} ${deDate(a.from)} – ${deDate(a.to)}`))) return;
  await guarded(async () => { await txDelete((s, m) => C.deleteAbsences(s, [a.id], m), "Eintrag gelöscht."); render(); });
};
ACTIONS.carryOver = async (el) => {
  const { id, y } = el.dataset, e = emp(id);
  const done = await dialog({
    title: "Resturlaub aus dem Vorjahr", body: numf("days", `Übertrag nach ${y} (Tage)`, e.vacationCarryOver?.[y] ?? 0),
    submit: (form) => {
      const errs = [], days = parseNum(fv(form, "days"), "Übertrag", errs, { name: "days", min: 0, max: 100 }) ?? 0;
      if (showErrors(form, errs)) return undefined;
      return tx((s, m) => {
        const x = s.employees.find((q) => q.id === id), before = x.vacationCarryOver?.[y] ?? 0;
        x.vacationCarryOver = { ...(x.vacationCarryOver ?? {}), [y]: days };
        if (before !== days) C.log(s, m, { entity: "employee", entityId: id, employeeId: id, label: C.employeeName(x), field: "carryOver", header: `Resturlaub Übertrag ${y}`, from: deNum(before), to: deNum(days) });
      }, "Gespeichert.").then(() => true);
    },
  });
  if (done) render();
};
