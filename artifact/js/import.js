/* Datenimport: Dateien einlesen, mit dem Bestand abgleichen, prüfen, übernehmen, Importhistorie */
"use strict";

const ACCEPT = ".csv,.txt,.xlsx,.xlsm,.json,.pdf,.png,.jpg,.jpeg,.webp,.zip";
const FORMAT_LABEL = { CSV: "CSV", XLSX: "Excel", PDF: "PDF", JSON: "JSON", BILD: "Bild" };
const RUN_CHIP = { EINGELESEN: "", IN_PRUEFUNG: "", UEBERNOMMEN: "ok", TEILWEISE: "warn", VERWORFEN: "off", FEHLERHAFT: "err" };
const runChip = (r) => chip(C.RUN_STATUS[r.status], RUN_CHIP[r.status]);

function dropZone({ emp: id = "", title = "Dateien hierher ziehen oder auswählen", text }) {
  return `<div class="drop"${id ? ` data-emp="${esc(id)}"` : ""}><b>${esc(title)}</b><p>${esc(text)}</p><div class="row">${btn("pickFiles", "Dateien auswählen", { cls: "pri", ico: "imp", data: id ? { emp: id } : null })}</div></div>`;
}
/** Dateiauswahl öffnen (auch ohne sichtbare Ablagefläche) */
ACTIONS.pickFiles = (el) => {
  const input = Object.assign(document.createElement("input"), { type: "file", multiple: true, accept: ACCEPT, id: "filePick", hidden: true });
  document.getElementById("filePick")?.remove();
  input.onchange = () => { const files = [...input.files]; input.remove(); if (files.length) guarded(() => importFiles(files, { employeeId: el.dataset.emp || null })); };
  document.body.append(input);
  input.click();
};

// ------------------------------------------------------------------ Einlesen
/** Liest alle Dateien ein. Übernommen wird hier noch nichts – das geschieht erst nach der Prüfung. */
async function importFiles(files, o = {}) {
  const runs = [], filed = [], open = [], failed = [];
  for (const [i, file] of files.entries()) {
    const label = files.length > 1 ? `${file.name} (${i + 1} von ${files.length})` : file.name;
    working(`${label} wird eingelesen …`);
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (!bytes.length) { failed.push(`${file.name}: Die Datei ist leer.`); continue; }
    if (C.isPackage(bytes) || (/\.json$/i.test(file.name) && isBackupJson(bytes))) {
      working(null);
      return openRestore(file.name, bytes);
    }
    const sha256 = await C.sha256Hex(bytes), dup = C.findDuplicates(S(), sha256);
    if (dup.runs.length || dup.documents.length) {
      const run = dup.runs[dup.runs.length - 1], doc = dup.documents[0];
      working(null);
      const choice = await dialog({
        title: "Diese Datei ist bereits vorhanden", ok: "Vorhandenes öffnen", cancel: "Überspringen", extra: [{ label: "Trotzdem neu einlesen", value: "neu" }], submit: () => "da",
        body: `<p>„${esc(file.name)}“ wurde ${run ? `am ${esc(C.dateTime(run.at))} eingelesen (${esc(C.RUN_STATUS[run.status])})` : `am ${esc(C.dateTime(doc.uploadedAt))} als Dokument abgelegt`}.</p>`,
      });
      if (choice === "da") return run ? openRun(run.id) : openRecord("document", doc.id);
      if (!choice) continue;
      working(`${label} wird eingelesen …`);
    }
    const info = { name: file.name, size: bytes.length, sha256 };
    try {
      const out = C.isTabular(file.name, bytes) ? await importTable(info, bytes) : await importDocument(info, bytes, o, label);
      runs.push(...out.runs);
      if (out.doc) (out.doc.employeeId || out.doc.insurerId ? filed : open).push(out.doc);
      if (out.error) failed.push(`${file.name}: ${out.error}`);
    } catch (e) {
      if (!(e instanceof C.UserError)) console.error(e);
      failed.push(`${file.name}: ${friendly(e)}`);
    }
  }
  working(null);
  const good = runs.filter((r) => r.status !== "FEHLERHAFT");
  const parts = [filed.length && !good.length ? `${count(filed.length, "Dokument", "Dokumente")} abgelegt.` : "", open.length && !good.length ? `${count(open.length, "Dokument", "Dokumente")} abgelegt, aber noch nicht zugeordnet.` : ""].filter(Boolean);
  if (failed.length) toast(failed.join(" "), "err");
  else if (parts.length) toast(parts.join(" "), "ok");
  if (good.length === 1) return openRun(good[0].id);
  if (runs.length) return go("imp", HOME);
  if (open.length && !o.employeeId) return go("dok", { ...HOME, dokTab: "offen", dokQ: "", dokKind: "" });
  if (st.view !== "ma" && filed.length === 1 && filed[0].employeeId) return openRecord("employee", filed[0].employeeId, { tab: "dok" });
  render();
}
const isBackupJson = (bytes) => new TextDecoder().decode(bytes.subarray(0, 400)).includes("sectron-lohn-artefakt");

async function importTable(info, bytes) {
  const file = `Importe/${C.newId("d")}_${cleanFile(info.name)}`;
  await st.files.writeRel(file, bytes);
  let runs, error = null;
  try {
    const r = C.readTabular(info.name, bytes);
    runs = r.tables.map((t) => C.newRun({ ...info, file }, { ...t, format: r.format, user: st.user, notes: [...r.notes, ...t.notes] }));
  } catch (e) {
    if (!(e instanceof C.UserError)) throw e;
    // Auch ein fehlgeschlagener Import steht in der Historie, mit verständlichem Grund
    error = e.message;
    runs = [C.newRun({ ...info, file }, { kind: "EMPLOYEES", format: /\.xls/i.test(info.name) ? "XLSX" : /\.json$/i.test(info.name) ? "JSON" : "CSV", user: st.user, status: "FEHLERHAFT", error })];
  }
  await tx((s) => { s.imports.push(...runs); });
  return { runs, error };
}

async function importDocument(info, bytes, o, label) {
  const type = C.documentType(bytes);
  if (type.kind === "UNBEKANNT") throw new C.UserError("Dieses Dateiformat wird nicht unterstützt. Möglich sind CSV, Excel (XLSX), PDF, Bilder (PNG, JPG, WebP), JSON und Sicherungspakete (ZIP).");
  const id = C.newId("dok"), file = `Dokumente/${st.today.slice(0, 4)}/${id}_${cleanFile(info.name)}`;
  await st.files.writeRel(file, bytes);
  const doc = { id, name: info.name, file, mime: type.mime, size: info.size, sha256: info.sha256, kind: "SONSTIGES", employeeId: o.employeeId ?? null, insurerId: null, importId: null, uploadedAt: new Date().toISOString(), user: st.user, suggestion: null };
  const base = { user: st.user, format: type.kind, documentId: id };
  let reading, content;
  try {
    content = await readFileContent(bytes, (t) => working(`${label}: ${t}`));
    reading = C.readDocument(S(), content, info.name);
  } catch (e) {
    if (!(e instanceof C.UserError)) console.error(e);
    // Das Original bleibt abgelegt, der Vorgang steht als fehlerhaft in der Historie
    const error = e instanceof C.UserError ? e.message : "Das Dokument konnte nicht ausgelesen werden. Es ist abgelegt und kann von Hand zugeordnet werden.";
    const run = C.newRun(info, { ...base, kind: "EMPLOYEES", status: "FEHLERHAFT", error });
    doc.importId = run.id;
    await tx((s, m) => { C.addDocument(s, doc, m); s.imports.push(run); });
    return { runs: [run], doc: null, error };
  }
  doc.kind = reading.kind;
  doc.ocr = content.ocrUsed;
  doc.insurerId = reading.insurerId;
  // In der Personalakte hochgeladen: gehört dieser Person. Sonst nur bei sicherer Erkennung zuordnen.
  if (o.employeeId) reading.person = { employeeId: o.employeeId, reason: "Zuordnung", sure: true, named: reading.person?.sure && reading.person.employeeId !== o.employeeId ? reading.person.employeeId : undefined };
  else if (reading.person?.sure) doc.employeeId = reading.person.employeeId;
  else if (reading.person) doc.suggestion = { employeeId: reading.person.employeeId, reason: reading.person.reason };
  const run = C.runFromReading(S(), reading, info, { ...base, ocr: content.ocrUsed });
  if (run) doc.importId = run.id;
  await tx((s, m) => { C.addDocument(s, doc, m); if (run) s.imports.push(run); });
  return { runs: run ? [run] : [], doc };
}

// ------------------------------------------------------------------ Importzentrale
VIEWS.imp = () => {
  if (st.ui.run) { const run = S().imports.find((r) => r.id === st.ui.run); if (run) return runView(run); st.ui.run = null; }
  const filter = st.ui.impStatus ?? "", all = [...S().imports].sort((a, b) => b.at.localeCompare(a.at));
  const list = all.filter((r) => !filter || (filter === "offen" ? ["EINGELESEN", "IN_PRUEFUNG", "TEILWEISE", "FEHLERHAFT"].includes(r.status) : r.status === filter));
  for (const id of chosen("imp")) if (!all.some((r) => r.id === id)) selection("imp").delete(id);
  return `${head("Import", "Stammdaten und Dokumente einlesen. Gespeichert wird erst nach Ihrer Prüfung.")}
  ${dropZone({ text: "CSV- und Excel-Listen, ausgefüllte Stammdatenfragebögen, Arbeitsverträge, Bescheinigungen und Krankenkassenschreiben – als PDF, Scan oder Foto. Alles wird auf diesem Rechner ausgelesen." })}
  <div class="row" style="margin:12px 0 22px"><span class="muted">Vorlagen:</span>
    ${btn("template", "Mitarbeiter (Excel)", { cls: "sm", data: { kind: "EMPLOYEES", format: "XLSX" } })}${btn("template", "Mitarbeiter (CSV)", { cls: "sm", data: { kind: "EMPLOYEES", format: "CSV" } })}${btn("template", "Krankenkassen (Excel)", { cls: "sm", data: { kind: "INSURERS", format: "XLSX" } })}${btn("questionnaire", "Leerer Fragebogen (PDF)", { cls: "sm" })}</div>
  <div class="filter"><h2 style="margin:0;flex:1">Importhistorie</h2>${all.length ? `<div class="f"><label for="impStatus">Status</label><select id="impStatus" data-ui="impStatus">${opts([["", "Alle"], ["offen", "Offen"], ...Object.entries(C.RUN_STATUS)], filter)}</select></div>` : ""}</div>
  ${bulkBar("imp", btn("runDel", "Löschen", { cls: "sm dan", ico: "pk" }))}
  ${list.length ? `<div class="tbl cards"><table><thead><tr><th class="c">${checkAll("imp", list.map((r) => r.id))}</th><th>Datei</th><th>Datum</th><th>Art</th><th class="n">Erkannt</th><th class="n">Neu</th><th class="n">Aktualisiert</th><th class="n">Übersprungen</th><th class="n">Fehlerhaft</th><th>Status</th><th></th></tr></thead><tbody>
    ${list.map((r) => { const c = r.counts; return `<tr class="click" tabindex="0" data-act="runOpen" data-id="${esc(r.id)}"><td class="c">${checkOne("imp", r.id, r.fileName)}</td><td><b>${esc(C.runLabel(r))}</b></td><td class="muted">${esc(C.dateTime(r.at))}</td><td>${FORMAT_LABEL[r.format]}${r.ocr ? " (Scan)" : ""} · ${r.kind === "EMPLOYEES" ? "Mitarbeiter" : "Krankenkassen"}</td>
      <td class="n" data-l="Erkannt">${c.recognized}</td><td class="n" data-l="Neu">${c.created}</td><td class="n" data-l="Aktualisiert">${c.updated}</td><td class="n" data-l="Übersprungen">${c.skipped}</td><td class="n" data-l="Fehlerhaft">${c.failed}</td><td>${runChip(r)}</td><td class="a">${trash("runDel", { id: r.id }, "Importvorgang löschen")}</td></tr>`; }).join("")}
  </tbody></table></div>` : `<div class="card empty">${all.length ? "Keine Importe mit diesem Status." : "Noch keine Importe."}</div>`}`;
};
ACTIONS.template = (el) => guarded(async () => {
  const { kind, format } = el.dataset, name = kind === "EMPLOYEES" ? "Importvorlage Mitarbeiter" : "Importvorlage Krankenkassen";
  openFile(await deliver(name, format.toLowerCase(), C.importTemplate(kind, format)));
});
ACTIONS.questionnaire = () => guarded(async () => { openFile(await deliver("Stammdatenfragebogen", "pdf", await C.questionnairePdf(S()))); });
ACTIONS.runOpen = (el) => openRun(el.dataset.id);
ACTIONS.runDel = async (el) => {
  const ids = el.dataset.id ? [el.dataset.id] : chosen("imp"), one = ids.length === 1;
  const applied = S().imports.some((r) => ids.includes(r.id) && r.rows.some((x) => x.result));
  if (!(await ask(one ? "Importvorgang löschen?" : `${ids.length} Importvorgänge löschen?`, applied ? "Bereits übernommene Mitarbeiterdaten bleiben erhalten." : "Der Bestand ist davon nicht betroffen."))) return;
  await guarded(async () => {
    await txDelete((s, m) => C.deleteImports(s, ids, m), one ? "Importvorgang gelöscht." : `${ids.length} Importvorgänge gelöscht.`);
    selection("imp").clear();
    st.ui.run = null;
    render();
  });
};

// ------------------------------------------------------------------ Vorschau und Abgleich
async function openRun(id) {
  const run = S().imports.find((r) => r.id === id);
  if (!run || !(await mayLeave())) return;
  // Vor dem Anzeigen speichern: Danach ist die Seite sofort bedienbar und kein Klick geht verloren
  if (run.status === "EINGELESEN") {
    const busy = st.busy;
    st.busy = true;
    try { await tx((s) => { s.imports.find((r) => r.id === id).status = "IN_PRUEFUNG"; }); } catch (e) { report(e); } finally { st.busy = busy; }
  }
  await go("imp", { ...HOME, run: id, rowState: "", rowOpen: run.rows.length === 1 ? [run.rows[0].line] : [], rowAll: false });
}
const ROW_STATE = { neu: ["neu", "ok"], geaendert: ["ändert Angaben", ""], pruefen: ["bitte prüfen", "warn"], fehler: ["Fehler", "err"], unveraendert: ["unverändert", "off"], uebernommen: ["übernommen", "ok"] };
const FIELD_STATE = { gleich: "gleich", neu: "neu", geaendert: "geändert", widerspruch: "Widerspruch", pruefen: "unsicher gelesen", unlesbar: "nicht verwertbar" };
const ACTION_TEXT = { neu: "neu angelegt", aktualisiert: "aktualisiert", unverändert: "war bereits vorhanden" };
const COLUMN_FIELD = () => (st.colField ??= new Map(C.EMPLOYEE_SECTIONS.flatMap((s) => s.fields.map((f) => [f.column, f]))));
const closed = (run) => ["UEBERNOMMEN", "VERWORFEN", "FEHLERHAFT"].includes(run.status);

function runView(run) {
  const doc = S().documents.find((d) => d.id === run.documentId);
  const original = run.file || doc ? btn("runFile", "Original öffnen", { ico: "open", data: { id: run.id } }) : "";
  const top = `<button type="button" class="link" data-act="nav" data-v="imp" style="margin-bottom:10px">Alle Importe</button>`;
  if (run.status === "FEHLERHAFT") return `${top}${head(C.runLabel(run), `Eingelesen am ${C.dateTime(run.at)}`, original + btn("runDel", "Löschen", { cls: "dan", ico: "pk", data: { id: run.id } }))}
    <div class="note err stack"><b>Der Import ist fehlgeschlagen.</b><div>${esc(run.error ?? "")}</div></div><p class="muted" style="margin-top:12px">Es wurde nichts übernommen. Sie können die Datei korrigieren und erneut einlesen${doc ? " oder das abgelegte Dokument von Hand zuordnen" : ""}.</p>
    ${doc ? `<div style="margin-top:12px">${docTable([doc])}</div>` : ""}`;
  const v = C.planRun(S(), run, st.today), done = closed(run), state = st.ui.rowState ?? "";
  const rows = v.rows.filter((r) => !state || r.state === state);
  const ready = v.rows.filter((r) => r.ready && r.row.include), same = v.rows.filter((r) => r.state === "unveraendert" && r.row.include);
  const applied = run.rows.some((r) => r.result && r.result.action !== "unverändert"), changesOld = v.rows.some((r) => r.existingId && r.fields.some((f) => ["neu", "geaendert", "widerspruch", "pruefen"].includes(f.state)));
  const canTake = !done && (ready.length || (same.length && !v.counts.fehler && !v.counts.pruefen));
  const filters = [["", `Alle (${v.rows.length})`], ...Object.entries(ROW_STATE).filter(([k]) => v.counts[k]).map(([k, [t]]) => [k, `${t} (${v.counts[k]})`])];
  return `${top}${head(C.runLabel(run), `${FORMAT_LABEL[run.format]}${run.ocr ? ", eingescannt" : ""} · eingelesen am ${C.dateTime(run.at)}`, original
    + (applied ? btn("runRevert", "Übernahme rückgängig", { ico: "undo", data: { id: run.id } }) : "")
    + (done && run.status === "VERWORFEN" ? btn("runReopen", "Wieder öffnen", { data: { id: run.id } }) : "")
    + (!done ? btn("runClose", applied ? "Rest verwerfen" : "Import abbrechen", { data: { id: run.id } }) : "")
    + trash("runDel", { id: run.id }, "Importvorgang löschen")
    + (canTake ? btn("runApply", ready.length ? `${ready.length} übernehmen` : "Als erledigt abschließen", { cls: "pri", data: { id: run.id } }) : ""))}
  <div class="row" style="margin-bottom:12px">${runChip(run)}<span class="muted">${count(run.counts.recognized, "Datensatz", "Datensätze")} erkannt${run.counts.created ? `, ${run.counts.created} neu angelegt` : ""}${run.counts.updated ? `, ${run.counts.updated} aktualisiert` : ""}</span></div>
  ${run.notes.length ? `<div class="note" style="margin-bottom:12px">${run.notes.map(esc).join("<br>")}</div>` : ""}
  ${run.ignoredColumns.length ? `<div class="note warn" style="margin-bottom:12px">Nicht zugeordnete Spalten (werden nicht übernommen): ${esc(run.ignoredColumns.join(", "))}</div>` : ""}
  ${!done && v.newInsurers.length ? `<div class="note" style="margin-bottom:12px">Neue Krankenkassen werden mit angelegt: ${esc(v.newInsurers.map((i) => i.name).join(", "))}.</div>` : ""}
  ${v.rows.length > 1 || (!done && changesOld && run.kind === "EMPLOYEES") ? `<div class="filter">${v.rows.length > 1 ? seg("rowFilter", state, filters) : ""}<span class="sp"></span>
    ${!done && changesOld && run.kind === "EMPLOYEES" ? `<div class="f"><label for="runFrom">Änderungen gültig ab</label><input type="date" id="runFrom" data-change="runFrom" value="${esc(run.validFrom || "")}"></div>` : ""}
    ${!done && v.rows.length > 1 ? `<label class="chk"><input type="checkbox" data-change="runAll"${v.rows.filter((r) => !r.row.result).every((r) => r.row.include) ? " checked" : ""}>Alle auswählen</label>` : ""}</div>` : ""}
  <div class="stack">${rows.slice(0, st.ui.rowAll ? 5000 : 60).map((r) => runRow(run, r, done)).join("")}</div>
  ${rows.length > 60 && !st.ui.rowAll ? `<div class="row" style="margin-top:12px">${btn("rowAll", `Alle ${rows.length} anzeigen`)}</div>` : ""}
  ${canTake && rows.length > 3 ? `<div class="row" style="margin-top:16px">${btn("runApply", ready.length ? `${ready.length} übernehmen` : "Als erledigt abschließen", { cls: "pri", data: { id: run.id } })}</div>` : ""}`;
}

function runRow(run, r, done) {
  const line = r.row.line, open = (st.ui.rowOpen ?? []).includes(line), [text, kind] = ROW_STATE[r.state], res = r.row.result;
  const people = run.kind === "EMPLOYEES";
  const type = people ? "employee" : "insurer", exists = res && (people ? emp(res.entityId) : S().insurers.some((i) => i.id === res.entityId));
  const summary = res ? `${ACTION_TEXT[res.action]}${res.fields.length ? `: ${res.fields.slice(0, 6).join(", ")}${res.fields.length > 6 ? ` und ${res.fields.length - 6} weitere` : ""}` : ""}`
    : r.state === "geaendert" ? r.fields.filter((f) => f.taken).map((f) => `${f.header}: ${f.current || "leer"} → ${f.value}`).slice(0, 3).join(" · ")
    : r.state === "fehler" ? r.errors[0] : r.state === "neu" && r.missing.length ? `es fehlt noch: ${r.missing.map((m) => m.label).join(", ")}` : "";
  const header = `<header>${!done && !res ? `<input type="checkbox" data-change="rowInclude" data-line="${line}"${r.row.include ? " checked" : ""} aria-label="${esc(r.label)} übernehmen">` : ""}
    <div class="t"><b>${esc(r.label)}</b>${r.matchedBy ? ` <span class="muted" style="font-size:13px">erkannt über ${esc(r.matchedBy)}</span>` : ""}${summary ? `<div class="sub muted" style="font-size:13.5px">${esc(summary)}</div>` : ""}</div>
    ${chip(text, kind)}${res && exists ? btn("rec", people ? "Personalakte öffnen" : "Krankenkasse öffnen", { cls: "sm", data: { type, id: res.entityId } }) : ""}
    ${!res ? btn("rowToggle", open ? "Schließen" : done ? "Ansehen" : "Prüfen", { cls: "sm", data: { line } }) : ""}</header>`;
  if (!open || res) return `<article class="rowcard">${header}</article>`;
  // Fehlende Pflicht- und Abrechnungsangaben gleich als leere Felder anbieten
  const known = new Set(r.fields.map((f) => f.id)), add = [];
  if (!done && people) {
    const wanted = [...r.missing.map((m) => C.FIELD_BY_PATH.get(m.field)?.column), ...(r.errors.some((e) => /Vorname fehlt/.test(e)) ? ["firstName"] : []), ...(r.errors.some((e) => /Nachname fehlt/.test(e)) ? ["lastName"] : []), ...(st.ui.addField?.line === line ? st.ui.addField.ids : [])];
    for (const id of new Set(wanted.filter((x) => x && !known.has(x)))) add.push({ id, header: C.RUN_COLUMNS.EMPLOYEES.find((c) => c.id === id)?.header ?? id, value: "", current: "", state: "leer", taken: false });
  }
  const same = r.fields.filter((f) => f.state === "gleich"), diff = r.fields.filter((f) => f.state !== "gleich");
  const rest = C.RUN_COLUMNS[run.kind].filter((c) => !known.has(c.id) && !add.some((a) => a.id === c.id) && !["employeeId", "status", "payFrom"].includes(c.id));
  return `<article class="rowcard">${header}<div class="b">
    ${r.question && !done ? questionBox(r) : ""}
    ${r.errors.filter((e) => e !== r.question).length ? `<div class="note err">${r.errors.filter((e) => e !== r.question).map(esc).join("<br>")}</div>` : ""}
    ${r.warnings.length ? `<div class="note warn">${r.warnings.map(esc).join("<br>")}</div>` : ""}
    ${diff.length || add.length ? `<div class="cmp"><table class="cmp"><thead><tr><th>Angabe</th><th>${r.existingId ? "Bisher" : ""}</th><th>Aus der Datei</th><th>${done ? "" : "Übernehmen"}</th></tr></thead><tbody>${[...diff, ...add].map((f) => fieldRow(line, f, done, !!r.existingId)).join("")}</tbody></table></div>` : '<p class="muted" style="margin:0">Keine Abweichungen zum gespeicherten Stand.</p>'}
    ${same.length ? `<details><summary class="muted" style="cursor:pointer">${count(same.length, "übereinstimmende Angabe", "übereinstimmende Angaben")}</summary><table class="cmp"><tbody>${same.map((f) => `<tr><td>${esc(f.header)}</td><td>${esc(f.value)}</td></tr>`).join("")}</tbody></table></details>` : ""}
    ${done ? "" : `<div class="filter" style="margin:0">
      ${people ? `<div class="f w"><label for="t${line}">Gehört zu</label><select id="t${line}" data-change="rowTarget" data-line="${line}">${opts([["auto", r.row.target === undefined || r.question ? (r.existingId ? `${empName(emp(r.existingId))} (automatisch erkannt)` : r.question ? "– bitte wählen –" : "neuer Mitarbeiter (automatisch erkannt)") : "automatisch erkennen"], ["neu", "Neuen Mitarbeiter anlegen"], ...empOptions()], r.row.target === null ? "neu" : r.question ? "auto" : r.row.target ?? "auto")}</select></div>` : ""}
      ${rest.length ? `<div class="f w"><label for="a${line}">Weitere Angabe ergänzen</label><select id="a${line}" data-change="rowAdd" data-line="${line}">${opts([["", "– wählen –"], ...rest.map((c) => [c.id, c.header])], "")}</select></div>` : ""}
      <span class="sp"></span>${r.ready && run.rows.length > 1 ? btn("rowApply", "Nur diesen übernehmen", { data: { id: run.id, line } }) : ""}</div>`}
  </div></article>`;
}
function questionBox(r) {
  return `<div class="q"><div>${esc(r.question)}</div><div class="row">${r.candidates.map((id) => (emp(id) ? btn("rowSame", r.candidates.length > 1 ? empName(emp(id)) : `Ja, ${empName(emp(id))}`, { cls: "sm", data: { line: r.row.line, id } }) : "")).join("")}${btn("rowSame", r.candidates.length > 1 ? "Neuen Mitarbeiter anlegen" : "Nein, neuen Mitarbeiter anlegen", { cls: "sm", data: { line: r.row.line, id: "neu" } })}</div></div>`;
}
function fieldRow(line, f, done, compare) {
  const def = COLUMN_FIELD().get(f.id), select = def?.kind === "select" && f.id !== "insurer";
  const list = f.id === "insurer" ? S().insurers.map((i) => i.name) : select ? (def.options ?? []).filter(([k]) => k !== "" && k !== "0").map(([, t]) => t) : null;
  const id = `v${line}.${f.id}`, d = `data-line="${line}" data-field="${esc(f.id)}"`;
  const note = f.state === "leer" ? "fehlt – bitte ergänzen" : [f.state === "neu" && !compare ? "" : FIELD_STATE[f.state], f.message].filter(Boolean).join(": ");
  const input = done ? esc(f.value) : `<input type="text" id="${esc(id)}" ${d} data-change="cell" value="${esc(f.value)}"${list ? ` list="l${esc(id)}"` : ""} aria-label="${esc(f.header)}" autocomplete="off">${list ? `<datalist id="l${esc(id)}">${list.map((x) => `<option value="${esc(x)}">`).join("")}</datalist>` : ""}`;
  const take = done || f.state === "leer" || f.state === "unlesbar" ? "" : `<label class="chk"><input type="checkbox" ${d} data-change="take" data-state="${f.state}"${f.taken ? " checked" : ""} aria-label="${esc(f.header)} übernehmen">${f.state === "widerspruch" ? "neuen Wert nehmen" : f.state === "pruefen" ? "ist richtig" : ""}</label>`;
  return `<tr class="${f.state}"><td>${esc(f.header)}</td><td class="old">${esc(f.current)}</td><td>${input}${note ? `<div class="msg">${esc(note)}</div>` : ""}</td><td>${take}</td></tr>`;
}

// ------------------------------------------------------------------ Bearbeiten der Vorschau
/** Änderung an einem Vorgang speichern und die Vorschau neu berechnen */
const editRun = (fn) => guarded(async () => {
  await tx((s, m) => { const run = s.imports.find((r) => r.id === st.ui.run); fn(run); run.counts = C.countRun(run, C.planRun(s, run, m.today)); });
  render();
});
const rowOf = (run, line) => run.rows.find((r) => r.line === Number(line));
CHANGES.rowInclude = (t) => editRun((run) => { rowOf(run, t.dataset.line).include = t.checked; });
CHANGES.runAll = (t) => editRun((run) => { for (const r of run.rows) if (!r.result) r.include = t.checked; });
CHANGES.runFrom = (t) => editRun((run) => { run.validFrom = t.value; });
CHANGES.rowTarget = (t) => editRun((run) => { const r = rowOf(run, t.dataset.line); delete r.assumed; if (t.value === "auto") delete r.target; else r.target = t.value === "neu" ? null : t.value; });
CHANGES.rowAdd = (t) => { const line = Number(t.dataset.line), id = t.value; if (!id) return; st.ui.addField = { line, ids: [...(st.ui.addField?.line === line ? st.ui.addField.ids : []), id] }; render(); document.getElementById(`v${line}.${id}`)?.focus(); };
CHANGES.cell = (t) => editRun((run) => {
  const r = rowOf(run, t.dataset.line), id = t.dataset.field, v = t.value.trim();
  if (v) r.values[id] = v; else delete r.values[id];
  // Von Hand eingetragen heißt geprüft: gilt als Entscheidung für diesen Wert
  if (r.hints) delete r.hints[id];
  r.decisions = { ...r.decisions, [id]: "take" };
});
CHANGES.take = (t) => editRun((run) => {
  const r = rowOf(run, t.dataset.line), id = t.dataset.field;
  if (t.checked && t.dataset.state === "pruefen") r.values[id] = r.hints[id].value;
  r.decisions = { ...r.decisions, [id]: t.checked ? "take" : "keep" };
});
ACTIONS.rowSame = (el) => editRun((run) => { const r = rowOf(run, el.dataset.line); delete r.assumed; r.target = el.dataset.id === "neu" ? null : el.dataset.id; });
ACTIONS.rowToggle = (el) => { const line = Number(el.dataset.line), list = st.ui.rowOpen ?? []; st.ui.rowOpen = list.includes(line) ? list.filter((x) => x !== line) : [...list, line]; render(); };
ACTIONS.rowFilter = (el) => { st.ui.rowState = el.dataset.v; render(); };
ACTIONS.rowAll = () => { st.ui.rowAll = true; render(); };

// ------------------------------------------------------------------ Übernehmen, Abbrechen, Zurücknehmen
async function applyLines(id, lines) {
  await st.files.safetyCopy("vor-import");
  const sum = await tx((s, m) => C.applyRun(s, s.imports.find((r) => r.id === id), m, lines));
  const run = S().imports.find((r) => r.id === id), what = run.kind === "EMPLOYEES" ? ["Mitarbeiter", "Mitarbeiter"] : ["Krankenkasse", "Krankenkassen"];
  const parts = [sum.created ? `${count(sum.created, ...what)} angelegt` : "", sum.updated ? `${sum.updated} aktualisiert` : "", sum.skipped ? `${sum.skipped} unverändert` : "", sum.open ? `${sum.open} noch offen` : ""].filter(Boolean);
  toast(`${parts.join(", ")}.${sum.newInsurers.length ? ` Neue Krankenkasse: ${sum.newInsurers.join(", ")} – bitte Beitragssätze ergänzen.` : ""}`, "ok");
  // Ein einzelner Mitarbeiter: gleich die Personalakte zeigen
  const only = run.rows.length === 1 && run.rows[0].result;
  if (only && run.kind === "EMPLOYEES") return openRecord("employee", only.entityId);
  render();
}
ACTIONS.runApply = (el) => guarded(() => applyLines(el.dataset.id));
ACTIONS.rowApply = (el) => guarded(() => applyLines(el.dataset.id, [Number(el.dataset.line)]));
ACTIONS.runFile = (el) => guarded(async () => {
  const run = S().imports.find((r) => r.id === el.dataset.id), doc = S().documents.find((d) => d.id === run.documentId), file = run.file || doc?.file;
  if (!file || !(await st.files.existsRel(file))) throw new C.UserError("Die Originaldatei ist nicht mehr vorhanden.");
  openFile(st.files.rel(file));
});
ACTIONS.runClose = async (el) => {
  const run = S().imports.find((r) => r.id === el.dataset.id), partial = run.rows.some((r) => r.result);
  if (!(await ask(partial ? "Offene Datensätze verwerfen?" : "Import abbrechen?", partial ? "Bereits übernommene Datensätze bleiben erhalten." : "Es wird nichts übernommen. Der Vorgang bleibt als „Verworfen“ in der Historie.", partial ? "Verwerfen" : "Import abbrechen"))) return;
  await guarded(async () => { await tx((s, m) => C.closeRun(s, s.imports.find((r) => r.id === run.id), m), partial ? "Offene Datensätze verworfen." : "Import abgebrochen."); go("imp", HOME); });
};
ACTIONS.runReopen = (el) => guarded(async () => { await tx((s) => { s.imports.find((r) => r.id === el.dataset.id).status = "IN_PRUEFUNG"; }); render(); });
ACTIONS.runRevert = async (el) => {
  if (!(await ask("Übernahme rückgängig machen?", "Neu angelegte Mitarbeiter kommen in den Papierkorb, geänderte erhalten ihren vorherigen Stand. Inzwischen bearbeitete oder abgerechnete Datensätze bleiben unverändert.", "Rückgängig machen"))) return;
  await guarded(async () => {
    const r = await tx((s, m) => C.revertRun(s, s.imports.find((x) => x.id === el.dataset.id), m));
    toast(`${count(r.reverted, "Datensatz", "Datensätze")} zurückgenommen.${r.kept.length ? ` Unverändert geblieben, weil inzwischen bearbeitet: ${r.kept.join("; ")}.` : ""}`, r.kept.length ? "warn" : "ok");
    render();
  });
};
