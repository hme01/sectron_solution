// Baut die Artefakt-App nach artifact/dist: core.js (Engine, PAP, Jahresparameter, PDF, Datenverwaltung),
// die Seite mit ihren unveränderten Skripten und die Bausteine für PDF-Anzeige und Texterkennung.
import { build } from "esbuild";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { copyFile, cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { gzipSync } from "node:zlib";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dist = path.join(root, "artifact/dist");
await rm(dist, { recursive: true, force: true });
await mkdir(path.join(dist, "vendor"), { recursive: true });
const shim = (f) => path.join(root, "artifact/shims", f);

const aliases = {
  name: "artefakt-shims",
  setup(b) {
    b.onResolve({ filter: /^@\/lib\/crypto$/ }, () => ({ path: shim("crypto.ts") }));
    b.onResolve({ filter: /^\.\/logo$/ }, (a) => (a.importer.endsWith(path.join("src/lib/pdf/payslip.ts")) ? { path: shim("logo.ts") } : undefined));
    // pdfkit-Standalone verweist in einem reinen Node-Zweig auf "url" – im Browser nie erreicht
    b.onResolve({ filter: /^url$/ }, () => ({ path: "url", namespace: "leer" }));
    b.onLoad({ filter: /.*/, namespace: "leer" }, () => ({ contents: "module.exports = {};", loader: "js" }));
    b.onResolve({ filter: /^pdfkit$/ }, () => ({ path: path.join(root, "node_modules/pdfkit/js/pdfkit.standalone.js") }));
    // pdfkit leitet aus der Seiten-URL nur einen virtuellen Dateinamen (ICC-Profil) ab – in Sandbox-Seiten
    // (about:srcdoc/about:blank) wäre das eine ungültige URL. Fester Platzhalter statt document.baseURI.
    b.onLoad({ filter: /pdfkit\.standalone\.js$/ }, async (a) => ({
      contents: (await readFile(a.path, "utf8")).replaceAll("document.baseURI", '"https://pdfkit.invalid/"'),
      loader: "js",
    }));
    b.onResolve({ filter: /^@\/(.*)$/ }, async (a) => {
      const r = await b.resolve("./" + a.path.slice(2), { resolveDir: path.join(root, "src"), kind: a.kind });
      return r.errors.length ? undefined : { path: r.path };
    });
    // Sicherheitsnetz: nichts Serverseitiges darf in das Paket gelangen
    b.onResolve({ filter: /server-only|@\/server\/|@\/lib\/db|@prisma|node:/ }, (a) => ({ errors: [{ text: `Serverseitiger Import im Artefakt-Kern: ${a.path} (aus ${a.importer})` }] }));
  },
};

await build({
  entryPoints: [path.join(root, "artifact/core.ts")],
  bundle: true,
  format: "iife",
  globalName: "LohnCore",
  platform: "browser",
  target: ["chrome110", "safari16", "firefox115"],
  outfile: path.join(root, "artifact/dist/core.js"),
  plugins: [aliases],
  minify: true,
  legalComments: "none",
  logLevel: "info",
  banner: { js: "/* Lohnabrechnung – Artefakt-Kern (Engine, amtlicher Lohnsteuer-PAP, PDF). Erzeugt mit npm run artifact:build. */" },
});

// ---------------------------------------------------------------- Seite
await copyFile(path.join(root, "artifact/app.html"), path.join(dist, "index.html"));
await cp(path.join(root, "artifact/js"), path.join(dist, "js"), { recursive: true });
await copyFile(path.join(root, "public/brand/sectron-logo-white.svg"), path.join(dist, "logo-white.svg"));

// ---------------------------------------------------------------- pdf.js (Anzeige und Auslesen)
const pdfjs = path.join(root, "node_modules/pdfjs-dist");
await copyFile(path.join(pdfjs, "legacy/build/pdf.min.mjs"), path.join(dist, "vendor/pdf.js"));
await copyFile(path.join(pdfjs, "legacy/build/pdf.worker.min.mjs"), path.join(dist, "vendor/pdf.worker.js"));
// Bilddekoder für Scans (JBIG2, JPEG 2000) als JavaScript
for (const f of ["jbig2_nowasm_fallback.js", "openjpeg_nowasm_fallback.js"]) await copyFile(path.join(pdfjs, "wasm", f), path.join(dist, "vendor", f));

// ---------------------------------------------------------------- Texterkennung (Tesseract, deutsch)
const ocr = path.join(root, "artifact/node_modules");
try {
  await copyFile(path.join(ocr, "tesseract.js/dist/tesseract.min.js"), path.join(dist, "vendor/tesseract.js"));
  // Rechenkern (WebAssembly eingebettet) und Worker in einer Datei – nichts wird aus dem Netz nachgeladen
  const core = await readFile(path.join(ocr, "tesseract.js-core/tesseract-core-simd-lstm.wasm.js"), "utf8");
  const source = (await readFile(path.join(ocr, "tesseract.js/dist/worker.min.js"), "utf8")).replace(/\n\/\/# sourceMappingURL=.*$/, "");
  // Fehler in tesseract.js 7.0.0: ein mitgegebenes Sprachmodell wird mit seinem Inhalt statt mit seinem Kürzel angesprochen
  const bug = '"string"==typeof t?t:t.data})).join("+")';
  if (source.split(bug).length !== 2) throw new Error("tesseract.js hat sich geändert – Anpassung in artifact/build.mjs prüfen.");
  const worker = source.replace(bug, bug.replace("t.data", "t.code"));
  await writeFile(path.join(dist, "vendor/ocr-worker.js"), `${core}\n;${worker}`);
  const model = await readFile(path.join(ocr, "@tesseract.js-data/deu/4.0.0_best_int/deu.traineddata.gz"));
  await writeFile(path.join(dist, "vendor/ocr-deu.json"), JSON.stringify({ sprache: "deu", gzip: true, daten: model.toString("base64") }));
} catch (e) {
  if (e.code !== "ENOENT") throw e;
  console.error("Texterkennung fehlt: bitte einmalig »npm --prefix artifact ci --ignore-scripts« ausführen.");
  process.exit(1);
}
await writeFile(path.join(dist, "vendor/LIZENZEN.txt"), [
  "pdf.js – Copyright Mozilla Foundation, Apache License 2.0",
  "JBIG2-Dekoder (PDFium), OpenJPEG – BSD-Lizenzen, siehe pdfjs-dist/wasm",
  "Tesseract.js, Tesseract.js-core, Tesseract OCR und deutsches Sprachmodell – Apache License 2.0",
  "pdfkit, fflate, fast-xml-parser, decimal.js, zod – MIT-Lizenz",
].join("\n") + "\n");

// ---------------------------------------------------------------- das ganze Programm als eine Datei (Knopf „Herunterladen“)
const text = (f) => readFile(path.join(dist, f), "utf8");
const logo = `data:image/svg+xml;base64,${Buffer.from(await text("logo-white.svg")).toString("base64")}`;
// Zeichenfolgen, die ein eingebettetes Skript vorzeitig beenden würden; in Zeichenketten gleichbedeutend
const inline = (code) => `<script>\n${code.replaceAll("logo-white.svg", logo).replace(/<\/(script)/gi, "<\\/$1").replaceAll("<!--", "<\\!--")}\n</script>`;
// pdf.js: Aus einer lokalen Datei startet kein Modul-Worker, und er darf keine Module der Seite laden. Deshalb ein
// einfacher Worker, der Modul und Bilddekoder mitbringt; Nachrichten vor dem Laden werden danach zugestellt.
const lookup = "`${WasmImage.#_}${this._noWasmFilename}`", worker = await text("vendor/pdf.worker.js");
if (worker.split(lookup).length !== 2) throw new Error("pdf.js hat sich geändert – Laden der Bilddekoder in artifact/build.mjs prüfen.");
const pdfWorker = `const modul = (t) => URL.createObjectURL(new Blob([t], { type: "text/javascript" }));
self.dekoder = { ${(await Promise.all(["jbig2_nowasm_fallback.js", "openjpeg_nowasm_fallback.js"].map(async (f) => `"${f}": modul(${JSON.stringify(await text(`vendor/${f}`))})`))).join(", ")} };
const frueh = [], merken = (e) => { e.stopImmediatePropagation(); frueh.push(e); };
self.addEventListener("message", merken);
import(modul(${JSON.stringify(worker.replace(lookup, () => "self.dekoder[this._noWasmFilename]"))})).then(() => {
  self.removeEventListener("message", merken);
  for (const e of frueh) self.dispatchEvent(new MessageEvent("message", { data: e.data, ports: [...e.ports] }));
});`;
const packed = [];
for (const f of ["pdf.js", "pdf.worker.js", "tesseract.js", "ocr-worker.js", "ocr-deu.json"]) {
  packed.push(`<script type="text/plain" id="baustein:${f}">${gzipSync(f === "pdf.worker.js" ? pdfWorker : await text(`vendor/${f}`), { level: 9 }).toString("base64")}</script>`);
}
let page = await text("index.html");
const swap = (from, to) => { if (page.split(from).length !== 2) throw new Error(`Einzeldatei: Stelle nicht eindeutig: ${from}`); page = page.replace(from, () => to); };
// Die Datei darf nichts aus dem Netz laden und nichts dorthin senden
swap('<meta charset="utf-8">', `<meta charset="utf-8">\n<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' 'wasm-unsafe-eval' blob:; style-src 'unsafe-inline'; img-src data: blob:; connect-src blob: data:; worker-src blob:; base-uri 'none'; form-action 'none'">`);
// Übersetzungsdienste des Browsers sollen keine Lohndaten erhalten
swap('<html lang="de">', '<html lang="de" translate="no" class="notranslate">');
page = page.replace(/<meta name="claude:search"[^>]*>\n/, "").replace(/<script type="application\/json" id="claude-artifacts-manifest">.*?<\/script>\n/, "");
swap("</head>", `<!--\n${(await text("vendor/LIZENZEN.txt")).replaceAll("--", "–")}\n-->\n</head>`);
const own = inline(await readFile(path.join(root, "artifact/datei/datei.js"), "utf8"));
for (const [tag, src] of [...page.matchAll(/<script src="([^"]+)"><\/script>/g)]) swap(tag, (src === "js/start.js" ? `${own}\n` : src === "core.js" ? `${packed.join("\n")}\n` : "") + inline(await text(src)));
if (/<script[^>]+src=|claude-artifacts-manifest/.test(page.replace(/<script>[\s\S]*?<\/script>/g, ""))) throw new Error("Einzeldatei: nicht alle Bausteine eingebettet.");
await mkdir(path.join(dist, "download"), { recursive: true });
await writeFile(path.join(dist, "download/programm.txt"), page);
