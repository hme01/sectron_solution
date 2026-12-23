/**
 * Startet die gebaute App (artifact/dist) in Chromium mit nachgebildeter Desktop-Schnittstelle:
 * Dateizugriffe landen in einem echten temporären Ordner, geöffnete Dateien werden nur notiert.
 * Der Server verwendet die strenge Inhaltsrichtlinie einer Artefaktseite (keine fremden Adressen).
 */
const http = require("http"), fs = require("fs"), os = require("os"), path = require("path");
const { chromium } = require("playwright");

const DIST = process.env.LOHN_DIST || path.join(__dirname, "..", "dist");
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".json": "application/json", ".svg": "image/svg+xml" };
const CSP = "default-src 'none'; script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' blob:; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src data:; connect-src 'self' blob: data:; worker-src 'self' blob:";

function serve(dist = DIST) {
  return new Promise((resolve) => {
    const s = http.createServer((q, a) => {
      let p = decodeURIComponent(q.url.split("?")[0]);
      if (p === "/") p = "/index.html";
      const f = path.join(dist, path.normalize(p));
      if (!fs.existsSync(f)) { a.writeHead(404); return a.end(); }
      a.writeHead(200, { "content-type": TYPES[path.extname(p)] || "application/octet-stream", "content-security-policy": CSP });
      a.end(fs.readFileSync(f));
    }).listen(0, () => resolve(s));
  });
}

/** Läuft in der Seite: window.claude wie in der Claude-Desktop-App */
function desktopMock({ home, permission, install, platform }) {
  const b64 = (u8) => { let s = ""; for (let i = 0; i < u8.length; i += 32768) s += String.fromCharCode(...u8.subarray(i, i + 32768)); return btoa(s); };
  const u8 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  const call = async (...a) => { const r = await window.__fs(...a); if (r && r.error) throw new Error(r.error); return r; };
  const fsApi = {
    mkdir: (p) => call("mkdir", p), exists: (p) => call("exists", p), stat: (p) => call("stat", p), readdir: (p) => call("readdir", p),
    rm: (p) => call("rm", p), rename: (a, b) => call("rename", a, b), copyFile: (a, b) => call("copyFile", a, b),
    readFile: async (p, enc) => { const d = u8((await call("readFile", p)).data); return enc === "utf8" ? new TextDecoder().decode(d) : d; },
    writeFile: (p, d) => call("writeFile", p, typeof d === "string" ? b64(new TextEncoder().encode(d)) : b64(d)),
  };
  window.__opened = [];
  let last = 0;
  let perm = permission;
  const desktop = install ? { install: { state: async () => install, request: async () => "installed" } } : {
    fs: fsApi, os: { homedir: async () => home, platform: async () => platform, username: async () => "test" },
    shell: { openPath: async (p) => { if (Date.now() - last < 1000) throw new Error("EBUSY: openPath"); last = Date.now(); window.__opened.push(p); }, showItemInFolder: async (p) => { window.__opened.push(`reveal:${p}`); } },
    permissions: { state: async () => perm, request: async () => { perm = "granted"; }, manage: async () => {} },
    app: { dock: { setIcon: async () => ({}) } }, window: { setOptions: async () => ({}) }, install: { state: async () => "installed" },
  };
  window.claude = { use: async (n) => (n === "desktop" ? desktop : null) };
}
function fsCall(op, ...a) {
  try {
    if (op === "mkdir") return void fs.mkdirSync(a[0], { recursive: true });
    if (op === "exists") return fs.existsSync(a[0]);
    if (op === "stat") { const s = fs.statSync(a[0]); return { size: s.size, mtimeMs: s.mtimeMs, isFile: s.isFile(), isDirectory: s.isDirectory() }; }
    if (op === "readdir") return fs.readdirSync(a[0], { withFileTypes: true }).map((e) => ({ name: e.name, isFile: e.isFile(), isDirectory: e.isDirectory(), isSymbolicLink: false }));
    if (op === "rm") return void fs.rmSync(a[0]);
    if (op === "rename") return void fs.renameSync(a[0], a[1]);
    if (op === "copyFile") return void fs.copyFileSync(a[0], a[1]);
    if (op === "readFile") return { data: fs.readFileSync(a[0]).toString("base64") };
    if (op === "writeFile") return void fs.writeFileSync(a[0], Buffer.from(a[1], "base64"));
  } catch (e) { return { error: e.message }; }
}

/** Windows nachbilden: Pfade mit Rückstrich unter C:\\Users, verbotene Zeichen im Dateinamen ablehnen */
const WIN_HOME = "C:\\Users\\Test Person";
const winCall = (home) => (op, ...a) => {
  const map = (p) => {
    if (!p.startsWith(`${WIN_HOME}\\`) || p.includes("/")) throw new Error(`EINVAL: unerwarteter Pfad ${p}`);
    const rest = p.slice(WIN_HOME.length + 1);
    if (/[<>:"|?*\u0000-\u001f]/.test(rest) || rest.split("\\").some((s) => /[. ]$/.test(s))) throw new Error(`EINVAL: ungültiger Dateiname ${p}`);
    return path.join(home, ...rest.split("\\"));
  };
  try { return fsCall(op, map(a[0]), op === "rename" || op === "copyFile" ? map(a[1]) : a[1]); } catch (e) { return { error: e.message }; }
};

async function launch({ home = fs.mkdtempSync(path.join(os.tmpdir(), "lohn-")), viewport = { width: 1320, height: 900 }, scheme = "light", permission = "granted", install = null, dist = undefined, server = null, browser = null, scale = 1, platform = process.env.LOHN_PLATFORM || "linux" } = {}) {
  server ??= await serve(dist);
  browser ??= await chromium.launch();
  const ctx = await browser.newContext({ viewport, colorScheme: scheme, locale: "de-DE", timezoneId: "Europe/Berlin", deviceScaleFactor: scale });
  const page = await ctx.newPage(), errors = [];
  page.setDefaultTimeout(5000);
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error" && !/Estimating resolution/.test(m.text())) errors.push(`console: ${m.text()}`); });
  const win = platform === "win32";
  await page.exposeFunction("__fs", win ? winCall(home) : fsCall);
  await page.addInitScript(desktopMock, { home: win ? WIN_HOME : home, permission, install, platform });
  const url = `http://localhost:${server.address().port}/`;
  page.on("request", (r) => { if (!/^(http:\/\/localhost|blob:|data:)/.test(r.url())) errors.push(`fremde Adresse: ${r.url()}`); });
  await page.goto(url);
  const base = path.join(home, "Lohnabrechnung-Daten");
  return {
    page, errors, home, base, server, browser, ctx, url,
    data: () => JSON.parse(fs.readFileSync(path.join(base, "daten.json"), "utf8")),
    opened: () => page.evaluate(() => window.__opened),
    close: async () => { await browser.close(); server.close(); },
  };
}
module.exports = { launch, serve };
