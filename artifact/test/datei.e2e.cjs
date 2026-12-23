/**
 * Herunterladen: Knopf auf der Artefaktseite, Startbildschirme der heruntergeladenen Datei,
 * Wahl des Datenordners, zweites Fenster, Schutz vor Überschreiben, Browser ohne Ordnerzugriff.
 * Die Abläufe des Programms selbst prüft app.e2e.cjs mit LOHN_DATEI=1.
 * Aufruf: node artifact/test/datei.e2e.cjs [Ordner für Bildschirmfotos]
 */
const assert = require("node:assert/strict"), fs = require("fs"), os = require("os"), path = require("path");
const { launch, serve } = require("./harness.cjs");
const { chromium } = require("playwright");
const SHOTS = process.argv[2] || null, PROGRAM = path.join(process.env.LOHN_DIST || path.join(__dirname, "..", "dist"), "download", "programm.txt");
const temp = () => fs.mkdtempSync(path.join(os.tmpdir(), "lohn-"));

(async () => {
  const server = await serve(), browser = await chromium.launch(); let failed = 0;
  const step = async (name, o, fn) => {
    const a = await launch({ server, browser, ...o }), shot = (n) => (SHOTS ? a.page.screenshot({ path: path.join(SHOTS, `datei-${n}.png`) }) : null);
    try { await fn(a, a.page, shot); assert.deepEqual(a.errors, []); console.log(`ok     ${name}`); } catch (e) { failed++; console.log(`FEHLER ${name}\n       ${e.message.split("\n").slice(0, 6).join("\n       ")}`); }
    await a.ctx.close();
  };
  const title = (p, text) => p.waitForSelector(`h2:has-text("${text}")`);

  await step("Artefaktseite: Herunterladen liefert das vollständige Programm", { datei: false, install: "unavailable", downloads: "ok" }, async (a, p, shot) => {
    await title(p, "Sectron Lohn herunterladen"); await shot("knopf");
    assert.ok(!/desktop-app|claude\.ai\/download/i.test(await p.innerHTML(".gate")));
    await p.click("#load"); await title(p, "ist heruntergeladen"); await shot("fertig");
    const [saved] = await p.evaluate(() => window.__saved);
    assert.equal(saved.filename, "Sectron Lohn.html"); assert.equal(saved.text, fs.readFileSync(PROGRAM, "utf8"));
  });
  await step("Artefaktseite: Speichern abgelehnt, danach erneut möglich", { datei: false, install: "unavailable", downloads: "declined" }, async (a, p) => {
    await p.click("#load"); await p.waitForFunction(() => { const b = document.getElementById("load"); return b && !b.disabled; }); assert.equal(await p.locator(".gate .note").count(), 0);
  });
  await step("Artefaktseite: ohne Speicherfunktion verständlicher Hinweis", { datei: false, install: "unavailable" }, async (a, p) => {
    await p.click("#load"); await p.waitForSelector(".gate .note:has-text('auf dem Laptop im Browser')");
  });
  await step("Datei: leerer Ordner wird direkt verwendet, Seitenleiste nennt ihn", { datei: true }, async (a, p, shot) => {
    await p.waitForSelector("form[data-form=firma]"); await shot("erster-start");
    assert.deepEqual(fs.readdirSync(a.base).sort(), ["Abrechnungen", "Austausch", "Dokumente", "Importe", "Sicherungen", "Vorschau"]);
    assert.match(await p.innerText("#side"), /Lohnabrechnung-Daten/);
    assert.equal(await p.locator("script[src], link[rel=stylesheet]").count(), 0);
  });
  const full = temp(); fs.mkdirSync(path.join(full, "Lohnabrechnung-Daten")); fs.writeFileSync(path.join(full, "Lohnabrechnung-Daten", "Urlaubsfoto.txt"), "x");
  await step("Datei: Ordner mit fremden Dateien bekommt einen eigenen Unterordner", { datei: true, home: full }, async (a, p) => {
    await p.waitForSelector("form[data-form=firma]");
    assert.deepEqual(fs.readdirSync(a.base).sort(), ["Lohnabrechnung-Daten", "Urlaubsfoto.txt"]); assert.ok(fs.existsSync(path.join(a.base, "Lohnabrechnung-Daten", "Dokumente")));
  });
  await step("Datei: zweiter Tab wird erkannt", { datei: true }, async (a, p) => {
    await p.waitForSelector("form[data-form=firma]");
    const q = await a.ctx.newPage(); await q.goto(a.url); await title(q, "schon geöffnet"); if (SHOTS) await q.screenshot({ path: path.join(SHOTS, "datei-zweiter-tab.png") });
    await p.close(); await q.click("#again"); await title(q, "Wo sollen die Daten liegen?");
  });
  await step("Datei: von anderer Stelle geänderte Daten werden nicht überschrieben", { datei: true }, async (a, p) => {
    await p.waitForSelector("form[data-form=firma]");
    fs.writeFileSync(path.join(a.base, "daten.json"), '{"fremd":true}');
    const message = await p.evaluate(() => st.files.save(structuredClone(st.store)).then(() => "gespeichert", (e) => e.message));
    assert.match(message, /in einem anderen Fenster geändert/); assert.equal(fs.readFileSync(path.join(a.base, "daten.json"), "utf8"), '{"fremd":true}');
  });
  await step("Datei: Browser ohne Ordnerzugriff (z. B. Firefox) nennt den Weg über Edge", { datei: true, picker: false }, async (a, p, shot) => {
    await title(p, "Bitte mit Microsoft Edge öffnen"); await shot("firefox");
  });

  await browser.close(); server.close();
  console.log(failed ? `${failed} Prüfungen fehlgeschlagen` : "Alle Prüfungen erfolgreich");
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
