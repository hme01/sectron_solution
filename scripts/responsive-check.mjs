/**
 * Geräteprüfung der Oberfläche: meldet sich auf verschiedenen Geräteprofilen an,
 * öffnet alle Hauptseiten und prüft
 *   1. horizontales Überlaufen der Seite (nichts darf rechts „herausragen“),
 *   2. Elemente außerhalb des Bildschirms (außer in scrollbaren Tabellenbereichen),
 *   3. zu kleine Touch-Ziele auf Touch-Geräten (< 40 px),
 *   4. zu kleine Schrift (< 11 px).
 *
 * Voraussetzung: laufende Anwendung und Playwright (npm i -D playwright && npx playwright install chromium).
 * Aufruf:  BASE_URL=http://localhost:3000 LOGIN_USER=admin LOGIN_PASSWORD=... node scripts/responsive-check.mjs [--screens <ordner>]
 */
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";

// require statt import: findet Playwright auch bei globaler Installation (NODE_PATH)
const { chromium, devices } = createRequire(import.meta.url)("playwright");

const BASE = process.env.BASE_URL ?? "http://localhost:3000";
const USER = process.env.LOGIN_USER ?? "admin";
const PASS = process.env.LOGIN_PASSWORD ?? "";
const screensIdx = process.argv.indexOf("--screens");
const SCREENS = screensIdx > 0 ? process.argv[screensIdx + 1] : null;
if (SCREENS) mkdirSync(SCREENS, { recursive: true });

const ONLY = process.env.DEVICE;
const ALL_DEVICES = [
  ["Galaxy Z Fold (außen) 280", { viewport: { width: 280, height: 653 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true }],
  ["iPhone SE", devices["iPhone SE"]],
  ["iPhone 15", devices["iPhone 15"]],
  ["iPhone 15 Pro Max", devices["iPhone 15 Pro Max"]],
  ["iPhone 15 quer", devices["iPhone 15 landscape"]],
  ["Pixel 7", devices["Pixel 7"]],
  ["Galaxy S9+", devices["Galaxy S9+"]],
  ["iPad Mini", devices["iPad Mini"]],
  ["iPad Pro 11 quer", devices["iPad Pro 11 landscape"]],
  ["Laptop 1280×720", { viewport: { width: 1280, height: 720 } }],
  ["Laptop 1366×768", { viewport: { width: 1366, height: 768 } }],
  ["Desktop 1920×1080", { viewport: { width: 1920, height: 1080 } }],
  ["Monitor 2560×1440", { viewport: { width: 2560, height: 1440 } }],
  ["TV Full HD (1920×1080)", { viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 }],
  ["TV 4K (3840×2160)", { viewport: { width: 3840, height: 2160 } }],
];
const DEVICES = ONLY ? ALL_DEVICES.filter(([n]) => n.includes(ONLY)) : ALL_DEVICES;

const STATIC_ROUTES = [
  "/", "/mitarbeiter", "/mitarbeiter/neu", "/abrechnungen/monat", "/abrechnungen/neu", "/abrechnungen", "/urlaub", "/dokumente",
  "/auswertungen", "/auswertungen/aenderungen", "/datenimport", "/datenexport", "/papierkorb", "/krankenkassen", "/krankenkassen/neu", "/lohnarten", "/firma", "/firma/vorlage", "/admin/benutzer", "/admin/benutzer/neu", "/admin/rollen",
  "/admin/einstellungen", "/admin/backups", "/admin/audit", "/zwei-faktor", "/passwort-aendern",
];

async function login(page) {
  await page.goto(`${BASE}/login`);
  await page.fill("input[name=identifier]", USER);
  await page.fill("input[name=password]", PASS);
  await page.click("button[type=submit]");
  await page.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 30000 });
}

async function discoverDynamic(page) {
  const out = [];
  const first = async (path, selector) => {
    await page.goto(`${BASE}${path}`, { waitUntil: "networkidle" });
    const href = await page.locator(selector).first().getAttribute("href").catch(() => null);
    if (href) out.push(href);
  };
  await first("/mitarbeiter", 'main tbody a[href^="/mitarbeiter/"]');
  await first("/abrechnungen", 'a[href^="/abrechnungen/c"]');
  if (out[0]?.startsWith("/mitarbeiter/")) out.push(`${out[0]}?bearbeiten=fehlt`, `${out[0]}?tab=urlaub`, `${out[0]}?tab=abrechnungen`, `${out[0]}?tab=dokumente`, `${out[0]}?tab=verlauf`);
  await first("/datenimport", 'main a[href^="/datenimport/"]');
  await first("/krankenkassen", 'main tbody a[href^="/krankenkassen/"]');
  await first("/admin/benutzer", 'a[href^="/admin/benutzer/c"]');
  return out;
}

function analyse() {
  const vw = document.documentElement.clientWidth;
  const coarse = matchMedia("(pointer: coarse)").matches;
  const nav = document.getElementById("app-navigation");
  const navHidden = nav && nav.getBoundingClientRect().right <= 0;
  const inScroller = (el) => {
    for (let a = el.parentElement; a && a !== document.body; a = a.parentElement) {
      const ox = getComputedStyle(a).overflowX;
      if ((ox === "auto" || ox === "scroll") && a.scrollWidth > a.clientWidth) return true;
    }
    return false;
  };
  const offenders = [];
  const smallTargets = [];
  const smallText = [];
  for (const el of document.querySelectorAll("body *")) {
    if (navHidden && nav.contains(el)) continue;
    if (el.closest("nextjs-portal")) continue;
    const cs = getComputedStyle(el);
    if (cs.visibility === "hidden" || cs.display === "none") continue;
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) continue;
    if ((r.right > vw + 1 || r.left < -1) && !inScroller(el)) {
      offenders.push(`${el.tagName.toLowerCase()}${el.id ? "#" + el.id : ""}.${String(el.className).slice(0, 40)} (${Math.round(r.left)}–${Math.round(r.right)})`);
    }
    const interactive = el.matches("a[href], button, input:not([type=hidden]), select, textarea, summary");
    // Ausnahmen: Checkboxen mit zugehörigem Label (Label vergrößert die Tippfläche) und Links im Fließtext (WCAG 2.5.8)
    const labelled = el.matches("input[type=checkbox], input[type=radio]") && (el.closest("label") || (el.id && document.querySelector(`label[for="${CSS.escape(el.id)}"]`)) || el.closest(".rounded-xl"));
    const inlineLink = el.matches("a") && getComputedStyle(el).display === "inline";
    if (coarse && interactive && !el.closest("table") && (r.height < 40 || r.width < 40) && !labelled && !inlineLink) {
      smallTargets.push(`${el.tagName.toLowerCase()} "${(el.textContent || el.getAttribute("aria-label") || el.getAttribute("name") || "").trim().slice(0, 25)}" ${Math.round(r.width)}×${Math.round(r.height)}`);
    }
    if (el.childNodes.length && [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) {
      const fs = parseFloat(cs.fontSize);
      if (fs < 11) smallText.push(`${el.tagName.toLowerCase()} ${fs}px "${el.textContent.trim().slice(0, 20)}"`);
    }
  }
  return { pageOverflow: document.documentElement.scrollWidth - vw, offenders: offenders.slice(0, 5), offenderCount: offenders.length, smallTargets: smallTargets.slice(0, 5), smallTargetCount: smallTargets.length, smallText: smallText.slice(0, 3), smallTextCount: smallText.length };
}

const browser = await chromium.launch();
let failures = 0;
const summary = [];
let dynamicRoutes = null;
for (const [name, opts] of DEVICES) {
  const ctx = await browser.newContext(opts);
  const page = await ctx.newPage();
  await login(page);
  dynamicRoutes ??= await discoverDynamic(page);
  let devFail = 0, devWarn = 0;
  for (const route of [...STATIC_ROUTES, ...dynamicRoutes]) {
    await page.goto(`${BASE}${route}`, { waitUntil: "networkidle" });
    const r = await page.evaluate(analyse);
    const fail = r.pageOverflow > 0 || r.offenderCount > 0;
    if (fail) {
      devFail++;
      failures++;
      console.log(`✖ ${name} ${route}: Seitenüberlauf ${r.pageOverflow}px, ${r.offenderCount} Elemente außerhalb: ${r.offenders.join("; ")}`);
    }
    if (r.smallTargetCount || r.smallTextCount) {
      devWarn++;
      if (process.env.VERBOSE) console.log(`⚠ ${name} ${route}: ${r.smallTargetCount} kleine Touch-Ziele (${r.smallTargets.join("; ")}), ${r.smallTextCount} kleine Schrift (${r.smallText.join("; ")})`);
    }
    if (SCREENS && ["/", "/mitarbeiter", "/abrechnungen/monat"].includes(route)) {
      await page.screenshot({ path: `${SCREENS}/${name.replace(/[^\w]+/g, "_")}${route.replace(/\//g, "_") || "_"}.png` });
    }
  }
  summary.push(`${devFail === 0 ? "✔" : "✖"} ${name.padEnd(26)} ${STATIC_ROUTES.length + dynamicRoutes.length} Seiten, ${devFail} mit Überlauf, ${devWarn} mit Hinweisen`);
  await ctx.close();
}
await browser.close();
console.log("\n" + summary.join("\n"));
process.exit(failures ? 1 : 0);
