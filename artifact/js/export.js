/* Datenexport: Daten, Mitarbeiter, Zeitraum, Spalten und Format wählen, Vorschau, Datei erzeugen */
"use strict";

/** Auswahl mit Vorgaben ergänzen */
function exportState() {
  const u = st.ui, year = String(st.ui.year);
  u.expSets ??= ["employees"];
  u.expWho ??= "alle";
  u.expIds ??= [];
  u.expFrom ||= `${year}-01`;
  u.expTo ||= `${year}-12`;
  u.expFormat ??= "XLSX";
  u.expCols ??= {};
  u.expIds = u.expIds.filter((id) => emp(id));
  if (!u.expSets.includes(u.expShow)) u.expShow = u.expSets[0] ?? null;
  return u;
}
const exportOptions = (u, key) => ({
  employeeIds: u.expWho === "auswahl" ? u.expIds : null, scope: u.expWho === "auswahl" ? "alle" : u.expWho,
  from: u.expFrom <= u.expTo ? u.expFrom : u.expTo, to: u.expFrom <= u.expTo ? u.expTo : u.expFrom, drafts: !!u.expDrafts, columns: key ? u.expCols[key] ?? null : null,
});
const exportTable = (u, key) => C.buildTable(S(), key, exportOptions(u, key));

VIEWS.exp = () => {
  const u = exportState(), chosenSets = C.DATASETS.filter((d) => u.expSets.includes(d.key)), groups = [...new Set(C.DATASETS.map((d) => d.group))];
  const who = chosenSets.some((d) => d.usesEmployees), period = chosenSets.some((d) => d.usesPeriod), show = u.expShow;
  const all = show ? C.buildTable(S(), show, { ...exportOptions(u, show), columns: null }) : null, table = show ? exportTable(u, show) : null;
  const colGroups = all ? [...new Set(all.columns.map((c) => c.group))] : [], picked = new Set(u.expCols[show] ?? all?.columns.map((c) => c.id));
  return `${head("Export", "Erzeugte Dateien liegen im Ordner „Austausch“ und lassen sich direkt öffnen.")}
  <div class="card row" style="margin-bottom:16px"><b>Alles auf einmal:</b>${btn("expSystem", "Vollständiger Systemexport (Excel)", { cls: "sm" })}${btn("packageNew", "Sicherungspaket (ZIP)", { cls: "sm" })}${btn("expPdfs", "Alle Lohnabrechnungen (PDF im ZIP)", { cls: "sm" })}</div>
  <div class="exp">
    <section class="card"><h2>Daten</h2><div class="pick">${groups.map((g) => `<h3>${esc(g)}</h3>${C.DATASETS.filter((d) => d.group === g).map((d) => `<label title="${esc(d.hint)}"><input type="checkbox" data-change="expSet" value="${d.key}"${u.expSets.includes(d.key) ? " checked" : ""}><span>${esc(d.title)}</span></label>`).join("")}`).join("")}</div></section>
    <section class="stack">
      <div class="card stack"><div class="grid g3">
        ${who ? `<div class="f"><label for="expWho">Mitarbeiter</label><select id="expWho" data-ui="expWho">${opts({ alle: "Alle", aktiv: "Aktive", ausgeschieden: "Ausgeschiedene", archiviert: "Archivierte", auswahl: "Einzelne auswählen" }, u.expWho)}</select></div>` : ""}
        ${period ? `<div class="f"><label for="expFrom">Von Monat</label><input type="month" id="expFrom" data-ui="expFrom" value="${u.expFrom}"></div><div class="f"><label for="expTo">Bis Monat</label><input type="month" id="expTo" data-ui="expTo" value="${u.expTo}"></div>` : ""}
        <div class="f"><label for="expFormat">Format</label><select id="expFormat" data-ui="expFormat">${opts({ XLSX: "Excel (XLSX)", CSV: "CSV", PDF: "PDF" }, u.expFormat)}</select></div></div>
        ${who && u.expWho === "auswahl" ? `<div class="cols" style="max-height:220px;overflow:auto">${[...S().employees].sort(byName).map((e) => `<label class="chk"><input type="checkbox" data-change="expEmp" value="${esc(e.id)}"${u.expIds.includes(e.id) ? " checked" : ""}>${esc(empName(e))} (${esc(e.personnelNumber)})</label>`).join("")}</div>` : ""}
        ${chosenSets.some((d) => ["payslips", "yearly", "wageLines", "wageTypes"].includes(d.key)) ? `<label class="chk"><input type="checkbox" data-ui="expDrafts"${u.expDrafts ? " checked" : ""}>Auch berechnete Entwürfe</label>` : ""}
      </div>
      ${table ? `<div class="card stack">
        <div class="row"><h2 style="margin:0">Vorschau</h2>${chosenSets.length > 1 ? seg("expShow", show, chosenSets.map((d) => [d.key, d.title])) : `<span class="muted">${esc(table.title)}</span>`}<span class="sp"></span>${btn("expRun", chosenSets.length > 1 ? `${chosenSets.length} Tabellen exportieren` : "Exportieren", { cls: "pri", ico: "exp" })}</div>
        <details class="grp"><summary>Spalten auswählen (${table.columns.length} von ${all.columns.length})</summary><div>${btn("expColsAll", picked.size === all.columns.length ? "Alle abwählen" : "Alle auswählen", { cls: "sm" })}
          ${colGroups.map((g) => `${g ? `<h3 style="margin:10px 0 2px;font-size:13px">${esc(g)}</h3>` : ""}<div class="cols">${all.columns.filter((c) => c.group === g).map((c) => `<label class="chk"><input type="checkbox" data-change="expCol" value="${c.id}"${picked.has(c.id) ? " checked" : ""}>${esc(c.header)}</label>`).join("")}</div>`).join("")}</div></details>
        <div class="muted" style="font-size:13.5px">${count(table.rows.length, "Zeile", "Zeilen")}${table.rows.length > 25 ? ", die ersten 25 werden angezeigt" : ""}</div>
        ${table.rows.length && table.columns.length ? `<div class="tbl prev"><table><thead><tr>${table.columns.map((c) => `<th class="${["eur", "num", "int"].includes(c.type) ? "n" : ""}">${esc(c.header)}</th>`).join("")}</tr></thead><tbody>${table.rows.slice(0, 25).map((r) => `<tr>${table.columns.map((c, i) => `<td class="${["eur", "num", "int"].includes(c.type) ? "n" : ""}">${esc(C.cellText(r[i], c.type))}</td>`).join("")}</tr>`).join("")}</tbody></table></div>` : `<p class="muted" style="margin:0">${table.columns.length ? "Für diese Auswahl gibt es keine Daten." : "Bitte mindestens eine Spalte auswählen."}</p>`}
      </div>` : '<div class="card empty">Bitte links auswählen, welche Daten exportiert werden sollen.</div>'}
    </section></div>`;
};
CHANGES.expSet = (t) => { const u = st.ui; if (t.checked) { u.expSets = [...u.expSets, t.value]; u.expShow = t.value; } else u.expSets = u.expSets.filter((k) => k !== t.value); render(); };
CHANGES.expEmp = (t) => { const u = st.ui; u.expIds = t.checked ? [...u.expIds, t.value] : u.expIds.filter((k) => k !== t.value); render(); };
const allColumns = () => C.buildTable(S(), st.ui.expShow, { ...exportOptions(st.ui, null), columns: null }).columns.map((c) => c.id);
CHANGES.expCol = (t) => {
  const u = st.ui, now = new Set(u.expCols[u.expShow] ?? allColumns());
  if (t.checked) now.add(t.value); else now.delete(t.value);
  u.expCols[u.expShow] = now.size ? allColumns().filter((id) => now.has(id)) : ["-"];
  keepOpen();
};
ACTIONS.expColsAll = () => { const u = st.ui, all = allColumns(); u.expCols[u.expShow] = (u.expCols[u.expShow] ?? all).length === all.length ? ["-"] : all; keepOpen(); };
/** Neu zeichnen, die Spaltenauswahl bleibt aufgeklappt */
function keepOpen() { render(); const d = document.querySelector(".exp details"); if (d) d.open = true; }
ACTIONS.expShow = (el) => { st.ui.expShow = el.dataset.v; render(); };

const stamp = () => st.today;
ACTIONS.expRun = () => guarded(async () => {
  const u = exportState(), tables = C.DATASETS.filter((d) => u.expSets.includes(d.key)).map((d) => exportTable(u, d.key));
  const none = tables.find((t) => !t.columns.length);
  if (none) throw new C.UserError(`Bitte für „${none.title}“ mindestens eine Spalte auswählen.`);
  const base = `${tables.length === 1 ? tables[0].title : "Export"} ${stamp()}`;
  working("Datei wird erstellt …");
  if (u.expFormat === "XLSX") return deliver(base, "xlsx", C.tablesToXlsx(tables));
  if (u.expFormat === "PDF") {
    const o = exportOptions(u, null), usesPeriod = tables.some((t) => C.DATASETS.find((d) => d.key === t.key).usesPeriod);
    const month = (v) => `${v.slice(5)}/${v.slice(0, 4)}`;
    return deliver(base, "pdf", await C.renderTablesPdf(tables, { company: S().company?.name ?? "", subtitle: usesPeriod ? `Zeitraum ${month(o.from)} bis ${month(o.to)}` : `Stand ${deDate(st.today)}` }));
  }
  if (tables.length === 1) return deliver(base, "csv", C.tableToCsv(tables[0]));
  return deliver(`${base} CSV`, "zip", C.zipFiles(Object.fromEntries(tables.map((t) => [`${cleanName(t.title)}.csv`, C.tableToCsv(t)]))));
});
ACTIONS.expSystem = () => guarded(async () => { working("Datei wird erstellt …"); await deliver(`Systemexport ${stamp()}`, "xlsx", C.tablesToXlsx(C.systemTables(S()))); });
ACTIONS.expPdfs = () => guarded(async () => {
  const list = S().payslips.filter((p) => p.status !== "ENTWURF");
  if (!list.length) throw new C.UserError("Es gibt noch keine abgeschlossenen Abrechnungen.");
  const files = {};
  for (const [i, p] of list.entries()) {
    working(`Abrechnung ${i + 1} von ${list.length} …`);
    const rel = slipRel(p);
    files[rel.replace(/^Abrechnungen\//, "")] = (await st.files.existsRel(rel)) ? await st.files.readRel(rel) : await C.renderPdf(S(), p, { draft: false, finalizedAt: p.finalizedAt });
  }
  await deliver(`Lohnabrechnungen ${stamp()}`, "zip", C.zipFiles(files));
});
ACTIONS.lohnkonto = (el) => guarded(async () => {
  const y = Number(el.dataset.y), last = S().payslips.find((p) => p.employeeId === el.dataset.id && p.year === y);
  openFile(await deliver(`Lohnkonto ${y} ${C.payslipPerson(S(), last).name.replace(",", "")}`, "pdf", await C.lohnkontoPdf(S(), el.dataset.id, y)));
});
