/* Sectron Lohn als eine Datei: wird aus dem Artefakt heruntergeladen und mit Edge oder Chrome geöffnet.
   Ersetzt die Schnittstelle der Claude-Desktop-App: Der Anwender wählt einen Ordner auf seinem Rechner,
   dort liegen alle Daten. Alle Bausteine stecken gepackt in dieser Datei; es wird nichts nachgeladen. */
"use strict";

const LohnDatei = (() => {
  // ---------------------------------------------------------------- mitgelieferte Bausteine
  const urls = new Map();
  /** Adresse eines Bausteins (entpackt ihn beim ersten Gebrauch) */
  function baustein(name) {
    if (!urls.has(name)) urls.set(name, unpack(name).then((b) => URL.createObjectURL(b)));
    return urls.get(name);
  }
  async function unpack(name) {
    const packed = Uint8Array.from(atob(document.getElementById(`baustein:${name}`).textContent.trim()), (c) => c.charCodeAt(0));
    const stream = new Blob([packed]).stream().pipeThrough(new DecompressionStream("gzip"));
    return new Blob([await new Response(stream).arrayBuffer()], { type: name.endsWith(".json") ? "application/json" : "text/javascript" });
  }
  const pdfWorker = async () => new Worker(await baustein("pdf.worker.js"));

  // ---------------------------------------------------------------- Merkzettel: gewählter Ordner
  const db = () => new Promise((ok, no) => { const q = indexedDB.open("sectron-lohn", 1); q.onupgradeneeded = () => q.result.createObjectStore("merken"); q.onsuccess = () => ok(q.result); q.onerror = () => no(q.error); });
  async function memory(mode, run) {
    const d = await db();
    try { return await new Promise((ok, no) => { const t = d.transaction("merken", mode), q = run(t.objectStore("merken")); t.oncomplete = () => ok(q.result); t.onerror = t.onabort = () => no(t.error); }); } finally { d.close(); }
  }
  const remembered = () => memory("readonly", (s) => s.get("ordner")).catch(() => null);
  const remember = (h) => memory("readwrite", (s) => s.put(h, "ordner")).catch((e) => console.warn(e));

  // ---------------------------------------------------------------- Dateizugriff
  const HOME = "", NAME = "Lohnabrechnung-Daten";
  const CODES = { NotFoundError: "ENOENT", TypeMismatchError: "ENOENT", NotAllowedError: "EACCES", NoModificationAllowedError: "EBUSY", InvalidModificationError: "EBUSY", QuotaExceededError: "ENOSPC" };
  const MIME = { pdf: "application/pdf", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp" };

  function folderFs(root) {
    const parts = (p) => p.split("/").filter(Boolean).slice(1); // erster Teil ist der Datenordner selbst
    const wrap = (fn) => async (...a) => { try { return await fn(...a); } catch (e) { throw CODES[e.name] ? new Error(`${CODES[e.name]}: ${e.message}`) : e; } };
    async function dir(list, create = false) { let h = root; for (const n of list) h = await h.getDirectoryHandle(n, { create }); return h; }
    async function file(p, create = false) { const l = parts(p), name = l.pop(); return (await dir(l)).getFileHandle(name, { create }); }
    async function find(p) {
      const l = parts(p);
      if (!l.length) return root;
      const name = l.pop();
      try {
        const d = await dir(l);
        return await d.getFileHandle(name).catch((e) => (e.name === "TypeMismatchError" ? d.getDirectoryHandle(name) : Promise.reject(e)));
      } catch (e) { if (["NotFoundError", "TypeMismatchError"].includes(e.name)) return null; throw e; }
    }
    /** Der Browser schreibt zuerst eine Zweitdatei und tauscht sie beim Schließen aus – nie halbe Dateien */
    async function put(p, data) {
      const known = await find(p), w = await (await file(p, true)).createWritable();
      try { await w.write(data); await w.close(); } catch (e) {
        await w.abort().catch(() => {});
        if (!known) await rm(p).catch(() => {}); // keine leere Datei zurücklassen
        throw e;
      }
    }
    const blob = async (p) => (await file(p)).getFile();
    const rm = async (p) => { const l = parts(p), name = l.pop(); await (await dir(l)).removeEntry(name); };
    return {
      blob: wrap(blob),
      mkdir: wrap(async (p) => { await dir(parts(p), true); }),
      exists: wrap(async (p) => !!(await find(p))),
      stat: wrap(async (p) => {
        const h = await find(p);
        if (!h) throw new Error(`ENOENT: ${p}`);
        if (h.kind === "directory") return { size: 0, mtimeMs: 0, isFile: false, isDirectory: true };
        const f = await h.getFile();
        return { size: f.size, mtimeMs: f.lastModified, isFile: true, isDirectory: false };
      }),
      readdir: wrap(async (p) => { const out = []; for await (const [name, h] of (await dir(parts(p))).entries()) out.push({ name, isFile: h.kind === "file", isDirectory: h.kind === "directory" }); return out; }),
      readFile: wrap(async (p, enc) => { const f = await blob(p); return enc === "utf8" ? f.text() : new Uint8Array(await f.arrayBuffer()); }),
      writeFile: wrap(put),
      rm: wrap(rm),
      rename: wrap(async (a, b) => { await put(b, await blob(a)); await rm(a); }),
      copyFile: wrap(async (a, b) => { await put(b, await blob(a)); }),
    };
  }

  const has = (dir, name) => dir.getFileHandle(name).then(() => true, () => false);
  /** Der gewählte Ordner selbst oder – wenn dort schon andere Dateien liegen – ein eigener Ordner darin */
  async function dataFolder(picked) {
    if (await has(picked, "daten.json")) return picked;
    const own = new Set(["Abrechnungen", "Dokumente", "Importe", "Sicherungen", "Vorschau", "Austausch"]);
    let foreign = false;
    for await (const [name] of picked.entries()) if (!own.has(name) && !/^Sectron Lohn.*\.html$|^desktop\.ini$|^\./i.test(name)) foreign = true;
    return foreign ? picked.getDirectoryHandle(NAME, { create: true }) : picked;
  }

  function desktop(root) {
    const fs = folderFs(root), rel = (p) => p.split("/").slice(2).join(" › ");
    const where = (p) => toast(rel(p) ? `Im Datenordner „${root.name}“: ${rel(p)}` : `Ihre Daten liegen im Ordner „${root.name}“. Bitte im Explorer öffnen.`, "ok");
    return {
      label: root.name, fs, os: { homedir: async () => HOME, platform: async () => "browser" },
      shell: {
        /** PDF und Bilder zeigt der Browser; andere Dateien gibt er als Kopie an das passende Programm weiter */
        async openPath(p) {
          if (!rel(p)) return where(p);
          const name = p.split("/").at(-1), mime = MIME[name.split(".").at(-1).toLowerCase()], url = URL.createObjectURL(new Blob([await fs.blob(p)], { type: mime ?? "application/octet-stream" }));
          setTimeout(() => URL.revokeObjectURL(url), 600000);
          const show = () => {
            if (mime) return window.open(url, "_blank");
            Object.assign(document.createElement("a"), { href: url, download: name }).click();
            return true;
          };
          if (!show()) toast(`${name} ist fertig.`, "ok", { label: "Öffnen", run: show });
        },
        showItemInFolder: async (p) => where(p),
      },
    };
  }

  // ---------------------------------------------------------------- Start
  const picker = () => typeof window.showDirectoryPicker === "function";
  async function open(picked) {
    const root = await dataFolder(picked);
    st.desktop = desktop(root);
    await start();
  }
  async function choose() {
    let picked;
    try { picked = await window.showDirectoryPicker({ id: "sectron-lohn", mode: "readwrite", startIn: "documents" }); }
    catch (e) { if (e.name !== "AbortError") throw e; return gateFolder("Es wurde noch kein Ordner freigegeben. Bitte einen Ordner auswählen und die Rückfrage mit „Zulassen“ bestätigen."); }
    await remember(picked);
    await open(picked);
  }
  const click = (id, fn) => { const b = document.getElementById(id); if (b) b.onclick = () => { b.disabled = true; fn().catch((e) => { console.error(e); gateFolder(`Der Ordner konnte nicht geöffnet werden: ${friendly(e)}`); }); }; };
  const note = (text) => (text ? `<div class="note warn">${esc(text)}</div>` : "");

  function gateFolder(message = "") {
    gate("Wo sollen die Daten liegen?", `${note(message)}<ol><li>Auf „Ordner auswählen“ klicken.</li><li>Im Fenster einen neuen Ordner anlegen, zum Beispiel <b>Sectron Lohn</b> unter „Dokumente“, und ihn auswählen.</li><li>Die Rückfrage des Browsers mit „Zulassen“ bestätigen.</li></ol><p class="muted">Sie haben schon einen Ordner <b>${NAME}</b>? Dann diesen auswählen, alle Daten sind sofort da. „Desktop“ und „Dokumente“ selbst sperrt der Browser, ein Ordner darin funktioniert.</p>`, '<button class="btn acc" id="pick">Ordner auswählen</button>');
    click("pick", choose);
  }
  function gateReturn(handle, message = "") {
    gate("Willkommen zurück", `${note(message)}<p>Ihre Daten liegen im Ordner <b>${esc(handle.name)}</b>. Der Browser fragt beim Öffnen, ob Sectron Lohn darauf zugreifen darf. Bitte mit „Zulassen“ bestätigen.</p>`, '<button class="btn acc" id="go">Sectron Lohn öffnen</button><button class="btn" id="pick">Anderen Ordner wählen</button>');
    click("go", async () => {
      if ((await handle.requestPermission({ mode: "readwrite" })) !== "granted") return gateReturn(handle, "Ohne diese Freigabe kann das Programm nichts lesen und speichern.");
      try { await open(handle); } catch (e) { if (e.name !== "NotFoundError") throw e; gateFolder(`Der Ordner „${handle.name}“ wurde nicht gefunden. Wurde er verschoben oder umbenannt? Bitte neu auswählen.`); }
    });
    click("pick", choose);
  }
  /** Zwei Fenster mit demselben Datenbestand vermeiden; die Sperre endet mit dem Schließen des Tabs */
  const onlyWindow = () => new Promise((ok) => {
    if (!navigator.locks) return ok(true);
    navigator.locks.request("sectron-lohn", { ifAvailable: true }, (lock) => { ok(!!lock); return lock ? new Promise(() => {}) : null; }).catch(() => ok(true));
  });
  async function begin() {
    const icon = Object.assign(document.createElement("link"), { rel: "icon", href: drawIcon() });
    document.head.append(icon);
    if (!picker()) {
      return gate("Bitte mit Microsoft Edge öffnen", '<p>Dieser Browser kann keinen Ordner auf dem Rechner beschreiben. Microsoft Edge ist auf jedem Windows-Rechner vorhanden, Google Chrome geht auch.</p><ol><li>Die Datei <b>Sectron Lohn.html</b> im Explorer mit der rechten Maustaste anklicken.</li><li>„Öffnen mit“ und dann „Microsoft Edge“ wählen.</li></ol>');
    }
    if (!(await onlyWindow())) {
      gate("Sectron Lohn ist schon geöffnet", "<p>Das Programm läuft bereits in einem anderen Tab oder Fenster. Bitte dort weiterarbeiten und diesen Tab schließen.</p>", '<button class="btn" id="again">Erneut versuchen</button>');
      document.getElementById("again").onclick = () => location.reload();
      return;
    }
    const handle = await remembered();
    if (!handle) return gateFolder();
    if ((await handle.queryPermission({ mode: "readwrite" }).catch(() => "prompt")) === "granted") return open(handle).catch(() => gateReturn(handle));
    gateReturn(handle);
  }
  return { baustein, pdfWorker, begin };
})();
window.LohnDatei = LohnDatei;
