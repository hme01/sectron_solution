/* PDF-Vorlage: Texte und Gestaltung der Lohnabrechnung mit Live-Vorschau */
"use strict";

const tplCurrent = () => st.ui.tplDraft ?? S().template ?? {};
const tplNormal = t => JSON.stringify(C.validatePayslipTemplate(t || {}).template);
const tplDirty = () => st.ui.tplDraft != null && tplNormal(st.ui.tplDraft) !== tplNormal(S().template);
const colorf = (name, label, value) => `<div class="f"><label for="${name}">${esc(label)}</label><div class="colorf"><input type="color" id="${name}" name="${name}" value="${esc(value)}"><input type="text" data-color="${name}" value="${esc(value)}" maxlength="7" aria-label="${esc(label)} als Farbcode" spellcheck="false"></div></div>`;
function readTemplate(form) {
  const g = n => fv(form, n), texts = {};
  for (const k of Object.keys(C.PAYSLIP_TEXTS)) texts[k] = String(form.elements['t.' + k]?.value ?? '').trim();
  return {
    texts, message: String(form.elements.message?.value ?? ''),
    design: {
      font: g('d.font'), textColor: g('d.textColor'), accentColor: g('d.accentColor'), lineColor: g('d.lineColor'), lineWidth: Number(g('d.lineWidth')),
      headerFill: g('d.fillOn') ? g('d.headerFill') : '', logoShow: g('d.logoShow'), logoSize: g('d.logoSize'), logoAlign: g('d.logoAlign'),
      showVacation: g('d.showVacation'), showBank: g('d.showBank'),
    },
  };
}
VIEWS.tpl = () => {
  const t = tplCurrent(), r = C.resolvePayslipTemplate(t), d = r.design;
  const groups = {};
  for (const [k, def] of Object.entries(C.PAYSLIP_TEXTS)) (groups[def.group] ??= []).push([k, def]);
  const textVal = k => { const v = t.texts?.[k]; return typeof v === 'string' && v.trim() ? v : C.PAYSLIP_TEXTS[k].default; };
  const slips = S().payslips.filter(p => p.result && p.master).sort((a, b) => b.year - a.year || b.month - a.month || b.version - a.version).slice(0, 30);
  const saved = S().template?.updatedAt ? `Zuletzt übernommen am ${C.dateTime(S().template.updatedAt)}` : 'Aktuell gilt die Standardvorlage.';
  const sample = st.ui.tplSample && slips.some(p => p.id === st.ui.tplSample) ? st.ui.tplSample : 'beispiel';
  return `<div class="head"><div><h1>PDF-Vorlage</h1><p>Texte und Gestaltung der Lohnabrechnung anpassen. ${esc(saved)}</p></div>
    <div class="row"><span class="chip warn" id="tplDirty" ${tplDirty() ? '' : 'hidden'}>Nicht übernommen</span></div></div>
  <div class="tplgrid">
  <form data-form="tpl" data-guard class="stack" novalidate>
    <div class="note">Die übernommene Vorlage gilt für Entwürfe und neue Abschlüsse. Bereits abgeschlossene Abrechnungen behalten ihre Vorlage.</div>
    <div class="note err errors" hidden></div>
    <fieldset><legend>Gestaltung</legend><div class="grid g2">
      ${sel('d.font', 'Schrift', d.font, Object.fromEntries(Object.entries(C.PAYSLIP_FONTS).map(([k, v]) => [k, v.label])))}
      ${sel('d.lineWidth', 'Linienstärke', String(d.lineWidth), Object.fromEntries(Object.entries(C.LINE_WIDTHS)))}
      ${colorf('d.textColor', 'Schriftfarbe', d.textColor)}
      ${colorf('d.accentColor', 'Akzentfarbe (Titel, Überschriften, Summen)', d.accentColor)}
      ${colorf('d.lineColor', 'Linienfarbe', d.lineColor)}
      ${colorf('d.headerFill', 'Farbe der Hinterlegung', d.headerFill || '#eef2f6')}
      ${chk('d.fillOn', 'Tabellenköpfe farbig hinterlegen', !!d.headerFill)}
      ${chk('d.logoShow', 'Firmenlogo drucken', d.logoShow)}
      ${sel('d.logoSize', 'Logogröße', d.logoSize, Object.fromEntries(Object.entries(C.LOGO_SIZES).map(([k, v]) => [k, v.label])))}
      ${sel('d.logoAlign', 'Logo-Ausrichtung', d.logoAlign, { left: 'links', center: 'mittig', right: 'rechts' })}
      ${chk('d.showVacation', 'Urlaubsangaben zeigen', d.showVacation)}
      ${chk('d.showBank', 'Bankverbindung zeigen', d.showBank)}
    </div>${S().company?.logoId ? '' : '<p class="muted" style="font-size:13px;margin:10px 0 0">Noch kein Logo hinterlegt – unter „Firma“ hochladen.</p>'}</fieldset>
    <fieldset><legend>Mitteilung an alle Mitarbeiter</legend>
      <div class="f"><label for="message">Erscheint im Hinweisfeld oben rechts (höchstens 2 Zeilen, je 140 Zeichen)</label><textarea id="message" name="message" rows="2" maxlength="290" placeholder="z. B. Bitte Adressänderungen der Personalabteilung melden.">${esc(t.message || '')}</textarea></div></fieldset>
    <fieldset><legend>Texte</legend><p class="muted" style="font-size:13px;margin:0 0 10px">Leeres Feld = Standardtext. Gesetzlich nötige Angaben (Beträge, Kennzeichen, Korrekturhinweise) bleiben immer enthalten.</p>
      ${Object.entries(groups).map(([g, list], i) => `<details class="grp" ${i === 0 ? 'open' : ''}><summary>${esc(g)}</summary><div class="grid g2">
        ${list.map(([k, def]) => field('t.' + k, def.label, textVal(k), { ph: def.default, span: def.default.length > 60 ? 2 : 0 })).join('')}</div></details>`).join('')}
    </fieldset>
    <div class="row"><button class="btn pri" type="submit">Als Vorlage übernehmen</button><button class="btn" type="button" data-act="tplDiscard">Änderungen verwerfen</button><span class="sp"></span><button class="btn dan" type="button" data-act="tplReset">Auf Standard zurücksetzen</button></div>
  </form>
  <aside class="tplprev stack" aria-label="Vorschau">
    <div class="f"><label for="tplSample">Vorschau mit</label><select id="tplSample" data-change="tplSample"><option value="beispiel">Beispiel-Mitarbeiterin (erfunden)</option>
      ${slips.map((p) => `<option value="${esc(p.id)}" ${sample === p.id ? 'selected' : ''}>${MONTHS[p.month - 1]} ${p.year} · ${esc(C.payslipPerson(S(), p).name)}${p.version > 1 ? ' · V' + p.version : ''}${p.status === 'ENTWURF' ? ' (Entwurf)' : ''}</option>`).join('')}</select></div>
    <label class="chk"><input type="checkbox" id="tplWm" data-change="tplWm" ${st.ui.tplWm ? 'checked' : ''}>Mit Wasserzeichen „Entwurf“</label>
    <div class="paper" id="tplPaper"><p>Vorschau wird erstellt …</p></div>
    <div class="row"><button class="btn" data-act="tplOpen">Vorschau als PDF öffnen</button></div>
    <p class="muted" style="font-size:13px;margin:0">Die Vorschau zeigt Ihre Änderungen sofort, auch bevor Sie sie übernehmen. Sie wird nirgends abgelegt.</p>
  </aside></div>`;
};
let previewTimer = null, previewSeq = 0;
function schedulePreview(delay = 350) { clearTimeout(previewTimer); previewTimer = setTimeout(renderPreview, delay); }
function templateErrors(errors) {
  const box = document.querySelector('form[data-form=tpl] .errors'); if (!box) return;
  box.hidden = !errors.length;
  box.innerHTML = errors.length ? '<b>Bitte prüfen:</b><ul>' + errors.map(m => `<li>${esc(m)}</li>`).join('') + '</ul>' : '';
}
async function previewPdf() {
  const form = document.querySelector('form[data-form=tpl]');
  const { template, errors } = C.validatePayslipTemplate(form ? readTemplate(form) : tplCurrent());
  templateErrors(errors);
  const wm = !!document.getElementById('tplWm')?.checked;
  const id = document.getElementById('tplSample')?.value || 'beispiel';
  const p = id !== 'beispiel' && S().payslips.find(x => x.id === id);
  if (p) {
    const draft = wm || p.status === 'ENTWURF';
    return { bytes: await C.renderPdf(S(), p, { draft, finalizedAt: draft ? null : p.finalizedAt, template }), name: 'Vorlage_' + pdfName(p) };
  }
  const s = C.samplePayslip(S(), st.ui.year, st.ui.month);
  return { bytes: await C.renderPdf(s.store, s.payslip, { draft: wm, finalizedAt: wm ? null : new Date().toISOString(), template }), name: 'Vorlage_Beispiel.pdf' };
}
async function renderPreview() {
  const paper = document.getElementById('tplPaper'); if (!paper) return;
  const seq = ++previewSeq;
  try {
    const { bytes } = await previewPdf();
    if (seq !== previewSeq) return;
    const doc = await openPdf(bytes);
    try {
      const page = await doc.getPage(1);
      if (seq !== previewSeq) return;
      const width = paper.clientWidth || 500, ratio = Math.min(window.devicePixelRatio || 1, 2);
      const vp = page.getViewport({ scale: (width / page.getViewport({ scale: 1 }).width) * ratio });
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(vp.width); canvas.height = Math.round(vp.height);
      canvas.setAttribute('role', 'img'); canvas.setAttribute('aria-label', 'Vorschau der Lohnabrechnung mit der bearbeiteten Vorlage');
      await page.render({ canvasContext: canvas.getContext('2d'), viewport: vp }).promise;
      if (seq === previewSeq) paper.replaceChildren(canvas);
    } finally { doc.destroy(); }
  } catch (e) {
    console.error(e);
    if (seq === previewSeq) paper.innerHTML = `<p>Vorschau nicht möglich: ${esc(friendly(e))}</p>`;
  }
}
function templateChanged() {
  const form = document.querySelector('form[data-form=tpl]'); if (!form) return;
  st.ui.tplDraft = readTemplate(form);
  st.dirty = false; // der Entwurf bleibt beim Verlassen der Seite erhalten
  const chip = document.getElementById('tplDirty'); if (chip) chip.hidden = !tplDirty();
  schedulePreview();
}

ACTIONS.tplDiscard = () => { st.ui.tplDraft = null; render(); };
ACTIONS.tplReset = () => { st.ui.tplDraft = {}; render(); toast('Standardvorlage geladen. Mit „Als Vorlage übernehmen“ wird sie gespeichert.'); };
ACTIONS.tplOpen = () => guarded(async () => {
  const { bytes, name } = await previewPdf();
  openFile(await st.files.write(st.files.join(st.files.dirs.preview, name), bytes));
});
FORMS.tpl = (form) => guarded(async () => {
  const { template, errors } = C.validatePayslipTemplate(readTemplate(form));
  templateErrors(errors);
  if (errors.length) { form.querySelector('.errors')?.scrollIntoView({ block: 'nearest' }); return; }
  const isDefault = !Object.keys(template.texts).length && !template.message && !Object.keys(template.design).length;
  await tx((s) => { s.template = isDefault ? null : { ...template, updatedAt: new Date().toISOString() }; }, isDefault ? 'Standardvorlage gilt wieder.' : 'Vorlage übernommen. Sie gilt ab sofort für Entwürfe und neue Abschlüsse.');
  st.ui.tplDraft = null;
  render();
});
AFTER.tpl = () => schedulePreview(0);
CHANGES.tplSample = (t) => { st.ui.tplSample = t.value; schedulePreview(0); };
CHANGES.tplWm = (t) => { st.ui.tplWm = t.checked; schedulePreview(0); };
CHANGES.tpl = () => templateChanged();
INPUTS.tpl = (t) => {
  // Farbcode-Feld und Farbwähler synchron halten
  if (t.dataset.color !== undefined) {
    const v = t.value.trim(), picker = t.form.elements[t.dataset.color];
    if (!/^#[0-9a-fA-F]{6}$/.test(v) || !picker) return;
    picker.value = v.toLowerCase();
  } else if (t.type === 'color') { const text = t.form.querySelector(`[data-color="${t.name}"]`); if (text) text.value = t.value; }
  templateChanged();
};
