/**
 * Darstellung: jede Ansicht in mehreren Breiten, hell und dunkel, ohne seitliches Überlaufen und ohne
 * Fehler; dazu Installations- und Freigabebildschirme.
 * Aufruf: LOHN_HOME=<Ordner aus app.e2e.cjs> node artifact/test/ansicht.e2e.cjs [Ordner für Bildschirmfotos]
 */
const fs = require("fs"), os = require("os"), path = require("path");
const { launch, serve } = require("./harness.cjs");
const { chromium } = require("playwright");
const SHOTS = process.argv[2] || null, HOME = process.env.LOHN_HOME;
const VIEWS = ["start", "ma", "abr", "url", "arch", "imp", "exp", "dok", "ausw", "pk", "sich", "firma", "kk", "tpl"];

(async () => {
  const server = await serve(), browser = await chromium.launch(), problems = [];
  const run = async (width, scheme) => {
    // jede Breite arbeitet auf einer eigenen Kopie der Daten
    const home = fs.mkdtempSync(path.join(os.tmpdir(), "lohn-ansicht-"));
    fs.cpSync(HOME, home, { recursive: true });
    const a = await launch({ home, server, browser, scheme, viewport: { width, height: width < 700 ? 844 : 900 } }), p = a.page, tag = `${width}-${scheme}`;
    await p.waitForSelector(".kpi, form[data-form=firma]");
    const check = async (name) => {
      const over = await p.evaluate(() => { const w = document.documentElement.clientWidth; if (document.documentElement.scrollWidth <= w + 1) return null; return [...document.querySelectorAll("main *")].filter((e) => e.getBoundingClientRect().right > w + 1 && !e.closest(".tbl,.prev,.cols")).slice(0, 3).map((e) => `${e.tagName}.${e.className} ${e.textContent.trim().slice(0, 40)}`); });
      if (over) problems.push(`${tag} ${name}: läuft über – ${over.join(" | ")}`);
      if (SHOTS) await p.screenshot({ path: path.join(SHOTS, `${tag}-${name}.png`), fullPage: true });
    };
    const nav = async (v) => { if (width <= 900) { await p.click(".top .menu"); await p.waitForTimeout(220); } await p.click(`nav [data-v=${v}]`); };
    for (const v of VIEWS) { await nav(v); await p.waitForTimeout(v === "tpl" ? 1200 : 60); await check(v); }
    await nav("ma"); await p.selectOption("#maState", "alle"); await p.locator("main tbody input[data-sel]").first().check(); await check("ma-auswahl");
    await p.locator("main tbody tr").first().click({ position: { x: 90, y: 12 } }); await p.waitForSelector(".akte"); await check("akte");
    await p.locator("[data-act=edit][data-key=beschaeftigung]").click(); await check("akte-bearbeiten"); await p.click("[data-act=editEnd]");
    for (const t of ["urlaub", "abr", "dok", "verlauf"]) { await p.click(`main .seg [data-v=${t}]`); await check(`akte-${t}`); }
    await nav("arch"); if (await p.locator("main tbody tr").count()) { await p.locator("main tbody tr").first().click({ position: { x: 60, y: 10 } }); await p.waitForSelector(".sum"); await check("abrechnung"); }
    await nav("imp"); await p.locator("main tbody tr").last().click({ position: { x: 90, y: 10 } }); await p.waitForSelector(".rowcard, .note"); await check("importvorgang");
    await nav("kk"); await p.locator("main tbody tr").first().click({ position: { x: 90, y: 10 } }); await p.click("[data-act=rateAdd]"); await check("krankenkasse");
    problems.push(...a.errors.map((e) => `${tag}: ${e}`));
    await a.ctx.close();
    fs.rmSync(home, { recursive: true });
  };
  await Promise.all([run(390, "light"), run(768, "light"), run(1280, "dark")]);
  await run(1024, "light");
  for (const [name, o, text] of [["installieren", { install: "available" }, "Sectron Lohn herunterladen"], ["installiert", { install: "installed" }, "Sectron Lohn herunterladen"], ["browser", { install: "unavailable" }, "Sectron Lohn herunterladen"], ["handy", { install: "unavailable", viewport: { width: 390, height: 844 } }, "Sectron Lohn herunterladen"], ["freigabe", { permission: "prompt" }, "Zugriff auf den Datenordner"], ["abgelehnt", { permission: "denied" }, "Zugriff abgelehnt"]]) {
    const a = await launch({ ...o, server, browser, datei: false });
    await a.page.waitForSelector(`h2:has-text("${text}")`).catch(() => problems.push(`${name}: Bildschirm fehlt`));
    if (SHOTS) await a.page.screenshot({ path: path.join(SHOTS, `start-${name}.png`) });
    if (name === "installieren") { await a.page.click("#inst"); await a.page.waitForSelector('h2:has-text("Wird installiert")').catch(() => problems.push("installieren: Knopf startet die Installation nicht")); }
    if (name === "installiert" && !(await a.page.locator("#openApp").count())) problems.push("installiert: Knopf „App öffnen“ fehlt");
    if (["browser", "handy"].includes(name) && (await a.page.locator(".gate button").count()) !== 1) problems.push(`${name}: genau ein Knopf erwartet`);
    if (name === "freigabe") { await a.page.click("#allow"); await a.page.waitForSelector("form[data-form=firma]").catch(() => problems.push("freigabe: Start nach Freigabe fehlt")); }
    problems.push(...a.errors.map((e) => `${name}: ${e}`));
    await a.ctx.close();
  }
  console.log(problems.length ? problems.join("\n") : "Alle Ansichten ohne Überlauf und ohne Fehler (390, 768, 1024, 1280 px; hell und dunkel)");
  await browser.close(); server.close();
  process.exit(problems.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
