/**
 * Ende-zu-Ende-Prüfung der Server-Version im Browser: Importieren, Personalakte, Abrechnen, Exportieren,
 * Löschen, Papierkorb, Suche und Sicherungspaket. Alle Personen sind erfunden.
 *
 * Voraussetzung: laufende Anwendung mit LEERER Datenbank (nie gegen den echten Bestand starten!) und Playwright.
 * Aufruf: BASE_URL=http://localhost:3100 LOGIN_PASSWORD=… node tests/e2e/ablaeufe.e2e.mjs [Ordner für Bildschirmfotos]
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

// Playwright darf auch global installiert sein (gehört nicht zu den Projektabhängigkeiten)
const require = createRequire(import.meta.url), { chromium } = require("playwright"), PDF = require("pdfkit");

const BASE = process.env.BASE_URL ?? "http://localhost:3000", USER = process.env.LOGIN_USER ?? "admin", PASS = process.env.LOGIN_PASSWORD ?? "", NEXT_PASS = process.env.LOGIN_NEW_PASSWORD ?? "Pruefung-2026-Neu!";
const SHOTS = process.argv[2] ?? null, FILES = path.join(import.meta.dirname, "../../artifact/test/dateien");
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const results = [], errors = [];
let ctx, p;

async function step(name, fn) {
  const t = Date.now();
  try {
    await fn();
    assert.deepEqual(errors.splice(0), [], "Fehler in der Konsole");
    results.push(true);
    console.log(`ok     ${name} (${((Date.now() - t) / 1000).toFixed(1)} s)`);
  } catch (e) {
    results.push(false);
    console.log(`FEHLER ${name}\n       ${String(e.stack).split("\n").slice(0, 16).join("\n       ")}`);
    if (SHOTS) await p.screenshot({ path: path.join(SHOTS, `fehler-${results.length}.png`), fullPage: true }).catch(() => {});
    errors.splice(0);
  }
}
const open = async (url) => { await p.goto(BASE + url); await p.waitForLoadState("networkidle"); };
const shot = async (name) => { if (SHOTS) await p.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage: true }); };
/** Wartet auf eine Meldung und räumt sie weg, damit der nächste Schritt nur neue sieht */
async function toast(re) {
  await p.waitForFunction((s) => [...document.querySelectorAll("[data-sonner-toast]")].some((t) => new RegExp(s).test(t.textContent)), re.source, { timeout: 45000 })
    .catch(async () => { throw new Error(`Meldung ${re} erwartet, war: ${(await p.locator("[data-sonner-toast]").allTextContents()).join(" | ") || "keine"}`); });
  await p.evaluate(() => document.querySelectorAll("[data-sonner-toast]").forEach((t) => { t.style.display = "none"; t.textContent = ""; }));
}
const dialog = () => p.locator("[role=dialog]"), confirm = (name = "Löschen") => dialog().getByRole("button", { name, exact: true }).click();
const row = (text) => p.locator("main tbody tr:visible", { hasText: text });
async function upload(files) {
  const [chooser] = await Promise.all([p.waitForEvent("filechooser"), p.getByRole("button", { name: "Dateien auswählen" }).click()]);
  await chooser.setFiles(files);
}
const text = (name, content) => ({ name, mimeType: "text/csv", buffer: Buffer.from(content, "utf8") });
const letter = (lines) => new Promise((resolve) => { const d = new PDF(), out = []; d.on("data", (c) => out.push(c)); d.on("end", () => resolve(Buffer.concat(out))); for (const l of lines) d.fontSize(11).text(l || " "); d.end(); });
const runPage = () => p.waitForURL(/\/datenimport\/[^/]+$/, { timeout: 60000 });
const apply = () => p.locator("main").getByRole("button", { name: /^\d+ übernehmen$/ }).first().click();
const personPage = async (name) => { await open("/mitarbeiter?status=alle"); await p.getByRole("link", { name, exact: true }).first().click(); await p.waitForURL(/\/mitarbeiter\/[^/?]+$/); return new URL(p.url()).pathname.split("/").pop(); };

/** Datenbestand über den Export lesen (so, wie ihn auch der Anwender erhält) */
async function exported(set, scope = "alle") {
  const res = await ctx.request.post(`${BASE}/api/export`, { headers: { Origin: BASE }, data: { sets: [set], scope, employeeIds: [], from: "2020-01", to: "2030-12", drafts: true, columns: {}, format: "CSV" } });
  assert.equal(res.status(), 200, await res.text());
  const lines = (await res.text()).replace(/^\uFEFF/, "").trim().split(/\r?\n/).map((l) => (l.match(/("([^"]|"")*"|[^;]*)(;|$)/g) ?? []).map((c) => c.replace(/;$/, "").replace(/^"|"$/g, "").replace(/""/g, '"')));
  return lines.slice(1).map((l) => Object.fromEntries(lines[0].map((h, i) => [h, l[i] ?? ""])));
}
const people = () => exported("employees"), person = async (last) => (await people()).find((e) => e.Nachname === last);

const HEADER = "Personalnummer;Vorname;Nachname;Geburtsdatum;Straße;PLZ;Ort;Eintritt;Beschäftigungsart;Vergütungsart;Monatsgehalt;Stundenlohn;Wochenstunden;Steuerklasse;Konfession;Krankenkasse;IBAN;E-Mail";
const LIST = [HEADER,
  "2001;Jonas;Probemann;12.03.1988;Testweg 1;60311;Frankfurt;01.02.2024;Vollzeit;Monatsgehalt;3.800,00;;40;1;keine;Muster-BKK;DE89370400440532013000;jonas@example.com",
  "2002;Mia;Testerin;30.11.1992;Beispielallee 5;65929;Frankfurt;15.05.2025;Teilzeit;Stundenlohn;;18,50;20;1;evangelisch;Techniker Krankenkasse;;mia@example.com",
  "2003;Ohne;;01.01.1990;;;;;;;;;;;;;;"].join("\r\n");

(async () => {
  const browser = await chromium.launch();
  ctx = await browser.newContext({ viewport: { width: 1366, height: 860 }, locale: "de-DE", timezoneId: "Europe/Berlin", acceptDownloads: true });
  ctx.setDefaultTimeout(12000);
  p = await ctx.newPage();
  p.on("pageerror", (e) => errors.push(`${p.url()}: ${e.message}`));
  p.on("console", (m) => { if (m.type() === "error" && !/status of 4\d\d/.test(m.text())) errors.push(`${p.url()}: ${m.text().slice(0, 300)}`); });
  p.on("dialog", (d) => d.accept());

  await step("Anmelden und Startpasswort ändern", async () => {
    await open("/login"); await p.fill("[name=identifier]", USER); await p.fill("[name=password]", PASS); await p.click("button[type=submit]");
    await p.waitForURL((u) => u.pathname !== "/login");
    if (p.url().includes("passwort-aendern")) {
      await p.fill("[name=currentPassword]", PASS); await p.fill("[name=newPassword]", NEXT_PASS); await p.fill("[name=confirmPassword]", NEXT_PASS); await p.click("button[type=submit]");
      await p.waitForURL((u) => u.pathname === "/");
    }
    assert.equal((await people()).length, 0, "Diese Prüfung braucht eine leere Datenbank");
  });

  await step("Firmendaten erfassen", async () => {
    await open("/firma"); await p.fill("[name=name]", "Muster GmbH"); await p.fill("[name=street]", "Musterstraße 1"); await p.fill("[name=zip]", "60311"); await p.fill("[name=city]", "Frankfurt am Main"); await p.selectOption("[name=federalState]", "HE"); await p.fill("[name=betriebsnummer]", "12345678");
    await p.getByRole("button", { name: /speichern/i }).first().click(); await toast(/espeichert/); await open("/"); await shot("uebersicht-start");
  });

  await step("Krankenkasse anlegen", async () => {
    await open("/krankenkassen/neu");
    await p.fill("[name=name]", "Muster-BKK"); await p.fill("[name=additionalRate]", "2,9"); await p.fill("[name=u1Rate]", "1,6"); await p.fill("[name=u2Rate]", "0,22");
    await p.getByRole("button", { name: "Speichern" }).click(); await toast(/Krankenkasse gespeichert/); await p.waitForURL(/krankenkassen\/(?!neu)/);
    await open("/krankenkassen"); assert.match(await row("Muster-BKK").textContent(), /2,9/);
  });

  await step("1 Mitarbeiter von Hand anlegen, überall auffindbar", async () => {
    await open("/mitarbeiter/neu"); await shot("mitarbeiter-neu");
    await p.fill('[name="firstName"]', "Erika"); await p.fill('[name="lastName"]', "Beispiel"); await p.fill('[name="birthDate"]', "1985-05-10"); await p.fill('[name="entryDate"]', "2020-01-01");
    await p.selectOption('[name="employment.employmentType"]', { label: "Vollzeit" }); await p.fill('[name="employment.monthlySalary"]', "4.200,00");
    await p.getByRole("button", { name: "Anlegen", exact: true }).click(); await p.waitForURL(/\/mitarbeiter\/(?!neu)[^/]+$/);
    await p.getByRole("button", { name: "Mitarbeiterdaten vervollständigen" }).click();
    await p.selectOption('[name="tax.taxClass"]', "1"); await p.selectOption('[name="tax.denomination"]', "--"); await p.selectOption('[name="sv.insurerId"]', { label: "Muster-BKK" });
    await p.getByRole("button", { name: "Speichern", exact: true }).click(); await toast(/espeichert/); await shot("personalakte-neu");
    const e = await person("Beispiel"); assert.equal(e.Monatsgehalt, "4200,00"); assert.equal(e.Krankenkasse, "Muster-BKK");
    for (const url of ["/mitarbeiter", "/urlaub", "/abrechnungen/neu?jahr=2026&monat=11", "/abrechnungen/monat?jahr=2026&monat=11"]) { await open(url); assert.ok(await p.locator("main:has-text('Beispiel, Erika')").count(), url); }
    await open("/datenexport"); await p.waitForSelector("main tbody tr:has-text('Beispiel')");
    await open("/krankenkassen"); await p.getByRole("link", { name: "Muster-BKK" }).click(); await p.waitForSelector("aside a:has-text('Beispiel, Erika')");
    await p.locator("input[type=search]:visible").first().fill("beisp"); await p.waitForSelector("[role=option]"); await p.keyboard.press("Enter"); await p.waitForURL(/\/mitarbeiter\/[^/]+$/);
  });

  await step("2 Stammdatenfragebogen (PDF) → vollständiges Profil mit Original", async () => {
    await open("/datenimport"); await upload(path.join(FILES, "fragebogen.pdf")); await runPage(); await p.waitForSelector("main table"); await shot("import-fragebogen");
    assert.equal(await person("Musterfrau"), undefined, "vor der Bestätigung darf nichts gespeichert sein");
    await apply(); await p.waitForURL(/\/mitarbeiter\//); await toast(/1 Mitarbeiter angelegt/); await p.waitForLoadState("networkidle"); await shot("personalakte");
    const e = await person("Musterfrau");
    assert.deepEqual([e.Vorname, e.Geburtsdatum, e["Steuer-ID"], e.Monatsgehalt, e.IBAN, e.Krankenkasse], ["Erika", "15.04.1990", "86095742719", "3500,00", "DE89370400440532013000", "Techniker Krankenkasse"]);
    await p.locator("main").getByRole("link", { name: /^Dokumente/ }).first().click(); await p.waitForURL(/tab=dokumente/);
    const href = await row("fragebogen.pdf").getByRole("link", { name: "fragebogen.pdf" }).getAttribute("href"), file = await ctx.request.get(BASE + href);
    assert.deepEqual(await file.body(), fs.readFileSync(path.join(FILES, "fragebogen.pdf")), "Original unverändert abgelegt");
  });

  await step("2b Gescannter Fragebogen (Texterkennung) wird derselben Person zugeordnet", async () => {
    await personPage("Musterfrau, Erika"); await p.getByRole("button", { name: "Persönliche Stammdaten bearbeiten" }).click(); await p.fill('[name="city"]', "Kassel"); await p.getByRole("button", { name: "Speichern", exact: true }).click(); await toast(/espeichert/);
    await open("/datenimport"); await upload(path.join(FILES, "scan.pdf")); await runPage(); await p.waitForSelector("main table");
    assert.match(await row("Ort").first().textContent(), /Kassel/); assert.match(await p.locator("main").textContent(), /eingescannt/); await shot("import-scan");
    await p.getByRole("button", { name: "Import abbrechen", exact: true }).click(); await confirm("Import abbrechen"); await toast(/verworfen/); await p.waitForSelector("main:has-text('Verworfen')");
    assert.equal((await people()).length, 2);
  });

  await step("4 CSV mit mehreren Mitarbeitern, fehlerhafte Zeile bleibt offen und lässt sich ergänzen", async () => {
    await open("/datenimport"); await upload(text("mitarbeiter.csv", LIST)); await runPage(); await p.waitForSelector("main:has-text('Probemann')"); await shot("import-csv");
    await apply(); await toast(/2 Mitarbeiter angelegt.*1 noch offen/);
    assert.equal((await people()).length, 4); assert.equal((await exported("insurers")).length, 2, "vorhandene Krankenkasse nicht doppelt");
    await p.waitForSelector("main:has-text('Teilweise übernommen')");
    await p.getByRole("button", { name: "Prüfen", exact: true }).click(); await p.getByLabel("Nachname", { exact: true }).fill("Nachname"); await p.keyboard.press("Enter");
    await p.waitForSelector("main p:has-text('Nachname, Ohne')"); await apply(); await toast(/1 Mitarbeiter angelegt/);
    await open("/datenimport"); assert.match(await row("mitarbeiter.csv").textContent(), /Übernommen/);
  });

  await step("3 Vorhandener Mitarbeiter wird ergänzt, nicht doppelt angelegt; leere Felder löschen nichts", async () => {
    const before = await person("Probemann");
    await open("/datenimport"); await upload(text("aenderung.csv", "Vorname;Nachname;Geburtsdatum;Ort;Telefon;Monatsgehalt;IBAN\r\nJonas;Probemann;12.03.1988;;069 4711;4.000,00;")); await runPage();
    await p.waitForSelector("main table"); await shot("import-abgleich"); assert.match(await row("Monatsgehalt").textContent(), /3\.?800/);
    const take = row("Monatsgehalt").locator("input[type=checkbox]"); if (!(await take.isChecked())) { await take.click(); await p.waitForFunction(() => document.querySelector("tr:has(input[aria-label='Monatsgehalt übernehmen']) input[type=checkbox]")?.checked); }
    await p.fill("#run-from", "2027-01-01"); await p.press("#run-from", "Tab"); await p.waitForLoadState("networkidle"); await p.waitForTimeout(400);
    await apply(); await p.waitForURL(/\/mitarbeiter\//); await toast(/1 aktualisiert/);
    const e = await person("Probemann");
    assert.equal((await people()).length, 5);
    assert.deepEqual([e["Mitarbeiter-ID"], e.Telefon, e.Ort, e.IBAN, e.Monatsgehalt], [before["Mitarbeiter-ID"], "069 4711", "Frankfurt", before.IBAN, "3800,00"], "heute gilt noch das alte Gehalt");
    await p.waitForSelector("main:has-text('ab 01.01.2027')"); assert.match(await p.locator("main").textContent(), /Vergütungshistorie/);
  });

  await step("5 Export als Excel und erneuter Import ohne Dubletten; CSV, PDF und Spaltenwahl", async () => {
    await open("/datenexport"); await p.waitForSelector("main tbody tr"); await shot("export");
    const save = async () => { const [d] = await Promise.all([p.waitForEvent("download"), p.getByRole("button", { name: /^(Exportieren|\d Tabellen exportieren)$/ }).click()]); return { name: d.suggestedFilename(), data: fs.readFileSync(await d.path()) }; };
    const xlsx = await save(); assert.match(xlsx.name, /^Mitarbeiter .*\.xlsx$/);
    await p.selectOption("#exp-format", "PDF"); assert.equal((await save()).data.subarray(0, 5).toString(), "%PDF-");
    await p.selectOption("#exp-format", "CSV"); await p.locator("summary:has-text('Spalten auswählen')").click(); await p.getByRole("button", { name: "Alle abwählen" }).click(); await p.waitForSelector("text=mindestens eine Spalte");
    await p.locator("label:has-text('Nachname') input").check(); await p.waitForSelector("summary:has-text('(1 von')"); assert.equal((await save()).data.toString("utf8").trim().split(/\r?\n/)[1].replace(/"/g, ""), "Beispiel");
    await open("/datenimport"); await upload({ name: xlsx.name, mimeType: "application/octet-stream", buffer: xlsx.data }); await runPage(); await p.waitForSelector("main:has-text('unverändert')");
    assert.match(await p.locator("nav[aria-label='Datensätze filtern']").textContent(), /unverändert \(5\)/);
    await p.getByRole("button", { name: "Als erledigt abschließen" }).first().click(); await toast(/5 unverändert/); assert.equal((await people()).length, 5);
    await open("/datenimport"); await upload({ name: xlsx.name, mimeType: "application/octet-stream", buffer: xlsx.data }); await dialog().filter({ hasText: "bereits vorhanden" }).waitFor(); await confirm("Überspringen");
  });

  await step("6 Fehlerhafter Import: verständliche Meldung, in der Historie, restlos löschbar", async () => {
    await open("/datenimport"); await upload({ name: "kaputt.xlsx", mimeType: "application/octet-stream", buffer: Buffer.from("PK\u0003\u0004kaputt") }); await toast(/kaputt\.xlsx: /);
    await row("kaputt.xlsx").filter({ hasText: "Fehlerhaft" }).waitFor(); await shot("importhistorie");
    await row("kaputt.xlsx").getByRole("button", { name: /löschen/ }).click(); assert.match(await dialog().textContent(), /Abbrechen[\s\S]*Löschen/); await confirm(); await toast(/Importvorgang gelöscht/);
    await row("kaputt.xlsx").waitFor({ state: "detached" });
    await open("/papierkorb"); await row("kaputt.xlsx").getByRole("button", { name: /endgültig löschen/ }).click(); await confirm("Endgültig löschen"); await toast(/endgültig gelöscht/);
    assert.equal((await exported("imports")).some((r) => JSON.stringify(r).includes("kaputt")), false); assert.equal((await people()).length, 5);
  });

  let slip;
  await step("Abrechnung: Entwurf, Berechnung, Prüfung, Abschluss mit PDF", async () => {
    await open("/abrechnungen/neu?jahr=2026&monat=11"); await row("Beispiel, Erika").getByRole("button", { name: /Starten|starten/ }).click(); await p.waitForURL(/\/abrechnungen\/c/); slip = new URL(p.url()).pathname;
    await p.getByRole("button", { name: /berechnen/i }).first().click(); await toast(/Abrechnung berechnet/); await shot("abrechnung");
    if (await p.locator("[name=acknowledge]").count()) await p.check("[name=acknowledge]");
    await p.getByRole("button", { name: "Als geprüft markieren" }).click(); await toast(/geprüft/);
    await p.getByRole("button", { name: /Abschließen und PDF/ }).click(); await toast(/abgeschlossen/); await p.waitForSelector("main:has-text('Abgeschlossen und unveränderlich')");
    const list = await exported("payslips"); assert.equal(list.length, 1); assert.match(JSON.stringify(list[0]), /4200,00/);
    const pdf = await ctx.request.get(`${BASE}/api/payslips/${slip.split("/").pop()}/pdf`); assert.equal((await pdf.body()).subarray(0, 5).toString(), "%PDF-");
  });

  await step("PDF-Vorlage: Texte und Gestaltung ändern, Vorschau, übernehmen; abgeschlossene PDF bleibt gleich", async () => {
    const url = `${BASE}/api/payslips/${slip.split("/").pop()}/pdf`, before = await (await ctx.request.get(url)).body();
    await open("/firma/vorlage"); const img = p.getByAltText("Vorschau der Lohnabrechnung mit der bearbeiteten Vorlage"); await img.waitFor(); const first = await img.getAttribute("src");
    await p.fill("[name=title]", "Lohnabrechnung Muster"); await p.fill("[name=message]", "Bitte neue Anschriften melden."); await p.getByLabel("Titel, Überschriften, Summen als Farbcode").fill("#0b5394"); await p.check("[name=fill]");
    await p.waitForFunction((old) => document.querySelector("aside[aria-label=Vorschau] img")?.getAttribute("src") !== old && !document.querySelector("aside[aria-label=Vorschau] [aria-busy=true]"), first); await shot("vorlage");
    await p.getByLabel("Schriftfarbe als Farbcode").fill("#eeeeee"); await p.waitForSelector("form [role=alert]:has-text('zu hell')"); assert.ok(await p.getByRole("button", { name: "Als Vorlage übernehmen" }).isDisabled()); await p.getByLabel("Schriftfarbe als Farbcode").fill("#000000");
    await p.getByRole("button", { name: "Als Vorlage übernehmen" }).click(); await toast(/Vorlage übernommen/); await p.waitForSelector("text=Zuletzt übernommen am"); await open("/firma/vorlage"); assert.equal(await p.inputValue("[name=title]"), "Lohnabrechnung Muster");
    await p.selectOption("[name=sample]", { label: "November 2026 · Beispiel, Erika" }); await p.waitForSelector("aside[aria-label=Vorschau] [aria-busy=false]");
    assert.deepEqual(await (await ctx.request.get(url)).body(), before, "archivierte PDF unverändert");
  });

  await step("8 Gehaltsänderung wirkt künftig, die abgeschlossene Abrechnung bleibt unverändert", async () => {
    const before = await exported("payslips"), id = await personPage("Beispiel, Erika");
    await p.getByRole("button", { name: "Gehalt und Vergütung bearbeiten" }).click(); assert.equal(await p.inputValue("#valid-from"), "2026-12-01", "Vorschlag: nach dem letzten abgeschlossenen Monat");
    await p.fill('[name="employment.monthlySalary"]', "4.500,00"); await p.getByRole("button", { name: "Speichern", exact: true }).click(); await toast(/espeichert|01\.12\.2026/); await p.waitForSelector("main:has-text('ab 01.12.2026')");
    assert.deepEqual(await exported("payslips"), before);
    await open(`/abrechnungen/neu?jahr=2026&monat=12&mitarbeiter=${id}`); await row("Beispiel, Erika").getByRole("button", { name: /starten/i }).click(); await p.waitForURL(/\/abrechnungen\/c/);
    await p.getByRole("button", { name: /berechnen/i }).first().click(); await toast(/Abrechnung berechnet/);
    assert.match(JSON.stringify((await exported("payslips")).find((x) => JSON.stringify(x) !== JSON.stringify(before[0]))), /4500,00/);
    await open(`/mitarbeiter/${id}?tab=verlauf`); assert.match(await p.locator("main table").textContent(), /4\.?200[\s\S]*4\.?500/); await shot("aenderungen");
  });

  await step("Urlaub eintragen: Tage werden vorgeschlagen, Konto und Entwurf übernehmen sie", async () => {
    await open("/urlaub?jahr=2026"); await p.getByRole("button", { name: "Abwesenheit eintragen" }).click();
    await p.selectOption("[role=dialog] [name=employeeId]", { label: "Probemann, Jonas" }); await p.fill("[role=dialog] [name=from]", "2026-12-21"); await p.fill("[role=dialog] [name=to]", "2026-12-23");
    assert.equal(await p.inputValue("[role=dialog] [name=days]"), "3"); await confirm("Speichern"); await toast(/Gespeichert/); await p.waitForSelector("main:has-text('21.12.2026')"); await shot("urlaub");
    await open("/abrechnungen/neu?jahr=2026&monat=12"); await row("Probemann, Jonas").getByRole("button", { name: /starten/i }).click(); await p.waitForURL(/\/abrechnungen\/c/);
    assert.equal(await p.getByLabel(/^Urlaubstage/).inputValue(), "3");
  });

  await step("Dokumente: ohne erkennbare Person ablegen, dann von Hand zuordnen", async () => {
    const png = await p.evaluate(() => { const c = document.createElement("canvas"); c.width = 900; c.height = 300; const g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, 900, 300); g.fillStyle = "#000"; g.font = "36px sans-serif"; g.fillText("Allgemeine Notiz ohne Namen", 40, 120); return c.toDataURL("image/png"); });
    await open("/datenimport"); await upload({ name: "notiz.png", mimeType: "image/png", buffer: Buffer.from(png.split(",")[1], "base64") });
    await p.waitForURL(/\/dokumente/, { timeout: 60000 }); await p.waitForSelector("text=Noch nicht zugeordnet (1)"); await shot("dokumente");
    const select = row("notiz.png").locator("select").filter({ has: p.locator("option", { hasText: "Testerin, Mia" }) }).first(), value = await select.locator("option", { hasText: "Testerin, Mia" }).getAttribute("value");
    await select.selectOption(value); await toast(/Zuordnung gespeichert/);
    await personPage("Testerin, Mia"); await p.goto(`${p.url()}?tab=dokumente`); await row("notiz.png").waitFor();
  });

  await step("Gehaltsschreiben (PDF): Person und Datum erkannt, Vergütungshistorie", async () => {
    await open("/datenimport");
    await upload({ name: "Gehaltsanpassung.pdf", mimeType: "application/pdf", buffer: await letter(["Gehaltsanpassung", "", "Sehr geehrter Herr Probemann,", "", "Jonas Probemann, geboren am 12.03.1988, Personalnummer 2001", "wir freuen uns, Ihr monatliches Bruttogehalt mit Wirkung zum 1. Februar 2027 auf 4.150,00 EUR anzuheben.", "", "Mit freundlichen Grüßen", "Muster GmbH"]) });
    await runPage(); await p.waitForSelector("main table"); assert.equal(await p.inputValue("#run-from"), "2027-02-01"); assert.match(await p.locator("main").textContent(), /Probemann, Jonas/); await shot("import-gehalt");
    await row("Monatsgehalt").locator("input[type=checkbox]").click(); await p.locator("main").getByRole("button", { name: "1 übernehmen" }).first().waitFor(); await apply(); await p.waitForURL(/\/mitarbeiter\//);
    await p.waitForSelector("main:has-text('ab 01.02.2027')"); assert.equal((await person("Probemann")).Monatsgehalt, "3800,00");
    await p.goto(`${p.url()}?tab=dokumente`); await row("Gehaltsanpassung.pdf").waitFor();
  });

  await step("Dokument einer anderen Person in der Personalakte: Rückfrage, nichts wird überschrieben", async () => {
    const before = await person("Testerin"); await personPage("Testerin, Mia"); await p.goto(`${p.url()}?tab=dokumente`); await upload(path.join(FILES, "foto.jpg")); await runPage();
    await p.waitForSelector("main:has-text('liegt bei Testerin, Mia, nennt aber Musterfrau, Erika')"); await shot("import-widerspruch"); assert.equal(await p.getByRole("button", { name: /^\d+ übernehmen$/ }).count(), 0);
    await p.getByRole("button", { name: /Testerin, Mia/ }).first().click(); await p.waitForSelector("main:has-text('Widerspruch')");
    await p.getByRole("button", { name: "Import abbrechen", exact: true }).click(); await confirm("Import abbrechen"); await toast(/verworfen/); assert.deepEqual(await person("Testerin"), before);
  });

  await step("Mehrfachauswahl: Daten ändern, prüfen, archivieren, reaktivieren, exportieren", async () => {
    const pick = async (state) => { await open(`/mitarbeiter${state ? `?status=${state}` : ""}`); for (const n of ["Probemann, Jonas", "Testerin, Mia"]) await row(n).locator("input[type=checkbox]").check(); }, bar = p.getByRole("region", { name: "Aktionen für die Auswahl" });
    await pick(); await shot("mitarbeiterliste"); await bar.getByRole("button", { name: /ändern/ }).click();
    await dialog().locator("select").first().selectOption({ label: "Abteilung" }); await dialog().locator('[name="department"]').fill("Verkauf"); await dialog().locator("button[type=submit], button:has-text('Übernehmen'), button:has-text('Speichern')").last().click(); await toast(/2/);
    assert.equal((await person("Testerin")).Abteilung, "Verkauf");
    await pick(); await bar.getByRole("button", { name: /prüfen/ }).click(); await dialog().filter({ hasText: "Testerin, Mia" }).waitFor(); await p.keyboard.press("Escape");
    await bar.getByRole("button", { name: /Archivieren/ }).click(); await toast(/archiviert/); await row("Testerin, Mia").waitFor({ state: "detached" });
    await pick("archiviert"); await bar.getByRole("button", { name: /Reaktivieren/ }).click(); await toast(/aktiviert/);
    await pick(); await bar.getByText("Exportieren").click(); await p.waitForURL(/datenexport/);
  });

  await step("7 Mitarbeiter löschen: Archiv bleibt, Papierkorb stellt vollständig wieder her", async () => {
    await open("/mitarbeiter"); await row("Beispiel, Erika").getByRole("button", { name: /löschen/ }).click(); await dialog().filter({ hasText: "abgeschlossene Abrechnung bleibt" }).waitFor(); await shot("loeschen");
    assert.equal(await dialog().locator("input,textarea,select").count(), 0, "keine Pflichtfelder"); await confirm(); await toast(/Mitarbeiter gelöscht/);
    assert.equal(await person("Beispiel"), undefined);
    for (const url of ["/mitarbeiter?status=alle", "/urlaub", "/abrechnungen/neu?jahr=2026&monat=12"]) { await open(url); assert.equal(await p.locator("main tr:has-text('Beispiel, Erika')").count(), 0, url); }
    await open("/abrechnungen"); await p.locator("main", { hasText: "Beispiel" }).waitFor(); const pdf = await ctx.request.get(`${BASE}/api/payslips/${slip.split("/").pop()}/pdf`); assert.equal(pdf.status(), 200);
    await open(slip); await p.waitForSelector("main:has-text('Abgeschlossen und unveränderlich')");
    await open("/papierkorb"); await shot("papierkorb"); await row("Beispiel, Erika").getByRole("button", { name: "Wiederherstellen" }).click(); await toast(/Wiederhergestellt/);
    assert.equal((await person("Beispiel")).Monatsgehalt, "4500,00"); assert.equal((await exported("payslips")).filter((x) => JSON.stringify(x).includes("Beispiel")).length, 2, "Entwurf ist wieder da");
  });

  await step("9 Suche führt direkt zu Krankenkasse, Dokument, Abrechnungsmonat und Steuer-ID", async () => {
    const find = async (q) => { await open("/"); await p.locator("input[type=search]:visible").first().fill(q); await p.waitForSelector("[role=option]"); };
    for (const [q, url] of [["Muster-BKK", /\/krankenkassen\/./], ["November 2026", /\/abrechnungen\/c/], ["86095742719", /\/mitarbeiter\/./]]) { await find(q); await p.keyboard.press("Enter"); await p.waitForURL(url); }
    await find("notiz"); await shot("suche"); const [tab] = await Promise.all([ctx.waitForEvent("page"), p.keyboard.press("Enter")]); await tab.waitForURL(/\/api\/dokumente\//); await tab.close();
  });

  await step("Übernahme rückgängig machen", async () => {
    await open("/datenimport"); await upload(text("versehentlich.csv", "Vorname;Nachname\r\nVer;Sehen\r\nNoch;Einer")); await runPage(); await apply(); await toast(/2 Mitarbeiter angelegt/);
    await p.getByRole("button", { name: "Übernahme rückgängig" }).click(); await confirm("Rückgängig machen"); await toast(/2 Datensätze zurückgenommen/); assert.equal(await person("Sehen"), undefined);
  });

  await step("Auswertungen, Änderungsverlauf, Lohnkonto, Systemexport, PDFs als ZIP", async () => {
    await open("/auswertungen?jahr=2026&monat=11"); assert.match(await p.locator("main tfoot").first().textContent(), /4\.200,00/); assert.match(await p.locator("main").textContent(), /Muster-BKK/);
    await open("/auswertungen/aenderungen?q=Probemann"); assert.ok((await p.locator("main tbody tr").count()) > 3); await shot("aenderungsverlauf");
    const id = await personPage("Beispiel, Erika"), get = async (url, magic) => { const r = await ctx.request.get(BASE + url); assert.equal(r.status(), 200, url); assert.equal((await r.body()).subarray(0, magic.length).toString("latin1"), magic, url); };
    await get(`/api/employees/${id}/lohnkonto?jahr=2026`, "%PDF"); await get("/api/export/vollstaendig", "PK"); await get("/api/export/lohnabrechnungen", "PK");
    for (const a of ["art=mitarbeiter&format=xlsx", "art=krankenkassen&format=xlsx"]) await get(`/api/datenimport/vorlage?${a}`, "PK"); await get("/api/datenimport/vorlage?art=fragebogen", "%PDF");
  });

  await step("Sicherungspaket mit Passwort: Person endgültig löschen und aus dem Paket ergänzen", async () => {
    await open("/admin/backups"); await p.fill("#package-password", "Paket-2026!"); await shot("datensicherung");
    const [d] = await Promise.all([p.waitForEvent("download"), p.getByRole("button", { name: "Sicherungspaket erstellen" }).click()]), file = await d.path(), before = await person("Musterfrau"), data = fs.readFileSync(file);
    assert.equal(data.subarray(0, 10).toString(), "LOHNPAKET1", "verschlüsselt");
    await open("/mitarbeiter"); await row("Musterfrau, Erika").getByRole("button", { name: /löschen/ }).click(); await confirm(); await toast(/gelöscht/);
    await open("/papierkorb"); await p.getByRole("button", { name: "Papierkorb leeren" }).click(); await confirm("Endgültig löschen"); await toast(/geleert/); assert.equal(await person("Musterfrau"), undefined);
    await open("/admin/backups"); const [chooser] = await Promise.all([p.waitForEvent("filechooser"), p.getByRole("button", { name: "Sicherungspaket auswählen" }).click()]); await chooser.setFiles({ name: d.suggestedFilename(), mimeType: "application/octet-stream", buffer: data });
    await p.fill("#restore-password", "falsch-falsch"); await p.getByRole("button", { name: "Öffnen", exact: true }).click(); await toast(/Passwort ist falsch/);
    await p.fill("#restore-password", "Paket-2026!"); await p.getByRole("button", { name: "Öffnen", exact: true }).click(); await p.waitForSelector("text=Nur im Paket: Musterfrau, Erika"); await shot("wiederherstellen"); assert.equal(await person("Musterfrau"), undefined, "Vorschau ändert nichts");
    await p.getByRole("button", { name: "Fehlendes ergänzen" }).click(); await toast(/ergänzt/); assert.deepEqual(await person("Musterfrau"), before);
    await personPage("Musterfrau, Erika"); await p.goto(`${p.url()}?tab=dokumente`); await row("fragebogen.pdf").waitFor();
  });

  await step("Übersicht mit offenen Aufgaben: Jeder Hinweis führt zum Datensatz", async () => {
    await open("/"); const task = p.locator("main details").first(); await task.locator("summary").click(); await shot("uebersicht");
    await task.locator("li a").first().click(); await p.waitForURL((u) => u.pathname !== "/"); await p.waitForSelector("main h1");
  });

  await browser.close();
  const bad = results.filter((x) => !x).length;
  console.log(bad ? `${bad} von ${results.length} Prüfungen fehlgeschlagen` : `Alle ${results.length} Prüfungen bestanden`);
  process.exit(bad ? 1 : 0);
})();
