/* Dokumente: Ablage, Zuordnung zu Personalakten und Krankenkassen, Öffnen, Löschen */
"use strict";

/** Dokumenttabelle (auch in der Personalakte) */
function docTable(list, o = {}) {
  const person = o.person !== false;
  return `<div class="tbl cards"><table><thead><tr>${o.select ? `<th class="c">${checkAll("dok", list.map((d) => d.id))}</th>` : ""}<th>Dokument</th><th>Art</th>${person ? "<th>Gehört zu</th>" : ""}<th>Abgelegt</th><th></th></tr></thead><tbody>
    ${list.map((d) => {
      const sug = !d.employeeId && !d.insurerId && d.suggestion && emp(d.suggestion.employeeId);
      return `<tr class="${o.select ? "" : "nosel"}">${o.select ? `<td class="c">${checkOne("dok", d.id, d.name)}</td>` : ""}
      <td><button type="button" class="link" data-act="docOpen" data-id="${esc(d.id)}">${esc(d.name)}</button><div class="sub">${(d.size / 1024).toLocaleString("de-DE", { maximumFractionDigits: 0 })} KB${d.ocr ? " · Scan" : ""}${d.importId && S().imports.some((r) => r.id === d.importId) ? ` · <button type="button" class="link" data-act="rec" data-type="import" data-id="${esc(d.importId)}">Import ansehen</button>` : ""}</div></td>
      <td><select data-change="docKind" data-id="${esc(d.id)}" aria-label="Art von ${esc(d.name)}">${opts(C.DOCUMENT_KINDS, d.kind)}</select></td>
      ${person ? `<td>${sug ? `<div class="row" style="margin-bottom:6px"><span class="sub">Vorschlag: ${esc(empName(sug))} (${esc(d.suggestion.reason)})</span>${btn("docYes", "Ja, zuordnen", { cls: "sm", data: { id: d.id, emp: sug.id } })}</div>` : ""}
        <select data-change="docOwner" data-id="${esc(d.id)}" aria-label="Zuordnung von ${esc(d.name)}">${opts([["", "– nicht zugeordnet –"], ...empOptions(null, (e) => !e.archived || e.id === d.employeeId).map(([k, t]) => [`e:${k}`, t]), ...[...S().insurers].sort((a, b) => a.name.localeCompare(b.name, "de")).map((i) => [`k:${i.id}`, `Krankenkasse: ${i.name}`])], d.employeeId ? `e:${d.employeeId}` : d.insurerId ? `k:${d.insurerId}` : "")}</select></td>` : ""}
      <td class="muted">${esc(C.dateTime(d.uploadedAt))}</td><td class="a">${ibtn("docReveal", "folder", "Im Ordner zeigen", { id: d.id })}${trash("docDel", { id: d.id }, "Dokument löschen")}</td></tr>`;
    }).join("")}</tbody></table></div>`;
}

VIEWS.dok = () => {
  const all = S().documents, open = all.filter((d) => !d.employeeId && !d.insurerId), tab = st.ui.dokTab ?? (open.length ? "offen" : "alle");
  const q = (st.ui.dokQ ?? "").toLowerCase(), kind = st.ui.dokKind ?? "";
  const who = (d) => (d.employeeId && emp(d.employeeId) ? empName(emp(d.employeeId)) : insurerName(d.insurerId));
  const list = (tab === "offen" ? open : all).filter((d) => (!kind || d.kind === kind) && (!q || `${d.name} ${who(d)}`.toLowerCase().includes(q))).sort((a, b) => b.uploadedAt.localeCompare(a.uploadedAt));
  for (const id of chosen("dok")) if (!all.some((d) => d.id === id)) selection("dok").delete(id);
  return `${head("Dokumente", "Originale bleiben erhalten, bis Sie sie löschen.")}
  ${dropZone({ text: "Dokumente werden erkannt und dem passenden Mitarbeiter oder der Krankenkasse zugeordnet. Unklare Fälle landen unter „Noch nicht zugeordnet“." })}
  <div class="filter" style="margin-top:16px">${seg("dokTab", tab, [["offen", `Noch nicht zugeordnet (${open.length})`], ["alle", `Alle (${all.length})`]])}<span class="sp"></span>
    <div class="f"><label for="dokKind">Art</label><select id="dokKind" data-ui="dokKind">${opts([["", "Alle"], ...Object.entries(C.DOCUMENT_KINDS)], kind)}</select></div>
    <div class="f"><label for="dokQ">Suchen</label><input type="text" id="dokQ" data-live="dokQ" value="${esc(st.ui.dokQ ?? "")}" placeholder="Dateiname, Mitarbeiter" autocomplete="off"></div></div>
  ${bulkBar("dok", btn("docAssign", "Zuordnen", { cls: "sm" }) + btn("docDel", "Löschen", { cls: "sm dan", ico: "pk" }))}
  ${list.length ? docTable(list, { select: true }) : `<div class="card empty">${tab === "offen" ? "Alle Dokumente sind zugeordnet." : "Keine Dokumente gefunden."}</div>`}`;
};
ACTIONS.dokTab = (el) => { st.ui.dokTab = el.dataset.v; render(); };

const docById = (id) => S().documents.find((d) => d.id === id);
ACTIONS.docOpen = (el) => guarded(async () => {
  const d = docById(el.dataset.id);
  if (!(await st.files.existsRel(d.file))) throw new C.UserError(`Die Datei „${d.name}“ fehlt im Datenordner. Vermutlich wurde sie dort verschoben oder gelöscht.`);
  openFile(st.files.rel(d.file));
});
ACTIONS.docReveal = (el) => guarded(() => st.files.reveal(st.files.rel(docById(el.dataset.id).file)));

const ownerOf = (value) => ({ employeeId: value.startsWith("e:") ? value.slice(2) : null, insurerId: value.startsWith("k:") ? value.slice(2) : null });
/** Zuordnen; ein noch offener Importvorschlag aus dem Dokument folgt der neuen Zuordnung */
function assign(s, m, id, to) {
  C.assignDocument(s, id, to, m);
  const run = s.imports.find((r) => r.documentId === id && ["EINGELESEN", "IN_PRUEFUNG"].includes(r.status));
  if (run?.kind === "EMPLOYEES" && to.employeeId) for (const r of run.rows) { r.target = to.employeeId; r.assumed = true; }
}
CHANGES.docOwner = (t) => guarded(async () => { await tx((s, m) => assign(s, m, t.dataset.id, ownerOf(t.value)), t.value ? "Zugeordnet." : "Zuordnung entfernt."); render(); });
CHANGES.docKind = (t) => guarded(async () => { await tx((s, m) => C.assignDocument(s, t.dataset.id, { kind: t.value }, m), "Dokumentart geändert."); render(); });
ACTIONS.docYes = (el) => guarded(async () => { await tx((s, m) => assign(s, m, el.dataset.id, { employeeId: el.dataset.emp }), "Zugeordnet."); render(); });
ACTIONS.docAssign = async () => {
  const ids = chosen("dok");
  const done = await dialog({
    title: `${count(ids.length, "Dokument", "Dokumente")} zuordnen`, ok: "Zuordnen",
    body: sel("owner", "Gehört zu", "", [["", "– bitte wählen –"], ...empOptions().map(([k, t]) => [`e:${k}`, t]), ...S().insurers.map((i) => [`k:${i.id}`, `Krankenkasse: ${i.name}`])]),
    submit: (form) => { const v = fv(form, "owner"); if (!v) throw fieldError("owner", "Bitte auswählen, wozu die Dokumente gehören."); return tx((s, m) => { for (const id of ids) assign(s, m, id, ownerOf(v)); }, "Zugeordnet.").then(() => true); },
  });
  if (done) { selection("dok").clear(); render(); }
};
ACTIONS.docDel = async (el) => {
  const ids = el.dataset.id ? [el.dataset.id] : chosen("dok");
  if (!(await ask(ids.length === 1 ? `„${docById(ids[0]).name}“ löschen?` : `${ids.length} Dokumente löschen?`, "Bereits übernommene Angaben bleiben in der Personalakte. Das Original liegt danach im Papierkorb."))) return;
  await guarded(async () => { await txDelete((s, m) => C.deleteDocuments(s, ids, m), ids.length === 1 ? "Dokument gelöscht." : `${ids.length} Dokumente gelöscht.`); selection("dok").clear(); render(); });
};
