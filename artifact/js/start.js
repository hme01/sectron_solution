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

async function boot() {
  const desktop = window.claude?.use ? await window.claude.use('desktop').catch(() => null) : null;
  st.desktop = desktop;
  if (!desktop?.fs) {
    const state = desktop?.install ? await desktop.install.state().catch(() => 'unavailable') : 'unavailable';
    if (state === 'available') {
      gate('Als App installieren', '<p>Die Lohnabrechnung läuft als eigene App mit Symbol im Startmenü. Die Daten werden in einem Ordner auf diesem Rechner gespeichert.</p><ol><li>Auf „Als App installieren“ klicken und bestätigen.</li><li>Die App öffnet sich in einem eigenen Fenster.</li><li>Den Zugriff auf den Datenordner erlauben.</li></ol>', '<button class="btn acc" id="inst">Als App installieren</button>');
      document.getElementById('inst').onclick = async () => { const r = await desktop.install.request().catch(() => 'failed'); if (r === 'installed') gate('Wird installiert', '<p>Die App wird installiert und öffnet sich gleich in einem eigenen Fenster. Sie finden sie danach im Startmenü unter „Sectron Lohn“.</p>'); else if (r === 'failed' || r === 'unavailable') gate('Installation nicht möglich', '<p>Die Installation ist fehlgeschlagen. Bitte die Claude-Desktop-App aktualisieren und erneut versuchen.</p>'); };
    } else if (state === 'installed') {
      gate('Bereits installiert', '<p>Die App ist auf diesem Rechner installiert. Öffnen Sie sie über das Startmenü („Sectron Lohn“) oder hier:</p>', desktop.install.open ? '<button class="btn acc" id="openApp">App öffnen</button>' : '');
      const b = document.getElementById('openApp'); if (b) b.onclick = () => desktop.install.open().catch(() => {});
    } else {
      gate('Nur als Desktop-App nutzbar', '<p>Damit Gehälter, Steuer-IDs und IBANs nur auf Ihrem Rechner liegen, läuft diese Lohnabrechnung ausschließlich als installierte App.</p><ol><li>Die <b>Claude-Desktop-App</b> für Windows oder Mac öffnen (claude.ai/download).</li><li>Dieses Artefakt dort öffnen.</li><li>„Als App installieren“ wählen.</li></ol><p class="muted">Im Browser und auf dem Handy ist keine Nutzung möglich.</p>');
    }
    return;
  }
  desktop.app?.dock?.setIcon(drawIcon()).catch(() => {});
  desktop.window?.setOptions({ width: 1320, height: 880, minWidth: 900, minHeight: 620 }).catch(() => {});
  await ensureAccess();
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
