// Baut die Artefakt-App nach artifact/dist: core.js (Engine, PAP, Jahresparameter, PDF, Datenverwaltung),
// die Seite mit ihren unveränderten Skripten und die Bausteine für PDF-Anzeige und Texterkennung.
import { build } from "esbuild";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { copyFile, cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";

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
