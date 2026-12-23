/**
 * Heruntergeladene Datei im echten Browserfenster: Ordnerdialog, Rückfrage „Zulassen“, Speichern, PDF öffnen,
 * Neustart des Browsers mit gemerktem Ordner. Nichts ist nachgebildet; Tastatureingaben kommen von xdotool.
 * Aufruf (Linux): xvfb-run -a -s "-screen 0 1360x900x24" node artifact/test/ordnerdialog.e2e.cjs <Ordner für Bildschirmfotos>
 */
const assert = require("node:assert/strict"), fs = require("fs"), os = require("os"), path = require("path");
const { execFileSync } = require("child_process"), { pathToFileURL } = require("url"), { chromium } = require("playwright");
const SHOTS = process.argv[2];
const root = fs.mkdtempSync(path.join(os.tmpdir(), "lohn-echt-")), folder = path.join(root, "Sectron Lohn"), file = path.join(root, "Sectron Lohn.html");
fs.mkdirSync(folder); fs.copyFileSync(path.join(process.env.LOHN_DIST || path.join(__dirname, "..", "dist"), "download", "programm.txt"), file);
const key = (...a) => execFileSync("xdotool", a), wait = (ms) => new Promise((r) => setTimeout(r, ms));
const screen = (name) => { if (SHOTS) execFileSync("import", ["-window", "root", path.join(SHOTS, `echt-${name}.png`)]); };
const errors = [];
async function start() {
  const ctx = await chromium.launchPersistentContext(path.join(root, "profil"), { headless: false, args: ["--no-sandbox", "--window-size=1340,880"], viewport: null, locale: "de-DE", acceptDownloads: true });
  const p = ctx.pages()[0] ?? (await ctx.newPage());
  p.setDefaultTimeout(8000);
  p.on("pageerror", (e) => errors.push(e.message)); p.on("console", (m) => { if (["error", "warning"].includes(m.type())) errors.push(m.text()); });
  p.on("request", (r) => { if (!/^(file:|blob:|data:)/.test(r.url())) errors.push(`fremde Adresse: ${r.url()}`); });
  await p.goto(pathToFileURL(file).href);
  return { ctx, p };
}
/** Rückfrage des Browsers: Der erste Knopf ist „Nicht zulassen“, der zweite „Zulassen“ */
const allow = async () => { await wait(900); key("key", "Tab"); key("key", "Return"); };

(async () => {
  let { ctx, p } = await start();
  await p.waitForSelector('h2:has-text("Wo sollen die Daten liegen?")'); screen("1-ordner-waehlen");
  await p.click("#pick"); await wait(1200); key("key", "ctrl+l"); await wait(200); key("key", "ctrl+a"); key("type", "--delay", "20", folder); await wait(400); screen("2-dialog"); key("key", "Return");
  await wait(600); screen("3-zulassen"); await allow();
  await p.waitForSelector("form[data-form=firma]"); console.log("ok     Ordner im echten Dialog gewählt und freigegeben");

  // Bestand aus dem Test der Programmabläufe einspielen: Paket über die normale Dateiauswahl
  await p.click("nav [data-v=sich]");
  const [chooser] = await Promise.all([p.waitForEvent("filechooser"), p.click("[data-act=restorePick]")]); await chooser.setFiles(process.env.LOHN_PAKET);
  await p.click("[data-act=restoreRun][data-mode=replace]"); await p.click("dialog button[type=submit]"); await p.waitForSelector("text=entspricht jetzt der Sicherung");
  const data = () => JSON.parse(fs.readFileSync(path.join(folder, "daten.json"), "utf8")), n = data().employees.length;
  assert.ok(n > 0); assert.ok(fs.readdirSync(path.join(folder, "Abrechnungen")).length); console.log(`ok     ${n} Mitarbeiter und Dateien liegen im gewählten Ordner`);

  await p.click("nav [data-v=arch]");
  const [tab] = await Promise.all([ctx.waitForEvent("page"), p.locator("[data-act=slipPdf]").first().click()]);
  await wait(2500); screen("4-pdf"); assert.match(tab.url(), /^blob:/); await tab.close(); console.log("ok     Lohnabrechnung öffnet sich als PDF in einem neuen Tab");

  await p.click("nav [data-v=exp]"); await p.click("[data-act=expSystem]"); await p.waitForSelector("#toast button");
  const [download] = await Promise.all([p.waitForEvent("download"), p.click("#toast button")]);
  assert.match(download.suggestedFilename(), /Systemexport/); assert.ok(fs.readdirSync(path.join(folder, "Austausch")).length); console.log(`ok     Export liegt im Ordner und wird zum Öffnen übergeben (${download.suggestedFilename()})`);

  await ctx.close(); ({ ctx, p } = await start());
  await p.waitForSelector('h2:has-text("Willkommen zurück")'); screen("5-willkommen");
  await p.click("#go"); await wait(500); screen("6-freigabe"); await allow();
  await p.waitForSelector(".kpi"); await p.click("nav [data-v=ma]"); await p.selectOption("#maState", "alle"); assert.equal(await p.locator("main tbody tr").count(), n); screen("7-wieder-da");
  console.log("ok     Nach dem Neustart: Ordner gemerkt, ein Klick, alle Daten da");
  // Ordner verschoben: verständlicher Hinweis statt leerem Bestand
  await ctx.close(); fs.renameSync(folder, `${folder} alt`); ({ ctx, p } = await start());
  await p.click("#go"); await wait(500); await allow(); await p.waitForSelector(".gate .note"); screen("8-verschoben"); console.log(`ok     Verschobener Ordner: „${(await p.innerText(".gate .note")).slice(0, 60)} …“`);
  await ctx.close(); fs.rmSync(root, { recursive: true });
  assert.deepEqual(errors, []); console.log("Alle Prüfungen erfolgreich");
})().catch((e) => { screen("fehler"); console.error(e, errors); process.exit(1); });
