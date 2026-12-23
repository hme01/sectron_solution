/**
 * Ende-zu-Ende-Prüfung der installierbaren App im Browser (alle Personen sind erfunden).
 * Voraussetzung: `npm run artifact:build` und ein installiertes Playwright mit Chromium.
 * Aufruf: node artifact/test/app.e2e.cjs [Ordner für Bildschirmfotos]
 */
const fs = require("fs"), path = require("path"), assert = require("assert/strict");
const { launch } = require("./harness.cjs");

const SHOTS = process.argv[2] || null;
const FILES = path.join(__dirname, "dateien");
const results = [];
let a, p;

async function step(name, fn) {
  const t = Date.now();
  try {
    await fn();
    assert.deepEqual(a.errors.splice(0), [], "Fehler in der Konsole");
    results.push([true, name]);
    console.log(`ok     ${name} (${((Date.now() - t) / 1000).toFixed(1)} s)`);
  } catch (e) {
    results.push([false, name]);
    console.log(`FEHLER ${name}\n       ${String(e.message).split("\n").slice(0, 14).join("\n       ")}`);
    if (SHOTS) await p.screenshot({ path: path.join(SHOTS, `fehler-${results.length}.png`) }).catch(() => {});
    a.errors.splice(0);
    await p.evaluate(() => { document.querySelectorAll("dialog").forEach((d) => d.remove()); st.busy = false; st.dirty = false; });
  }
}
const nav = (v) => p.click(`nav [data-v=${v}]`);
const toast = async (re) => { await p.waitForFunction((s) => new RegExp(s).test(document.getElementById("toast")?.textContent ?? ""), re.source).catch(async () => { throw new Error(`Meldung ${re} erwartet, war: ${await p.evaluate(() => document.getElementById("toast")?.textContent ?? "–")}`); }); };
const confirm = () => p.click("dialog button[type=submit]");
const shot = async (name) => { if (SHOTS) await p.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage: true }); };
const person = (last) => a.data().employees.find((e) => e.lastName === last);
const openPerson = async (last) => { await nav("ma"); await p.fill("#maQ", last); await p.selectOption("#maState", "alle"); await p.click(`tr:has-text("${last}")`); await p.waitForSelector(".akte, .tabs"); };
const tab = (v) => p.click(`main .seg [data-act=tab][data-v=${v}]`);
async function upload(files, zone = "main [data-act=pickFiles]") {
  const [chooser] = await Promise.all([p.waitForEvent("filechooser"), p.click(zone)]);
  await chooser.setFiles(files);
}
const text = (name, content) => ({ name, mimeType: "text/csv", buffer: Buffer.from(content, "utf8") });
const lastExport = (ext) => { const dir = path.join(a.base, "Austausch"); return fs.readdirSync(dir).filter((f) => f.endsWith(ext)).map((f) => path.join(dir, f)).sort((x, y) => fs.statSync(y).mtimeMs - fs.statSync(x).mtimeMs)[0]; };

/** Einfaches Schreiben als PDF */
const letter = (lines) => new Promise((resolve) => { const PDF = require("pdfkit"), d = new PDF(), out = []; d.on("data", (c) => out.push(c)); d.on("end", () => resolve(Buffer.concat(out))); for (const l of lines) d.fontSize(11).text(l || " "); d.end(); });

const HEADER = "Personalnummer;Vorname;Nachname;Geburtsdatum;Straße;PLZ;Ort;Eintritt;Beschäftigungsart;Vergütungsart;Monatsgehalt;Stundenlohn;Wochenstunden;Steuerklasse;Konfession;Krankenkasse;IBAN;E-Mail";
const LIST = [HEADER,
  "2001;Jonas;Probemann;12.03.1988;Testweg 1;60311;Frankfurt;01.02.2024;Vollzeit;Monatsgehalt;3.800,00;;40;1;keine;Muster-BKK;DE89370400440532013000;jonas@example.com",
  "2002;Mia;Testerin;30.11.1992;Beispielallee 5;65929;Frankfurt;15.05.2025;Teilzeit;Stundenlohn;;18,50;20;1;evangelisch;Techniker Krankenkasse;;mia@example.com",
  "2003;Ohne;;01.01.1990;;;;;;;;;;;;;;"].join("\r\n");

(async () => {
  a = await launch({ home: process.env.LOHN_HOME || undefined });
  p = a.page;
  await p.waitForSelector("form[data-form=firma]");

  await step("Einrichtung: Firma und Krankenkasse anlegen", async () => {
    await p.fill("#name", "Muster GmbH"); await p.fill("#street", "Musterstraße 1"); await p.fill("#zip", "60311"); await p.fill("#city", "Frankfurt am Main");
    await p.click("form[data-form=firma] [type=submit]"); await toast(/gespeichert/);
    await nav("kk"); await p.click("main [data-act=kkEdit]");
    await p.fill("#name", "Muster-BKK"); await p.fill("#additionalRate", "2,9"); await p.fill("#u1Rate", "1,6"); await p.fill("#u2Rate", "0,22");
    await p.click("form[data-form=kk] [type=submit]"); await p.waitForSelector("tr:has-text('Muster-BKK')");
    assert.equal(a.data().insurers[0].additionalRate, 2.9);
  });

  await step("1 Mitarbeiter manuell anlegen, überall auffindbar", async () => {
    await nav("ma"); await p.click(".head [data-act=maNew]");
    await p.fill("dialog #firstName", "Erika"); await p.fill("dialog #lastName", "Beispiel"); await p.fill("dialog #birthDate", "1985-05-10"); await p.fill("dialog #entryDate", "2020-01-01");
    await p.selectOption("dialog #type", "VOLLZEIT"); await p.fill("dialog #amount", "4.200,00"); await confirm();
    await p.waitForSelector(".akte");
    await p.click("[data-act=edit][data-key=fehlt]");
    await p.selectOption('[name="tax.taxClass"]', "1"); await p.selectOption('[name="tax.denomination"]', "--"); await p.selectOption('[name="sv.insurerId"]', { label: "Muster-BKK" });
    await p.click("form[data-form=akte] [type=submit]"); await toast(/Gespeichert/);
    const e = person("Beispiel");
    assert.equal(e.employment.monthlySalary, 4200); assert.equal(e.tax.taxClass, 1); assert.ok(e.sv.insurerId);
    for (const v of ["abr", "url"]) { await nav(v); assert.ok(await p.locator("main tr:has-text('Beispiel, Erika')").count(), v); }
    await nav("start"); assert.match(await p.textContent(".kpi .v"), /1/);
    await nav("exp"); assert.ok(await p.locator(".prev tr:has-text('Beispiel')").count());
    await nav("kk"); await p.click("tr:has-text('Muster-BKK')"); assert.ok(await p.locator("main .list:has-text('Beispiel, Erika')").count());
    await p.fill("#find", "beisp"); await p.waitForSelector("#hits [data-hit]"); await p.keyboard.press("Enter"); await p.waitForSelector(".akte");
  });

  await step("2 Stammdatenfragebogen (PDF) → vollständiges Profil mit Original", async () => {
    await nav("imp"); await upload(path.join(FILES, "fragebogen.pdf")); await p.waitForSelector(".rowcard .cmp");
    await shot("import-fragebogen");
    assert.equal(person("Musterfrau"), undefined, "vor der Bestätigung darf nichts gespeichert sein");
    await p.click(".head [data-act=runApply]"); await p.waitForSelector(".akte");
    const e = person("Musterfrau"), d = a.data();
    assert.equal(e.firstName, "Erika"); assert.equal(e.birthDate, "1990-04-15"); assert.equal(e.tax.taxId, "86095742719"); assert.equal(e.employment.monthlySalary, 3500); assert.equal(e.bank.iban, "DE89370400440532013000");
    assert.equal(d.insurers.find((i) => i.id === e.sv.insurerId).name, "Techniker Krankenkasse");
    const doc = d.documents.find((x) => x.employeeId === e.id);
    assert.equal(doc.kind, "FRAGEBOGEN"); assert.ok(fs.existsSync(path.join(a.base, doc.file)));
    await tab("dok"); assert.ok(await p.locator("main tr:has-text('fragebogen.pdf')").count());
    await tab("akte"); await shot("personalakte");
  });

  await step("2b Gescannter Fragebogen (Texterkennung) wird demselben Mitarbeiter zugeordnet", async () => {
    await openPerson("Musterfrau"); await p.click("[data-act=edit][data-key=person]"); await p.fill('[name="city"]', "Kassel"); await p.click("form[data-form=akte] [type=submit]"); await toast(/Gespeichert/);
    await nav("imp"); await upload(path.join(FILES, "scan.pdf"));
    await p.waitForSelector(".rowcard", { timeout: 40000 });
    assert.match(await p.textContent(".rowcard tr:has-text('Ort')"), /Kassel/);
    await shot("import-scan");
    assert.equal(a.data().employees.length, 2);
    const run = a.data().imports.at(-1); assert.equal(run.ocr, true);
    await p.click(".head [data-act=runClose]"); await confirm(); await p.waitForSelector("tr .chip:text-is('Verworfen')");
    assert.equal(a.data().employees.length, 2);
  });

  await step("4 CSV mit mehreren Mitarbeitern, fehlerhafte Zeile bleibt offen", async () => {
    await nav("imp"); await upload(text("mitarbeiter.csv", LIST)); await p.waitForSelector(".rowcard");
    assert.equal(await p.locator(".rowcard").count(), 3);
    await shot("import-csv");
    await p.click(".head [data-act=runApply]"); await toast(/2 Mitarbeiter angelegt.*1 noch offen/);
    assert.equal(a.data().employees.length, 4); assert.equal(a.data().insurers.length, 2, "vorhandene Krankenkasse nicht doppelt");
    assert.equal(a.data().imports.at(-1).status, "TEILWEISE");
    // fehlende Angabe direkt in der Vorschau ergänzen und übernehmen
    const row = p.locator(".rowcard", { hasText: "Ohne" }); await row.locator("[data-act=rowToggle]").click();
    await row.locator("input[data-field=lastName]").fill("Nachname"); await row.locator("input[data-field=lastName]").press("Tab");
    await p.waitForSelector(".rowcard:has-text('Nachname') .chip.ok"); await p.click(".head [data-act=runApply]"); await toast(/1 Mitarbeiter angelegt/);
    assert.equal(a.data().imports.at(-1).status, "UEBERNOMMEN");
  });

  await step("3 Bestehender Mitarbeiter wird ergänzt, nicht doppelt angelegt; leere Felder löschen nichts", async () => {
    const before = person("Probemann");
    await nav("imp"); await upload(text("aenderung.csv", "Vorname;Nachname;Geburtsdatum;Ort;Telefon;Monatsgehalt;IBAN\r\nJonas;Probemann;12.03.1988;;069 4711;4.000,00;"));
    await p.waitForSelector(".rowcard .cmp"); await shot("import-abgleich");
    const row = p.locator("tr", { hasText: "Monatsgehalt" }); assert.match(await row.textContent(), /3\.?800/);
    if (await row.locator("input[data-change=take]").count() && !(await row.locator("input[data-change=take]").isChecked())) await row.locator("input[data-change=take]").check();
    await p.fill("#runFrom", "2027-01-01"); await p.press("#runFrom", "Tab"); await p.waitForTimeout(300);
    await p.click(".head [data-act=runApply]"); await p.waitForSelector(".akte");
    const e = person("Probemann");
    assert.equal(a.data().employees.length, 5); assert.equal(e.id, before.id); assert.equal(e.phone, "069 4711"); assert.equal(e.city, "Frankfurt"); assert.equal(e.bank.iban, before.bank.iban);
    assert.equal(e.employment.monthlySalary, 3800, "heute gilt noch das alte Gehalt"); assert.ok(e.periods.employment.some((x) => x.validFrom === "2027-01-01" && x.value.monthlySalary === 4000));
    assert.match(await p.textContent(".akte"), /Vergütungshistorie/);
  });

  await step("5 Export als Excel und erneuter Import ohne Dubletten", async () => {
    await nav("exp"); await shot("export"); await p.click("[data-act=expRun]"); await toast(/Gespeichert: Austausch/);
    const file = lastExport(".xlsx"), n = a.data().employees.length;
    await nav("imp"); await upload(file); await p.waitForSelector(".rowcard");
    assert.equal(await p.locator(".rowcard .chip:text-is('unverändert')").count(), n);
    assert.equal(await p.locator(".rowcard .chip:text-is('neu')").count(), 0);
    await p.click(".head [data-act=runApply]"); await toast(/unverändert/);
    assert.equal(a.data().employees.length, n);
    // dieselbe Datei noch einmal: wird erkannt
    await nav("imp"); await upload(file); await p.waitForSelector("dialog:has-text('bereits vorhanden')"); await p.click("dialog [data-cancel]");
    for (const f of ["CSV", "PDF"]) { await nav("exp"); await p.selectOption("#expFormat", f); await p.click("[data-act=expRun]"); await toast(new RegExp(`\\.${f.toLowerCase()}`)); }
    assert.ok(fs.statSync(lastExport(".pdf")).size > 1500); assert.match(fs.readFileSync(lastExport(".csv"), "utf8"), /Probemann/);
  });

  await step("6 Fehlerhafter Import: verständliche Meldung, in der Historie, löschbar, Bestand sauber", async () => {
    const n = a.data().employees.length;
    await nav("imp"); await upload({ name: "kaputt.xlsx", mimeType: "application/octet-stream", buffer: Buffer.from("PK\u0003\u0004kaputt") });
    await toast(/kaputt\.xlsx: /); await p.waitForSelector("tr:has-text('kaputt.xlsx')"); assert.ok(await p.locator("tr:has-text('kaputt.xlsx') .chip.err").count());
    await shot("importhistorie");
    await p.click("tr:has-text('kaputt.xlsx') [data-act=runDel]"); await confirm(); await toast(/gelöscht/);
    assert.equal(await p.locator("main tr:has-text('kaputt.xlsx')").count(), 0); assert.equal(a.data().employees.length, n); assert.equal(a.data().imports.filter((r) => r.status === "FEHLERHAFT").length, 0);
    await nav("pk"); await p.click("tr:has-text('kaputt.xlsx') [data-act=trashPurge]"); await confirm(); await toast(/Endgültig gelöscht/);
    assert.ok(!fs.readdirSync(path.join(a.base, "Importe")).some((f) => f.includes("kaputt")));
  });

  await step("Abrechnung: Entwürfe, Berechnung, Abschluss mit PDF", async () => {
    await nav("abr"); await p.selectOption("#pMonth", "11"); await p.selectOption("#pYear", "2026"); await shot("abrechnung-monat");
    await p.click("tr:has-text('Beispiel, Erika')"); await p.waitForSelector("form[data-form=slip]");
    await p.click("form[data-form=slip] [type=submit]"); await toast(/Berechnet/);
    if (await p.locator("#ack").count()) await p.check("#ack");
    await shot("abrechnung"); await p.click("[data-act=finalize]"); await toast(/abgeschlossen/);
    const s = a.data().payslips.find((x) => x.status === "ABGESCHLOSSEN");
    assert.equal(s.result.totals.grossTotal, 4200); assert.ok(fs.existsSync(path.join(a.base, s.pdfFile))); await p.waitForFunction(() => window.__opened.some((f) => f.endsWith(".pdf")));
  });

  await step("8 Gehaltsänderung wirkt künftig, abgeschlossene Abrechnung bleibt unverändert", async () => {
    const before = JSON.stringify(a.data().payslips.find((x) => x.status === "ABGESCHLOSSEN"));
    await openPerson("Beispiel"); await p.click("[data-act=edit][data-key=gehalt]");
    assert.equal(await p.inputValue("#validFrom"), "2026-12-01", "Vorschlag: nach dem letzten abgeschlossenen Monat");
    await p.fill('[name="employment.monthlySalary"]', "4.500,00"); await p.click("form[data-form=akte] [type=submit]"); await toast(/gültig ab 01\.12\.2026/);
    assert.equal(JSON.stringify(a.data().payslips.find((x) => x.status === "ABGESCHLOSSEN")), before);
    await nav("abr"); await p.selectOption("#pMonth", "12"); await p.click("tr:has-text('Beispiel, Erika')"); await p.click("form[data-form=slip] [type=submit]"); await toast(/Berechnet/);
    assert.equal(a.data().payslips.find((x) => x.month === 12 && x.employeeId === person("Beispiel").id).result.totals.grossTotal, 4500);
    await openPerson("Beispiel"); await tab("verlauf"); assert.match(await p.textContent("main table"), /4200[\s\S]*4500|4\.200[\s\S]*4\.500/); await shot("aenderungen");
  });

  await step("Korrektur einer abgeschlossenen Abrechnung", async () => {
    await nav("arch"); await p.click("main tbody tr:has-text('November 2026')"); await p.fill("#reason", "Überstunden nachgetragen"); await p.click("form[data-form=correct] [type=submit]");
    await p.waitForSelector("form[data-form=slip]"); await p.fill('[name="t.overtimeHours"]', "5"); await p.click("form[data-form=slip] [type=submit]"); await toast(/Berechnet/);
    if (await p.locator("#ack").count()) await p.check("#ack");
    await p.click("[data-act=finalize]"); await toast(/abgeschlossen/);
    const list = a.data().payslips.filter((x) => x.month === 11 && x.employeeId === person("Beispiel").id);
    assert.deepEqual(list.map((x) => [x.version, x.status]), [[1, "KORRIGIERT"], [2, "ABGESCHLOSSEN"]]);
    assert.equal(list[1].result.totals.grossTotal, 4321.15, "November rechnet mit dem damals gültigen Gehalt");
  });

  await step("Urlaub eintragen, Konto und Entwurf", async () => {
    await nav("url"); await p.click(".head [data-act=absNew]"); await p.selectOption("dialog #employeeId", { label: "Probemann, Jonas (2001)" });
    await p.fill("dialog #from", "2026-12-21"); await p.press("dialog #from", "Tab"); await p.fill("dialog #to", "2026-12-23"); await p.press("dialog #to", "Tab");
    assert.equal(await p.inputValue("dialog #days"), "3"); await confirm(); await toast(/Gespeichert/); await shot("urlaub");
    await nav("abr"); await p.selectOption("#pMonth", "12"); await p.click("tr:has-text('Probemann')"); await p.waitForSelector("form[data-form=slip]");
    assert.equal(await p.inputValue('[name="t.vacationDays"]'), "3");
  });

  await step("Dokumente: nicht zuordenbar, dann von Hand zuordnen", async () => {
    await nav("imp"); await upload({ name: "notiz.png", mimeType: "image/png", buffer: Buffer.from((await p.evaluate(() => { const c = document.createElement("canvas"); c.width = 900; c.height = 300; const g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, 900, 300); g.fillStyle = "#000"; g.font = "36px sans-serif"; g.fillText("Allgemeine Notiz ohne Namen", 40, 120); return c.toDataURL("image/png"); })).split(",")[1], "base64") });
    await p.waitForSelector("text=Noch nicht zugeordnet (1)", { timeout: 30000 }); await shot("dokumente");
    const s = p.locator("select[data-change=docOwner]"); await s.selectOption({ label: "Testerin, Mia (2002)" }); await toast(/Zugeordnet/);
    assert.equal(a.data().documents.find((d) => d.name === "notiz.png").employeeId, person("Testerin").id);
    await openPerson("Testerin"); await tab("dok"); assert.ok(await p.locator("tr:has-text('notiz.png')").count());
  });

  await step("Gehaltsschreiben (PDF): Person erkannt, gültig ab, Vergütungshistorie", async () => {
    await nav("imp"); await upload({ name: "Gehaltsanpassung.pdf", mimeType: "application/pdf", buffer: await letter(["Gehaltsanpassung", "", "Sehr geehrter Herr Probemann,", "", "Jonas Probemann, geboren am 12.03.1988, Personalnummer 2001", "wir freuen uns, Ihr monatliches Bruttogehalt mit Wirkung zum 1. Februar 2027 auf 4.150,00 EUR anzuheben.", "", "Mit freundlichen Grüßen", "Muster GmbH"]) });
    await p.waitForSelector(".rowcard"); assert.equal(await p.inputValue("#runFrom"), "2027-02-01"); assert.match(await p.textContent(".rowcard"), /Probemann, Jonas/); await shot("import-gehalt");
    assert.equal(await p.locator(".head [data-act=runApply]").count(), 0); await p.click(".rowcard tr:has-text('Monatsgehalt') .chk");
    await p.click(".head [data-act=runApply]"); await p.waitForSelector(".akte");
    const e = person("Probemann"); assert.equal(e.employment.monthlySalary, 3800); assert.ok(e.periods.employment.some((x) => x.validFrom === "2027-02-01" && x.value.monthlySalary === 4150));
    const d = a.data().documents.find((x) => x.name === "Gehaltsanpassung.pdf"); assert.equal(d.employeeId, e.id); assert.equal(d.kind, "GEHALT");
    assert.match(await p.textContent(".akte"), /ab 01\.02\.2027/);
  });

  await step("Dokument einer anderen Person in der Personalakte: Widerspruch, nichts wird überschrieben", async () => {
    const before = person("Testerin"); await openPerson("Testerin"); await tab("dok"); await upload(path.join(FILES, "foto.jpg"), "main .drop [data-act=pickFiles]");
    await p.waitForSelector(".rowcard .q", { timeout: 40000 }); assert.match(await p.textContent(".rowcard .q"), /liegt bei Testerin, Mia, nennt aber Musterfrau, Erika/); await shot("import-widerspruch");
    assert.equal(await p.locator(".head [data-act=runApply]").count(), 0);
    await p.click(".rowcard .q [data-act=rowSame]:has-text('Testerin')"); await p.waitForSelector(".rowcard tr.widerspruch");
    await p.click(".head [data-act=runClose]"); await confirm(); await toast(/abgebrochen/); assert.deepEqual({ ...person("Testerin"), updatedAt: 0 }, { ...before, updatedAt: 0 });
  });

  await step("Mehrfachauswahl: Daten ändern, archivieren, reaktivieren, prüfen, exportieren", async () => {
    await nav("ma"); await p.fill("#maQ", ""); await p.selectOption("#maState", "aktiv");
    const sel = async () => { for (const n of ["Probemann", "Testerin"]) await p.check(`tr:has-text('${n}') input[data-sel=ma]`); };
    await sel(); await shot("mitarbeiterliste");
    await p.click(".bulk [data-act=maBulk]"); await p.selectOption("dialog #path", { label: "Abteilung" }); await p.fill('dialog [name="department"]', "Verkauf"); await confirm(); await toast(/bei 2 Mitarbeitern geändert/);
    assert.equal(person("Testerin").department, "Verkauf");
    await sel(); await p.click(".bulk [data-act=maCheck]"); await p.waitForSelector("dialog table"); await p.click("dialog [data-cancel]");
    await p.click(".bulk [data-act=maArch][data-on='1']"); await toast(/2 Mitarbeiter archiviert/); assert.equal(await p.locator("tr:has-text('Testerin')").count(), 0);
    await p.selectOption("#maState", "archiviert"); await sel(); await p.click(".bulk [data-act=maArch][data-on='0']"); await toast(/reaktiviert/);
    await p.selectOption("#maState", "aktiv"); await sel(); await p.click(".bulk [data-act=maExport]"); assert.equal(await p.locator(".prev tbody tr").count(), 2);
  });

  await step("7 Mitarbeiter löschen: Archiv bleibt, Papierkorb stellt vollständig wieder her", async () => {
    const id = person("Beispiel").id, done = a.data().payslips.filter((x) => x.employeeId === id && x.status !== "ENTWURF").length;
    await nav("ma"); await p.fill("#maQ", ""); await p.selectOption("#maState", "aktiv");
    await p.click("tr:has-text('Beispiel, Erika') [data-act=maDel]"); assert.match(await p.textContent("dialog"), /Abbrechen[\s\S]*Löschen/); await shot("loeschen"); await confirm(); await toast(/gelöscht.*Rückgängig/);
    assert.equal(person("Beispiel"), undefined); assert.equal(a.data().payslips.filter((x) => x.employeeId === id && x.status !== "ENTWURF").length, done);
    for (const v of ["ma", "url", "abr"]) { await nav(v); assert.equal(await p.locator("main tr:has-text('Beispiel, Erika')").count(), 0, v); }
    await nav("arch"); assert.ok(await p.locator("tr:has-text('Beispiel, Erika')").count()); await p.click("tr:has-text('Beispiel, Erika') [data-act=slipPdf]"); await p.waitForTimeout(1300);
    await nav("pk"); await shot("papierkorb"); await p.click("tr:has-text('Beispiel, Erika') >> text=Wiederherstellen"); await toast(/Wiederhergestellt/);
    assert.equal(person("Beispiel").id, id); assert.ok(a.data().payslips.some((x) => x.employeeId === id && x.status === "ENTWURF"));
    // „Rückgängig“ direkt nach dem Löschen
    await nav("ma"); await p.click("tr:has-text('Testerin') [data-act=maDel]"); await confirm(); await p.click("#toast button"); await toast(/Wiederhergestellt/);
    assert.ok(a.data().documents.find((d) => d.name === "notiz.png").employeeId);
  });

  await step("9 Verknüpfungen: Suche führt zu Krankenkasse, Dokument, Abrechnungsmonat, Steuer-ID", async () => {
    for (const [q, sel] of [["Muster-BKK", "form[data-form=kk]"], ["notiz", "tr:has-text('notiz.png')"], ["November 2026", ".sum"], ["86095742719", ".akte"]]) {
      await p.fill("#find", q); await p.waitForSelector("#hits [data-hit]"); await p.press("#find", "Enter"); await p.waitForSelector(`main ${sel}`);
    }
  });

  await step("Übernahme rückgängig machen", async () => {
    await nav("imp"); await upload(text("versehentlich.csv", "Vorname;Nachname\r\nVer;Sehen\r\nNoch;Einer")); await p.waitForSelector(".rowcard"); await p.click(".head [data-act=runApply]"); await toast(/2 Mitarbeiter angelegt/);
    await p.click("[data-act=runRevert]"); await confirm(); await toast(/2 Datensätze zurückgenommen/); assert.equal(person("Sehen"), undefined);
  });

  await step("Auswertungen, Lohnkonto, Systemexport, PDFs als ZIP", async () => {
    await nav("ausw"); assert.match(await p.textContent("main tfoot"), /4\.321,15/); await shot("auswertungen");
    await p.click("[data-act=auswTab][data-v=kk]"); await p.selectOption("#pMonth", "11"); assert.match(await p.textContent("main table"), /Muster-BKK/);
    await p.click("[data-act=auswTab][data-v=konto]"); await p.click("[data-act=lohnkonto]"); await toast(/Lohnkonto 2026/);
    await p.click("[data-act=auswTab][data-v=verlauf]"); await p.waitForSelector("main tbody tr");
    await nav("exp"); await p.click("[data-act=expSystem]"); await toast(/Systemexport/); await p.click("[data-act=expPdfs]"); await toast(/Lohnabrechnungen .*zip/);
  });

  await step("Sicherungspaket erstellen, Bestand verändern, wiederherstellen", async () => {
    await nav("sich"); await p.click("main [data-act=packageNew]"); await toast(/Sicherungspaket erstellt/); await p.waitForSelector("tr:has-text('Sicherungspaket')"); await shot("datensicherung");
    const before = a.data(), pkg = path.join(a.base, "Sicherungen", fs.readdirSync(path.join(a.base, "Sicherungen")).find((f) => f.endsWith(".zip")));
    const doc = before.documents.find((d) => d.name === "fragebogen.pdf");
    // Person endgültig löschen → Datei verschwindet, danach aus dem Paket ergänzen
    await nav("ma"); await p.click("tr:has-text('Musterfrau') [data-act=maDel]"); await confirm(); await toast(/gelöscht/); await nav("pk"); await p.click("[data-act=trashEmpty]"); await confirm(); await toast(/Endgültig/);
    assert.ok(!fs.existsSync(path.join(a.base, doc.file)));
    await nav("sich"); await p.click("tr:has-text('Sicherungspaket') [data-act=restoreOpen]"); await p.waitForSelector("text=Nur in der Sicherung"); await shot("wiederherstellen");
    assert.equal(person("Musterfrau"), undefined);
    await p.click("[data-act=restoreRun][data-mode=merge]"); await toast(/Ergänzt: 1 Mitarbeiter/);
    assert.ok(person("Musterfrau")); assert.ok(fs.existsSync(path.join(a.base, doc.file)));
    // vollständig auf einem leeren Rechner
    const b = await launch({ browser: a.browser, server: a.server }); await b.page.waitForSelector("form[data-form=firma]"); await b.page.click("nav [data-v=sich]");
    const [chooser] = await Promise.all([b.page.waitForEvent("filechooser"), b.page.click("[data-act=restorePick]")]); await chooser.setFiles(pkg);
    await b.page.click("[data-act=restoreRun][data-mode=replace]"); await b.page.click("dialog button[type=submit]"); await b.page.waitForSelector("text=entspricht jetzt der Sicherung");
    assert.equal(b.data().employees.length, before.employees.length); assert.ok(fs.existsSync(path.join(b.base, doc.file))); assert.deepEqual(b.errors, []);
    await b.ctx.close();
  });

  await step("Übersicht mit offenen Aufgaben, jeder Hinweis führt zum Datensatz", async () => {
    await nav("start"); await p.waitForSelector(".tasks details"); await p.locator(".tasks details").first().locator("summary").click(); await shot("uebersicht");
    await p.locator(".tasks li button").first().click(); await p.waitForSelector("main form, main .akte, main .rowcard");
  });

  await step("Ungespeicherte Eingaben: Rückfrage vor dem Verlassen", async () => {
    await openPerson("Probemann"); await p.click("[data-act=edit][data-key=person]"); await p.fill('[name="city"]', "Kassel"); await p.click("nav [data-v=start]");
    await p.waitForSelector("dialog:has-text('verwerfen')"); await p.click("dialog [data-cancel]"); assert.equal(await p.inputValue('[name="city"]'), "Kassel");
    await p.click("nav [data-v=start]"); await confirm(); await p.waitForSelector(".kpi"); assert.equal(person("Probemann").city, "Frankfurt");
  });

  await step("Daten bleiben nach dem Neustart erhalten", async () => {
    const n = a.data().employees.length; await p.reload(); await a.ready(); await p.waitForSelector(".kpi"); await nav("ma"); await p.selectOption("#maState", "alle"); assert.equal(await p.locator("main tbody tr").count(), n);
  });

  const bad = results.filter((r) => !r[0]).length;
  console.log(`\n${results.length - bad} von ${results.length} Abläufen erfolgreich`);
  await a.close();
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
