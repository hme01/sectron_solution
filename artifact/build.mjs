// Baut artifact/dist/core.js (Engine, PAP, Jahresparameter, PDF) für die Artefakt-Version.
import { build } from "esbuild";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { readFile } from "node:fs/promises";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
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
