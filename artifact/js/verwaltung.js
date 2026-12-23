/* Auswertungen, Papierkorb, Datensicherung und Wiederherstellung */
"use strict";

// ------------------------------------------------------------------ Auswertungen
VIEWS.ausw = () => {
  const tab = st.ui.auswTab ?? "jahr", { year: y, month: m } = st.ui;
  const tabs = [["jahr", "Jahresübersicht"], ["kk", "Beiträge je Krankenkasse"], ["konto", "Lohnkonten"], ["verlauf", "Änderungsverlauf"]];
  return `${head("Auswertungen", "Grundlage sind abgeschlossene Abrechnungen.", { jahr: exportLink("yearly,payslips"), kk: exportLink("contributions"), konto: "", verlauf: exportLink("history") }[tab])}
  <div class="tabs">${seg("auswTab", tab, tabs)}</div>
  ${tab === "verlauf" ? "" : `<div class="filter">${tab === "kk" ? periodPicker() : periodPicker().slice(periodPicker().indexOf('<div class="f"><label for="pYear"'))}</div>`}
  ${{ jahr: () => yearTable(y), kk: () => contributionTable(y, m), konto: () => accountTable(y), verlauf: historyView }[tab]()}`;
};
const exportLink = (sets) => btn("expSets", "Exportieren", { ico: "exp", data: { sets } });
ACTIONS.expSets = (el) => go("exp", { expSets: el.dataset.sets.split(","), expWho: "alle", expShow: null, expCols: {}, expFrom: `${st.ui.year}-01`, expTo: `${st.ui.year}-12` });
ACTIONS.auswTab = (el) => { st.ui.auswTab = el.dataset.v; render(); };
const YEAR_COLUMNS = [["gross", "Brutto"], ["incomeTax", "Lohnsteuer"], ["solidarity", "Soli"], ["churchTax", "Kirchensteuer"], ["svEmployee", "SV Arbeitnehmer"], ["net", "Netto"], ["payout", "Auszahlung"], ["svEmployer", "SV Arbeitgeber"], ["levies", "Umlagen"], ["employerCost", "Personalkosten"]];
function yearTable(y) {
  const { months, total } = C.yearOverview(S(), y);
  if (!total.count) return `<div class="card empty">Für ${y} gibt es noch keine abgeschlossene Abrechnung.</div>`;
  const row = (r) => YEAR_COLUMNS.map(([k]) => `<td class="n">${r.count ? eur(r[k]) : "–"}</td>`).join("");
  return `<div class="tbl"><table><thead><tr><th>Monat</th><th class="n">Anzahl</th>${YEAR_COLUMNS.map(([, t]) => `<th class="n">${t}</th>`).join("")}</tr></thead><tbody>
    ${months.map((r) => `<tr><td>${MONTHS[r.month - 1]}</td><td class="n">${r.count || "–"}</td>${row(r)}</tr>`).join("")}</tbody><tfoot><tr><td>Gesamt</td><td class="n">${total.count}</td>${row(total)}</tr></tfoot></table></div>`;
}
function contributionTable(y, m) {
  const list = C.monthContributions(S(), y, m), cols = [["kv", "KV"], ["rv", "RV"], ["av", "AV"], ["pv", "PV"], ["u1", "U1"], ["u2", "U2"], ["insolvency", "Insolvenzgeld"], ["flatTax", "Pauschsteuer"], ["total", "Gesamt"]];
  if (!list.length) return `<div class="card empty">Für ${MONTHS[m - 1]} ${y} gibt es noch keine abgeschlossene Abrechnung.</div>`;
  return `<div class="tbl"><table><thead><tr><th>Krankenkasse</th><th class="n">Mitarbeiter</th>${cols.map(([, t]) => `<th class="n">${t}</th>`).join("")}</tr></thead><tbody>
    ${list.map((c) => `<tr><td><b>${esc(c.insurer)}</b></td><td class="n">${c.count}</td>${cols.map(([k]) => `<td class="n">${eur(c[k])}</td>`).join("")}</tr>`).join("")}</tbody></table></div>
    <p class="muted" style="font-size:13px;margin-top:10px">Summe aus Arbeitnehmer- und Arbeitgeberanteil. Die Beitragsnachweise übermitteln Sie wie bisher über Ihr SV-Meldeportal.</p>`;
}
function accountTable(y) {
  const people = new Map();
  for (const p of S().payslips) if (p.year === y && p.status === "ABGESCHLOSSEN") people.set(p.employeeId, [...(people.get(p.employeeId) ?? []), p]);
  if (!people.size) return `<div class="card empty">Für ${y} gibt es noch keine abgeschlossene Abrechnung.</div>`;
  return `<div class="tbl cards"><table><thead><tr><th>Mitarbeiter</th><th class="n">Monate</th><th class="n">Brutto</th><th class="n">Auszahlung</th><th></th></tr></thead><tbody>${[...people].map(([id, list]) => ({ id, list, who: C.payslipPerson(S(), list[0]) })).sort((a, b) => a.who.name.localeCompare(b.who.name, "de")).map(({ id, list, who }) => `<tr class="nosel"><td><b>${esc(who.name)}</b><div class="sub">${esc(who.personnelNumber)}</div></td><td class="n" data-l="Monate">${list.length}</td><td class="n" data-l="Brutto">${eur(list.reduce((a, p) => a + p.result.totals.grossTotal, 0))}</td><td class="n" data-l="Auszahlung">${eur(list.reduce((a, p) => a + p.result.net.payout, 0))}</td><td class="a">${btn("lohnkonto", "Lohnkonto (PDF)", { cls: "sm", data: { id, y } })}</td></tr>`).join("")}</tbody></table></div>`;
}
function historyView() {
  const q = (st.ui.histQ ?? "").toLowerCase(), src = st.ui.histSrc ?? "";
  const list = [...S().history].reverse().filter((h) => (!src || h.source === src) && (!q || `${h.label} ${h.header} ${h.from} ${h.to} ${h.user} ${C.originName(S(), h)}`.toLowerCase().includes(q)));
  return `<div class="filter"><div class="f w"><label for="histQ">Suchen</label><input type="text" id="histQ" data-live="histQ" value="${esc(st.ui.histQ ?? "")}" placeholder="Mitarbeiter, Angabe, Wert, Datei" autocomplete="off"></div><div class="f"><label for="histSrc">Herkunft</label><select id="histSrc" data-ui="histSrc">${opts([["", "Alle"], ...Object.entries(C.SOURCE_LABEL)], src)}</select></div></div>${historyTable(list, { who: true })}`;
}

// ------------------------------------------------------------------ Papierkorb
const TRASH_TYPE = { employee: "Mitarbeiter", insurer: "Krankenkasse", document: "Dokument", import: "Importvorgang", payslip: "Abrechnung", absence: "Abwesenheit" };
VIEWS.pk = () => {
  const list = [...S().trash].sort((a, b) => b.deletedAt.localeCompare(a.deletedAt));
  for (const id of chosen("pk")) if (!list.some((t) => t.id === id)) selection("pk").delete(id);
  return `${head("Papierkorb", "Gelöschtes lässt sich mit allen Verknüpfungen wiederherstellen, bis Sie den Papierkorb leeren.", list.length ? btn("trashEmpty", "Papierkorb leeren", { cls: "dan", ico: "pk" }) : "")}
  ${bulkBar("pk", btn("trashBack", "Wiederherstellen", { cls: "sm", ico: "undo" }) + btn("trashPurge", "Endgültig löschen", { cls: "sm dan", ico: "pk" }))}
  ${list.length ? `<div class="tbl cards"><table><thead><tr><th class="c">${checkAll("pk", list.map((t) => t.id))}</th><th>Datensatz</th><th>Art</th><th>Gelöscht</th><th></th></tr></thead><tbody>
    ${list.map((t) => `<tr><td class="c">${checkOne("pk", t.id, t.label)}</td><td><b>${esc(t.label)}</b><div class="sub">${esc(t.detail)}</div></td><td>${TRASH_TYPE[t.type]}</td><td class="muted">${esc(C.dateTime(t.deletedAt))}${t.user ? `, ${esc(t.user)}` : ""}</td><td class="a">${btn("trashBack", "Wiederherstellen", { cls: "sm", data: { id: t.id } })} ${trash("trashPurge", { id: t.id }, "Endgültig löschen")}</td></tr>`).join("")}</tbody></table></div>` : empty("Der Papierkorb ist leer", "Gelöschte Mitarbeiter, Dokumente, Krankenkassen, Importe und Entwürfe erscheinen hier.")}`;
};
ACTIONS.trashBack = (el) => guarded(async () => {
  const ids = el.dataset.id ? [el.dataset.id] : chosen("pk");
  const notes = await tx((s, m) => C.restoreTrash(s, ids, m), ids.length === 1 ? "Wiederhergestellt." : `${ids.length} Datensätze wiederhergestellt.`);
  if (notes.length) toast(notes.join(" "), "warn");
  selection("pk").clear();
  render();
});
async function purge(ids, title) {
  const kept = ids.map((id) => S().trash.find((t) => t.id === id)).filter((t) => t.type === "employee" && S().payslips.some((p) => p.employeeId === t.bundle.employee.id)).length;
  if (!(await ask(title, `Das lässt sich nicht rückgängig machen. Zugehörige Dateien werden mit gelöscht.${kept ? " Abgeschlossene Abrechnungen bleiben wegen der Aufbewahrungspflicht im Archiv." : ""} Ältere Sicherungen können die Daten noch enthalten.`, "Endgültig löschen"))) return;
  await guarded(async () => {
    const files = await tx((s) => C.purgeTrash(s, ids));
    const failed = [];
    for (const f of files) await st.files.removeRel(f).catch(() => failed.push(f));
    // Erst melden, wenn die Dateien wirklich weg sind
    if (!failed.length) toast("Endgültig gelöscht.", "ok");
    else toast(`Diese Dateien waren noch geöffnet und liegen noch im Datenordner: ${failed.join(", ")}`, "warn");
    selection("pk").clear();
    render();
  });
}
ACTIONS.trashPurge = (el) => { const ids = el.dataset.id ? [el.dataset.id] : chosen("pk"); return purge(ids, ids.length === 1 ? `„${S().trash.find((t) => t.id === ids[0]).label}“ endgültig löschen?` : `${ids.length} Datensätze endgültig löschen?`); };
ACTIONS.trashEmpty = () => purge(S().trash.map((t) => t.id), `Papierkorb leeren (${count(S().trash.length, "Datensatz", "Datensätze")})?`);

// ------------------------------------------------------------------ Datensicherung
VIEWS.sich = () => (st.ui.restore ? restoreView(st.ui.restore) : `${head("Datensicherung", "Alle Daten liegen in einem Ordner auf diesem Rechner. Jeden Tag wird vor der ersten Änderung automatisch der vorherige Stand gesichert.")}
  <div class="grid g2">
    <div class="card stack"><h2 style="margin:0">Sicherungspaket erstellen</h2><p class="muted" style="margin:0">Eine ZIP-Datei mit allen Mitarbeitern, Abrechnungen, Dokumenten und Importen. Sie eignet sich auch für den Umzug auf einen anderen Rechner. Bitte zusätzlich auf einem USB-Stick oder einem anderen Laufwerk ablegen – die Datei enthält Lohndaten und ist nicht verschlüsselt.</p><div class="row">${btn("packageNew", "Sicherungspaket erstellen", { cls: "pri", ico: "exp" })}${btn("folder", "Datenordner öffnen", { ico: "folder" })}</div></div>
    <div class="card stack"><h2 style="margin:0">Wiederherstellen</h2><p class="muted" style="margin:0">Sicherungspaket (ZIP) oder Sicherungsdatei (JSON) auswählen. Vor dem Übernehmen sehen Sie eine Vorschau.</p><div class="row">${btn("restorePick", "Sicherung auswählen", { ico: "imp" })}</div></div>
  </div>
  <h2 style="margin:24px 0 10px">Vorhandene Sicherungen</h2><div id="backups"><div class="card empty">Wird geladen …</div></div>`);
const BACKUP_NOTE = [[/^Sicherungspaket/, "Sicherungspaket"], [/-vor-import/, "vor einem Import"], [/-vor-umstellung/, "vor der Umstellung auf die neue Version"], [/-vor-wiederherstellung/, "vor einer Wiederherstellung"], [/-manuell/, "von Hand erstellt"], [/./, "automatische Tagessicherung"]];
AFTER.sich = () => { if (!st.ui.restore) fillBackups(); };
async function fillBackups() {
  const box = document.getElementById("backups");
  try {
    const list = await st.files.listBackups();
    if (!box.isConnected) return;
    box.innerHTML = list.length ? `<div class="tbl cards"><table><thead><tr><th>Sicherung</th><th>Stand</th><th class="n">Größe</th><th></th></tr></thead><tbody>${list.map((b) => `<tr class="nosel"><td><b>${esc(BACKUP_NOTE.find(([re]) => re.test(b.name))[1])}</b><div class="sub">${esc(b.name)}</div></td><td>${esc(C.dateTime(new Date(b.mtime).toISOString()))}</td><td class="n">${b.size > 1e6 ? `${(b.size / 1048576).toFixed(1).replace(".", ",")} MB` : `${Math.max(1, Math.round(b.size / 1024))} KB`}</td><td class="a">${btn("restoreOpen", "Ansehen", { cls: "sm", data: { name: b.name } })} ${trash("backupDel", { name: b.name }, "Sicherung löschen")}</td></tr>`).join("")}</tbody></table></div>` : '<div class="card empty">Noch keine Sicherungen.</div>';
  } catch (e) { box.innerHTML = `<div class="note err">${esc(friendly(e))}</div>`; }
}
ACTIONS.folder = () => guarded(() => st.files.open(st.files.base));
ACTIONS.packageNew = () => guarded(async () => {
  working("Sicherungspaket wird erstellt …");
  const paths = [...new Set([...C.referencedFiles(S()), ...(await st.files.walk("Abrechnungen"))])], files = {}, missing = [];
  for (const [i, p] of paths.entries()) {
    if (i % 10 === 0) working(`Sicherungspaket wird erstellt … ${i} von ${paths.length} Dateien`);
    if (await st.files.existsRel(p)) files[p] = await st.files.readRel(p); else missing.push(p);
  }
  const bytes = C.createPackage(S(), files), path = await st.files.write(await freePath(st.files.dirs.backup, `Sicherungspaket ${st.today}`, "zip"), bytes);
  toast(`Sicherungspaket erstellt: ${path.slice(st.files.base.length + 1)}${missing.length ? ` – ${count(missing.length, "Datei fehlte", "Dateien fehlten")} im Datenordner` : ""}`, missing.length ? "warn" : "ok", { label: "Im Ordner zeigen", run: () => guarded(() => st.files.reveal(path)) });
  render();
});
ACTIONS.backupDel = async (el) => { if (await ask("Sicherung löschen?", esc(el.dataset.name))) await guarded(async () => { await st.files.removeBackup(el.dataset.name); toast("Sicherung gelöscht.", "ok"); render(); }); };
ACTIONS.restorePick = () => {
  const input = Object.assign(document.createElement("input"), { type: "file", accept: ".zip,.json", id: "filePick", hidden: true });
  document.getElementById("filePick")?.remove();
  input.onchange = () => { const f = input.files[0]; input.remove(); if (f) guarded(async () => openRestore(f.name, new Uint8Array(await f.arrayBuffer()))); };
  document.body.append(input);
  input.click();
};
ACTIONS.restoreOpen = (el) => guarded(async () => openRestore(el.dataset.name, await st.files.readBackup(el.dataset.name)));
/** Vorschau einer Sicherung; geändert wird dabei noch nichts */
function openRestore(name, bytes) {
  const pkg = C.readPackage(bytes);
  return go("sich", { ...HOME, restore: { name, pkg, preview: C.previewRestore(S(), pkg.store) } });
}
function restoreView({ name, pkg, preview }) {
  const files = Object.keys(pkg.files).length, people = (list) => `${list.slice(0, 12).map(esc).join(", ")}${list.length > 12 ? ` und ${list.length - 12} weitere` : ""}`;
  return `${head("Sicherung wiederherstellen", `${name}${preview.savedAt ? ` · Stand ${C.dateTime(preview.savedAt)}` : ""}`, btn("nav", "Abbrechen", { data: { v: "sich" } }))}
  <div class="tbl" style="margin-bottom:14px"><table><thead><tr><th></th><th class="n">In der Sicherung</th><th class="n">Aktuell</th></tr></thead><tbody>${preview.counts.map((c) => `<tr><td>${esc(c.label)}</td><td class="n">${c.backup}</td><td class="n">${c.current}</td></tr>`).join("")}<tr><td>Dateien (Originale und PDFs)</td><td class="n">${files}</td><td class="n"></td></tr></tbody></table></div>
  ${preview.onlyBackup.length ? `<p>Nur in der Sicherung: ${people(preview.onlyBackup)}</p>` : ""}${preview.onlyCurrent.length ? `<p>Nur im aktuellen Bestand: ${people(preview.onlyCurrent)}</p>` : ""}
  ${!pkg.manifest ? '<div class="note" style="margin-bottom:14px">Diese Sicherung enthält nur Daten. Originaldokumente und PDFs bleiben so, wie sie im Datenordner liegen.</div>' : ""}
  <div class="grid g2"><div class="card stack"><h2 style="margin:0">Nur Fehlendes ergänzen</h2><p class="muted" style="margin:0">Fügt hinzu, was heute fehlt. Vorhandene Mitarbeiter und Abrechnungen bleiben unverändert.</p><div>${btn("restoreRun", "Fehlendes ergänzen", { cls: "pri", data: { mode: "merge" } })}</div></div>
    <div class="card stack"><h2 style="margin:0">Alles ersetzen</h2><p class="muted" style="margin:0">Setzt den gesamten Bestand auf den Stand der Sicherung. Der jetzige Stand wird vorher gesichert.</p><div>${btn("restoreRun", "Bestand ersetzen", { cls: "dan", data: { mode: "replace" } })}</div></div></div>`;
}
const sameBytes = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
ACTIONS.restoreRun = async (el) => {
  const { pkg } = st.ui.restore, replace = el.dataset.mode === "replace";
  if (replace && !(await ask("Gesamten Bestand ersetzen?", "Der jetzige Stand wird vorher unter „Sicherungen“ abgelegt.", "Ersetzen"))) return;
  await guarded(async () => {
    working("Sicherung wird übernommen …");
    await st.files.safetyCopy("vor-wiederherstellung");
    const moved = {}, folder = `ersetzt ${new Date().toISOString().slice(0, 19).replace(/[T:]/g, "-")}`;
    // Dateien zuerst: Vorhandene mit anderem Inhalt werden nie überschrieben, sondern aufgehoben bzw. umbenannt
    for (const [path, bytes] of Object.entries(pkg.files)) {
      if (!(await st.files.existsRel(path))) { await st.files.writeRel(path, bytes); continue; }
      const old = await st.files.readRel(path);
      if (sameBytes(old, bytes)) continue;
      if (replace) { await st.files.write(st.files.join(st.files.dirs.backup, folder, ...path.split("/")), old); await st.files.writeRel(path, bytes); }
      else { const alt = path.replace(/(\.[^.]+)?$/, ` (Sicherung ${C.newId("s").slice(-6)})$1`); await st.files.writeRel(alt, bytes); moved[path] = alt; }
    }
    let notes = [], text = "Der Bestand entspricht jetzt der Sicherung.";
    if (replace) {
      const next = structuredClone(pkg.store);
      await st.files.save(next);
      st.store = next;
      st.sel = {};
    } else {
      const r = await tx((s, m) => {
        const before = new Set([...s.payslips.map((p) => p.id), ...s.documents.map((d) => d.id)]), out = C.mergeBackup(s, pkg.store, m);
        for (const p of s.payslips) if (!before.has(p.id) && p.pdfFile && moved[slipRel(p)]) p.pdfFile = moved[slipRel(p)];
        for (const d of s.documents) if (!before.has(d.id) && moved[d.file]) d.file = moved[d.file];
        return out;
      });
      notes = r.notes;
      const added = Object.entries(r.added).filter(([, n]) => n).map(([k, n]) => `${n} ${k}`);
      text = added.length ? `Ergänzt: ${added.join(", ")}.` : "Es fehlte nichts – der Bestand ist unverändert.";
    }
    st.rolled = false;
    st.dirty = false;
    await go("start", { ...HOME, restore: null });
    toast([text, ...notes].join(" "), notes.length ? "warn" : "ok");
  });
};
