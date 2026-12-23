/* Start: Installation als App, Freigabe des Datenordners, Laden der Daten */
"use strict";

function gate(title, body, actions = '') {
  root.innerHTML = `<div class="gate"><div class="l"><img src="logo-white.svg" alt="Sectron Solutions"><h1>Lohnabrechnung</h1>
    <p>Brutto-Netto-Abrechnung mit amtlicher Lohnsteuer, Sozialversicherung und PDF-Lohnabrechnung – als eigenes Programm auf Ihrem Rechner.</p>
    <ul><li>Daten bleiben ausschließlich auf diesem Rechner</li><li>Import aus CSV, Excel, PDF und Scans</li><li>Digitale Personalakte, Urlaub und Archiv</li><li>Tägliche automatische Sicherung</li></ul></div>
    <div class="r"><div class="card stack"><h2>${title}</h2>${body}${actions ? `<div class="row">${actions}</div>` : ''}</div></div></div>`;
}

function drawIcon() {
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = '#0e1b2a'; g.beginPath(); g.roundRect(0, 0, 256, 256, 56); g.fill();
  g.fillStyle = '#e39b2e'; g.fillRect(58, 176, 140, 14);
  g.fillStyle = '#ffffff'; g.font = 'bold 132px Segoe UI, Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'alphabetic'; g.fillText('€', 128, 160);
  return c.toDataURL('image/png');
}

const capability = (name) => (window.claude?.use ? window.claude.use(name).catch(() => null) : Promise.resolve(null));

async function boot() {
  // Heruntergeladene Fassung: arbeitet ohne Claude mit einem Ordner auf dem Rechner
  if (window.LohnDatei) return LohnDatei.begin();
  const desktop = await capability('desktop');
  st.desktop = desktop;
  if (!desktop?.fs) return offerDownload(desktop?.install);
  desktop.app?.dock?.setIcon(drawIcon()).catch(() => {});
  desktop.window?.setOptions({ width: 1320, height: 880, minWidth: 900, minHeight: 620 }).catch(() => {});
  await ensureAccess();
}

/** Artefaktseite: das ganze Programm als eine Datei anbieten */
const PROGRAM = 'Sectron Lohn.html';
let program = null, saver = null;
const loadProgram = () => (program ??= fetch('download/programm.txt').then((r) => (r.ok ? r.blob() : Promise.reject(new Error(`HTTP ${r.status}`)))).catch((e) => { program = null; throw e; }));

async function offerDownload(install, message = '') {
  saver ??= capability('downloads');
  loadProgram().catch(() => {});
  const state = install ? await install.state().catch(() => 'unavailable') : 'unavailable';
  gate('Sectron Lohn herunterladen', `${message ? `<div class="note warn">${esc(message)}</div>` : ''}<p>Das ganze Programm ist eine einzige Datei. Sie brauchen kein weiteres Programm, nur Microsoft Edge oder Google Chrome.</p><ol><li>Auf „Herunterladen“ klicken und das Speichern bestätigen.</li><li>Die Datei <b>${PROGRAM}</b> doppelt anklicken.</li><li>Einen Ordner für Ihre Daten auswählen. Fertig.</li></ol>`,
    `<button class="btn acc" id="load">Herunterladen</button>${state === 'available' ? '<button class="btn" id="inst">In Claude als App installieren</button>' : state === 'installed' && install.open ? '<button class="btn" id="openApp">Installierte App öffnen</button>' : ''}`);
  const on = (id, fn) => { const b = document.getElementById(id); if (b) b.onclick = () => fn(b); };
  on('load', async (b) => {
    b.disabled = true; b.textContent = 'Wird vorbereitet …';
    try {
      const [data, downloads] = await Promise.all([loadProgram(), saver]);
      if (!downloads) return offerDownload(install, 'In dieser Ansicht lässt sich keine Datei speichern. Bitte diese Seite auf dem Laptop im Browser unter claude.ai öffnen und dort angemeldet sein.');
      await downloads.save({ filename: PROGRAM, data });
      gate('Sectron Lohn ist heruntergeladen', `<ol><li>Im Ordner „Downloads“ liegt die Datei <b>${PROGRAM}</b>. Am besten auf den Desktop ziehen.</li><li>Doppelt anklicken. Öffnet sich ein anderer Browser als Edge oder Chrome: rechte Maustaste, „Öffnen mit“, „Microsoft Edge“.</li><li>Einen Ordner für Ihre Daten auswählen und mit „Zulassen“ bestätigen.</li></ol><p class="muted">Diese Seite brauchen Sie erst wieder für eine neue Programmversion. Dann die Datei ersetzen; Ihre Daten bleiben im Ordner.</p>`, '<button class="btn" id="more">Noch einmal herunterladen</button>');
      on('more', () => offerDownload(install));
    } catch (e) {
      if (e?.code !== 'declined') console.warn(e);
      offerDownload(install, { declined: '', rate_limited: 'Es ist noch eine Speicheranfrage offen. Bitte kurz warten und erneut klicken.', host_unavailable: 'Hier lässt sich keine Datei speichern. Bitte die Seite auf dem Laptop im Browser öffnen.' }[e?.code] ?? 'Das Herunterladen hat nicht geklappt. Bitte die Seite neu laden und noch einmal versuchen.');
    }
  });
  on('inst', async () => {
    const r = await install.request().catch(() => 'failed');
    if (r === 'installed') gate('Wird installiert', '<p>Die App wird installiert und öffnet sich gleich in einem eigenen Fenster. Sie finden sie danach im Startmenü unter „Sectron Lohn“.</p>');
    else if (r !== 'cancelled') offerDownload(install, 'Die Installation hat nicht geklappt. Bitte stattdessen die Datei herunterladen.');
  });
  on('openApp', () => install.open().catch(() => {}));
}

async function ensureAccess() {
  const d = st.desktop;
  const state = await d.permissions.state('full-access').catch(() => 'unavailable');
  if (state === 'granted') return start();
  if (state === 'prompt') {
    gate('Zugriff auf den Datenordner', '<p>Die App speichert Stammdaten, Dokumente und Abrechnungen im Ordner <b>Lohnabrechnung-Daten</b> in Ihrem Benutzerordner. Dafür fragt Claude nach „Vollzugriff“ – einmal je Programmversion.</p><p class="muted">Die App liest und schreibt nur in diesem Ordner und öffnet fertige PDFs mit Ihrem PDF-Programm. Sie führt keine Programme aus.</p>', '<button class="btn acc" id="allow">Zugriff erlauben</button>');
    document.getElementById('allow').onclick = async () => { await d.permissions.request(['full-access']).catch(() => null); ensureAccess(); };
  } else if (state === 'denied') {
    gate('Zugriff abgelehnt', '<p>Ohne Zugriff auf den Datenordner kann die App nichts speichern. Sie können die Freigabe in den Berechtigungen der App ändern.</p>', '<button class="btn acc" id="manage">Berechtigungen öffnen</button><button class="btn" id="again">Erneut prüfen</button>');
    document.getElementById('manage').onclick = () => d.permissions.manage().then(ensureAccess).catch(() => {});
    document.getElementById('again').onclick = ensureAccess;
  } else {
    gate('Zugriff derzeit nicht verfügbar', '<p>Die Claude-Desktop-App kann den Dateizugriff gerade nicht freigeben – z. B. während sie sich anmeldet, wenn eine andere Organisation ausgewählt ist oder wenn Ihre Organisation Vollzugriff nicht erlaubt.</p>', '<button class="btn acc" id="again">Erneut prüfen</button>');
    document.getElementById('again').onclick = ensureAccess;
  }
}

async function start() {
  try {
    const d = st.desktop;
    const [home, platform, user] = await Promise.all([d.os.homedir(), d.os.platform(), Promise.resolve(d.os.username?.()).catch(() => "")]);
    st.user = user || "";
    st.files = makeFiles(d, home, platform);
    await st.files.init();
    st.store = await st.files.load();
    if (!st.store.company && !st.store.employees.length) st.view = 'firma';
    render();
  } catch (e) {
    console.error(e);
    gate('Daten konnten nicht geladen werden', `<p>${esc(friendly(e))}</p><p class="muted">Die Datei <span class="mono">daten.json</span> im Ordner Lohnabrechnung-Daten ist eventuell beschädigt. Unter „Sicherungen“ liegen frühere Stände.</p>`, '<button class="btn acc" id="again">Erneut versuchen</button>');
    document.getElementById('again').onclick = start;
  }
}

// Schließen mit nicht gespeicherten Eingaben: Rückfrage des Systems
window.addEventListener("beforeunload", (ev) => { if (st.dirty || st.busy) ev.preventDefault(); });

boot();
