# Tests und dokumentierte Testläufe

## Automatisierte Tests

```bash
npm test                 # alle Tests
npm run test:unit        # Unit-Tests (ohne Datenbank)
npm run test:integration # Integrationstests (PostgreSQL erforderlich; legt <DATABASE_URL>_test neu an)
```

Die Integrationstests verwenden eine **eigene Testdatenbank** (Name endet zwingend auf `_test`), spielen
Migrationen und Grunddaten ein und rufen die echten Services, Server-Logik und API-Routen auf.

| Datei | Prüft |
|---|---|
| `tests/unit/lohnsteuer-bmf.test.ts` | 113 amtliche Prüffälle der BMF-Schnittstelle 2026 (LSt, Soli, KiSt-Bemessung, sonstige Bezüge, Tageslohn, privat Versicherte, Beschäftigte ohne RV/AV) |
| `tests/unit/payroll-engine.test.ts` | Referenzabrechnung März 2026, Steuerklassen/KV/PV/RV/AV, BBG, PV-Zuschlag/-Abschläge/Sachsen, Kirchensteuer, Teilmonat, Einmalzahlung, Märzklausel (Zuordnung zum Vorjahr, Vorjahresraum, Sperre ohne Vorjahreswerte), private KV/PV (Zuschuss, Höchstbeträge), kurzfristige Beschäftigung (Umlagen, Pauschsteuer 25 %, Befristung), SFN-Zuschläge, Sachbezug-Freigrenze, Pauschalierung, Netto-Be-/Abzüge, Midijob, blockierende Fälle, automatische Positionen |
| `tests/unit/pdf.test.ts` | PDF: DIN A4, genau eine Seite (auch bei vielen Lohnarten/Netto-Positionen, Korrektur, Entwurf), stabile Erzeugung; **bearbeitbare Vorlage** (Texte, Mitteilung, Schrift, Hinterlegung, Bankblock aus, Rückfall auf Standard bei ungültigen Werten, Prüfung von Länge/Zeichensatz/Kontrast) |
| `tests/unit/employee-import.test.ts` | CSV-Import der Stammdaten: UTF-8/BOM, Windows-1252, Semikolon/Komma/Tab, Anführungszeichen; deutsche Zahlen/Daten; Spaltenerkennung; mehrere Mitarbeiter anlegen (Vollzeit, Minijob, Teilzeit), Aktualisierung nur gefüllter Zellen, Zuordnung über Personalnummer/Steuer-ID/Name+Geburtsdatum, Dubletten in der Datei, neue Krankenkasse, Excel-Korrekturen (führende Null, wissenschaftliche Schreibweise), Beispielzeilen der Vorlage, Export → Re-Import unverändert, gemeinsame Prüfung mit dem Formular |
| `tests/unit/ruling.test.ts` | Entfernen von Feldrahmen vor der Texterkennung: Rahmen weg, Schrift, Balken und Ankreuzkästchen bleiben |
| `tests/unit/artifact-data.test.ts` | Gemeinsame Datenlogik (`src/lib/records`): Zeiträume und Gültigkeit, abgeschlossene Abrechnungen unverändert, Excel/CSV/PDF-Export, Papierkorb, Aufbewahrungsfrist, Sicherung und Wiederherstellung, Übernahme des alten Datenformats |
| `tests/unit/artifact-import.test.ts` | Gemeinsamer Import (`src/lib/records`, `src/lib/import`): Erkennung, Abgleich je Angabe, Dubletten, Widersprüche, Übernahme und Rücknahme, Historie, Dokumentenzuordnung |
| `tests/unit/cumulative.test.ts` | SV-/Steuertage je Zweig, kumulierte Tage und AN-Beiträge für die Abrechnung |
| `tests/unit/security.test.ts` | AES-256-GCM (Manipulationserkennung), Log-Schwärzung, Audit-Maskierung, Passwortrichtlinie, Standardrollen |
| `tests/unit/validation.test.ts` | IBAN, BIC, Steuer-ID, SV-Nummer, deutsches Zahlenformat |
| `tests/unit/sepa.test.ts` | SEPA-Datei: Summen, Kategorie SALA, Zeichensatz, **Validierung gegen das ISO-20022-Schema pain.001.001.09** (mit xmllint) |
| `tests/unit/totp.test.ts` | TOTP/HOTP mit den Testvektoren aus RFC 6238/4226, Zeitfenster, Wiederverwendungsschutz, Wiederherstellungscodes |
| `tests/integration/mfa.test.ts` | Einrichtung, Anmeldung nur mit Code, Wiederverwendung, Wiederherstellungscode, Versuchsgrenze, Pflicht je Rolle, Admin-Reset |
| `tests/integration/auth.test.ts` | Argon2id, Anmeldung, einheitliche Fehlermeldung, Sperre nach 5 Fehlversuchen, gesperrte Konten, Sitzungsablauf/-widerruf, Passwort-Link |
| `tests/integration/permissions.test.ts` | Rollen (HR ohne Gehalt/Bank/Steuer/SV), Lesender Zugriff, individuelle Rechte, **direkter PDF-/Export-/SEPA-/Lohnkonto-/Auskunft-Abruf ohne Recht → 401/403** |
| `tests/integration/employees.test.ts` | Verschlüsselung in der DB, zentrale Validierung, **zwei Benutzer gleichzeitig (optimistische Sperre)**, Vergütungshistorie |
| `tests/integration/payroll.test.ts` | Workflow Entwurf→Abgeschlossen mit PDF, Unveränderlichkeit, Korrekturversion, Sperre bei blockierenden Fällen, Neuberechnung nach Stammdatenänderung, gleichzeitige Bearbeitung derselben Abrechnung, Lohnarten/Zuschläge, Jahreswerte, Märzklausel mit 12 abgeschlossenen Vorjahresmonaten, Sammelabrechnung |
| `tests/integration/backup.test.ts` | Verschlüsselte Backups, Wiederherstellungstest, Wiederherstellung in separate DB, falscher Schlüssel, Aufbewahrung, Pfadschutz |
| `tests/integration/import.test.ts` | Datenimport aus CSV, Excel, JSON, PDF, Scan und Foto (Texterkennung nur, wenn Tesseract installiert ist): Feldzuordnung, Entscheidung je Angabe, Übernahme und Rücknahme, Historie, Dubletten, Dokumentenzuordnung, Rechte, fehlerhafte Dateien |
| `tests/integration/deletion.test.ts` | Papierkorb, Wiederherstellen und endgültiges Löschen (Volltextsuche über alle Tabellen), abgeschlossene Abrechnungen bleiben, Aufbewahrungsarchiv (Entschlüsselung, nur wenn 7-Zip installiert ist), Bereinigung, komplettes Zurücksetzen |
| `tests/integration/records.test.ts` | Zusammenspiel über die zentrale Akte: Aufgaben, Suche, künftige und abgeschlossene Abrechnungen, Sammelbearbeitung, Urlaub, Export und Wiedereinlesen, Sicherungspaket |
| `tests/integration/payslip-template.test.ts` | PDF-Vorlage: Wirkung auf Entwürfe und neue Abschlüsse, abgeschlossene PDFs unverändert, Prüfung, gleichzeitige Änderung, Zurücksetzen, Rechte, Sicherungspaket |
| `tests/e2e/ablaeufe.e2e.mjs` | Vollständige Abläufe im Browser gegen eine laufende Anwendung mit **leerer** Datenbank (nicht Teil von `npm test`; Aufruf steht in der Datei) |

## Protokoll der Testläufe bei der Erstellung (27.11.2026)

Alle Angaben beziehen sich auf tatsächlich ausgeführte Läufe in der Entwicklungsumgebung
(Linux, Node.js 22.23, PostgreSQL 16 lokal bzw. PostgreSQL 17 im Docker-Stack).

| Prüfung | Ergebnis |
|---|---|
| `npm run typecheck` | ohne Fehler |
| `npm run lint` | ohne Fehler/Warnungen |
| `npm test` | **13 Testdateien, 209 Tests bestanden** (Stand nach Erweiterung um Monatsabrechnung, SEPA, PKV, kurzfristige Beschäftigung, Märzklausel, Zwei-Faktor-Anmeldung, Lohnkonto) |
| `docker build` (Produktions-Build inkl. `next build`) | erfolgreich |
| `docker compose up` (db, app, backup) | alle Dienste gestartet, App „healthy“, Migrationen und Seed beim Start eingespielt; Update einer bestehenden Datenbank um die neue Migration erfolgreich |
| Browser-Test (Playwright) lokal und gegen Docker-Stack | Erstanmeldung mit Pflicht-Passwortänderung, Abrechnung Minijob März 2026 anlegen → 36 Std. erfassen → berechnen (Auszahlung 521,95 €) → prüfen → abschließen → PDF-Download; Seiten Dashboard, Mitarbeiter, Personalakte, Firma, Benutzer, Rollen, Einstellungen, Lohnarten, Urlaub, Archiv, Auswertungen, Audit, Backups ohne Fehler |
| Browser-Test Erweiterungen (Playwright) | Monatsabrechnung: 2 Mitarbeiter erfasst → berechnet → geprüft → abgeschlossen; Zwei-Faktor: Einrichtung per Schlüssel, Wiederherstellungscodes, Anmeldung mit Code |
| Backup im Container (`scripts/backup.ts`, `verify-backup.ts`) | erstellt, Wiederherstellungstest erfolgreich (24 Tabellen) |
| Wiederherstellung im Container (`restore.ts` wie in `restore.bat`) | Sicherheits-Backup erstellt, Wiederherstellung erfolgreich, Anwendung danach „healthy“ |
| `docker compose -f docker-compose.yml -f docker-compose.prod.yml config` | gültig; nur Caddy veröffentlicht Ports 80/443; `COOKIE_SECURE=true` für die App |

## Testläufe 28.11.2026 (Branding, Endgeräte, neues PDF-Layout)

| Prüfung | Ergebnis |
|---|---|
| `npm run typecheck` / `npm run lint` | ohne Fehler |
| `npm test` | **14 Testdateien, 212 Tests bestanden** (neu: kumulierte Werte, PDF mit vielen Positionen) |
| `next build` (Produktions-Build, separate Arbeitskopie) | erfolgreich |
| Browser-Test (Playwright) gegen Entwicklungsserver | Minijob Mai 2026: erfassen → berechnen → PDF-Vorschau (Entwurf, HTTP 200) → prüfen → abschließen → PDF-Download; PDF zeigt kumulierte SV-Tage (RV 90 nach März–Mai) und Σ-Jahreswerte (RV-Beitrag 19,49 + 21,66 + 21,66 = 62,81 €) |
| PDF-Sichtprüfung (pdftoppm) | Layout mit der Vorlage verglichen: Angestellter mit Gehalt/Überstunden/Netto-Be-/Abzügen, Minijob-Referenzfall (Auszahlung 521,95 €), Überlauf mit 14 Lohnarten/10 Netto-Positionen, Korrektur und Entwurf – jeweils genau eine Seite |
| Geräteprüfung `npm run test:responsive` (15 Geräteprofile × 22 Seiten) | **alle 15 Geräte ohne Überlauf** (Galaxy Z Fold 280 px, iPhone SE/15/15 Pro Max/quer, Pixel 7, Galaxy S9+, iPad Mini, iPad Pro quer, Laptop 1280/1366, Desktop 1920, Monitor 2560, TV Full HD, TV 4K). Einziger Hinweis auf Touch-Geräten: Mitarbeiter-Link auf der Abrechnungsseite 20 px hoch → auf 44 px vergrößert, Nachprüfung iPhone SE: 0 Hinweise |
| Backup-Dienst: Nachholen verpasster Backups | `scripts/backup-scheduler.ts` gestartet: leeres Backup-Verzeichnis → „wird nachgeholt (3 Min.)“; Verzeichnis mit Backup < 24 h → kein Nachholen |
| Docker-Image | in diesem Lauf nicht neu gebaut (Docker-Dienst in der Entwicklungsumgebung nicht gestartet); die neue Migration wird beim Containerstart automatisch eingespielt |

## Testläufe 15.12.2026 (Desktop-App als Claude-Artefakt)

| Prüfung | Ergebnis |
|---|---|
| `npm run typecheck` / `npm run lint` | ohne Fehler (gebündeltes `artifact/dist/` vom Lint ausgenommen) |
| `npm test` | **15 Testdateien, 216 Tests bestanden** (neu: `tests/unit/ytd.test.ts` für die herausgelöste Jahreswert-Summierung; Integrationstests für Jahreswerte/Märzklausel nach dem Umbau weiter grün) |
| Browser-Kern `artifact/dist/core.js` in Chromium (Playwright) | Minijob-Referenzfall März 2026: Brutto 541,44 €, SV AN 19,49 €, Auszahlung 521,95 €, Gesamtkosten 705,87 € – wie Referenztest. Angestellter 4.200 € + 500 € Prämie (StKl. 1, rk, HE, Zusatzbeitrag 2,9 %): Netto 2.925,75 €, Gesamtkosten 5.710,34 € – **identisch** mit der Server-Engine (per `tsx` gegengerechnet) |
| PDF aus dem Browser | eine Seite, gleiches Layout wie die Server-PDF (Sichtprüfung nach `pdftoppm`), Entwurf mit Wasserzeichen |
| Oberfläche `artifact/app.html` mit **simulierter** Desktop-Schnittstelle (Dateisystem im Speicher) | Firma/Krankenkasse/2 Mitarbeiter anlegen, IBAN-Prüfung, Entwürfe, Berechnen, Abschließen mit PDF-Datei unter `Abrechnungen/2026/`, Korrekturversion v2 (alte Version „korrigiert“), Archiv, Tages- und manuelle Sicherung, Installationsseite auf 400 px ohne Überlauf, Ablauf „Zugriff erlauben“ – ohne Seiten- oder Konsolenfehler |
| Echte Claude-Desktop-App (Installation, Dateizugriff `full-access`, Windows-Pfade) | **nicht getestet** – in der Entwicklungsumgebung nicht verfügbar; erster Lauf erfolgt beim Anwender |

## Testläufe 22.12.2026 (CSV-Import der Stammdaten, bearbeitbare PDF-Vorlage)

| Prüfung | Ergebnis |
|---|---|
| `npm run typecheck` / `npm run lint` | ohne Fehler |
| `npm test` | **16 Testdateien, 235 Tests bestanden** (neu: `tests/unit/employee-import.test.ts`, Vorlagen-Tests in `tests/unit/pdf.test.ts`) |
| PDF ohne Vorlage | byteweise identisch mit der PDF vor dem Umbau (Standard-Abrechnung und Korrektur-Entwurf mit vielen Positionen, jeweils ohne die zufällige Dokument-ID verglichen) – die Server-Version ist unverändert |
| Oberfläche `artifact/app.html` mit **simulierter** Desktop-Schnittstelle (Playwright, Chromium) | CSV mit 5 Zeilen: 3 neu (Vollzeit, Minijob mit PLZ-Korrektur, Teilzeit mit neuer Krankenkasse und automatischer Personalnummer), 1 Gehaltsänderung, 1 Fehlerzeile (ungültiges Datum, IBAN) nicht übernehmbar; Zeile abwählen → 3 übernommen, Sicherung „vor-import“ angelegt; Export → Re-Import „3 unverändert“; Windows-1252-Datei erkannt; Beispielzeilen der Vorlage abgelehnt; Vorlagen-Datei wird nie überschrieben („(2)“). PDF-Vorlage: Live-Vorschau (pdf.js 4.10.38, im Test aus lokaler Kopie), Änderungen von Titel, Fußzeile, Mitteilung, Schrift Times, Akzentfarbe, Hinterlegung; zu helle Schrift wird abgelehnt; Abschluss friert die Vorlage ein, nach Zurücksetzen auf Standard wird die abgeschlossene PDF aus der Momentaufnahme textgleich mit der alten Vorlage neu erzeugt; 390 px Breite ohne Überlauf; bisheriger Ablauf (Abrechnung, Korrektur, Archiv, Sicherung) unverändert mit Auszahlungen 521,95 € / 2.925,75 € / 579,94 € – ohne Seiten- oder Konsolenfehler |
| Echte Claude-Desktop-App, Excel-Dateien vom Anwender, Live-Vorschau mit dem echten cdnjs-Abruf | **nicht getestet** – in der Entwicklungsumgebung nicht verfügbar |

## Testläufe 23.12.2026 (Datenimport und Löschfunktionen)

Alle Beispieldaten sind erfunden. Umgebung: Linux, Node.js 22.23, PostgreSQL 16 lokal; Docker 29.9 mit
PostgreSQL 17 für den Container-Test.

| Prüfung | Ergebnis |
|---|---|
| `npm run typecheck` / `npm run lint` / `npm run build` / `npm run artifact:build` | ohne Fehler |
| `npm test` | **18 Testdateien, 258 Tests bestanden** (inkl. OCR- und 7-Zip-Prüfungen) |
| Browser (Playwright, Chromium) gegen den Produktions-Build | Krankenkassen per CSV; Fragebogen als PDF und als Scan (beide Seiten); Kassenschreiben als PDF (Name aus der Überschrift wird nur vorgeschlagen); fehlerhafte CSV korrigieren und verwerfen; Mitarbeiter löschen; Sperre bei Aufbewahrungspflicht; Krankenkasse löschen; Archiv herunterladen und mit 7-Zip prüfen; komplettes Zurücksetzen mit Backup; 390 px Breite ohne Überlauf |
| Docker: Image bauen, **Update einer Datenbank im vorherigen Stand** | Migration angewendet, vorhandene Abrechnung weiter als PDF abrufbar, neue Abrechnung wie bisher (brutto 541,44 €), Texterkennung im Container (Alpine, Tesseract `deu`) liest den Scan. Dabei gefunden und behoben: Ordner `public` (Logo) fehlte im Image |
| `update.bat`/`update.ps1`, `start.ps1` mit PowerShell 7.4 unter Linux gegen echtes Docker | Installation über Docker gefunden, Backup geprüft, Dateien getauscht, neue Version gestartet; `.env`, Abrechnung, Mitarbeiter und Krankenkasse unverändert. Falscher Ordner, unvollständige `.env` und gesperrte Datei: Abbruch ohne Änderung (Prüfsumme gleich). `start.ps1` im neuen Ordner ohne `.env` bricht bei vorhandener Datenbank ab. Syntax- und Befehlsprüfung für Windows PowerShell 5.1 (PSScriptAnalyzer) ohne Befund |
| `update.bat` auf einem Windows-11-PC (23.12.2026, vom Anwender ausgeführt) | Installation gefunden, Backup und Dateitausch in Ordnung, **Bau gescheitert** („Failed to type check“): Im Installationsordner lag eine ältere Programmkopie und wurde mitgebaut; außerdem lag der Ordner in OneDrive (Übertragung an Docker stockte). Die bisherige Version lief weiter |
| Nachgestellt und behoben (PowerShell 7.4 unter Linux, echtes Docker) | Gleicher Fehler mit alter `.dockerignore`; mit neuer (nur benötigte Dateien) Bau erfolgreich. Vollständige Updates mit alter Kopie im Ordner: ohne Umzug und mit Umzug aus OneDrive – Abrechnung, Mitarbeiter, Krankenkassen und `.env` unverändert, alter Ordner beim Umzug unverändert. Abgebrochener Umzug wird beim nächsten Lauf fortgesetzt; zweiter Bauversuch startet nach einem Fehlschlag automatisch |
| Korrigiertes `update.bat` auf dem Windows-11-PC (23.12.2026, vom Anwender ausgeführt) | Update abgeschlossen, neue Version mit Bereich „Datenimport“ im Browser geöffnet |
| Echte eingescannte oder handschriftliche Fragebögen, Schreiben echter Krankenkassen | **nicht getestet** |

## Testläufe 23.12.2026 (Desktop-App: Personalakte, Import, Export, Papierkorb)

Alle Personen sind erfunden. Umgebung: Linux, Node.js 22, Chromium (Playwright), PostgreSQL 16 lokal.

| Prüfung | Ergebnis |
|---|---|
| `npm run typecheck` / `npm run lint` / `npm run build` / `npm run artifact:build` | ohne Fehler |
| `npm test` | **20 Testdateien, 303 Tests bestanden** (248 Unit, 55 Integration) |
| `artifact/test/app.e2e.cjs` | **24 von 24 Abläufen** erfolgreich, einmal mit Linux- und einmal mit nachgebildeten Windows-Pfaden: Mitarbeiter anlegen, Fragebogen als PDF und als Scan (Texterkennung), CSV mit mehreren Mitarbeitern, Ergänzung ohne Dublette, Export und erneuter Import, fehlerhafte Datei, Abrechnung mit Abschluss und Korrektur, Gehaltsänderung mit Stichtag, Gehaltsschreiben, Rückfrage bei fremdem Dokument in einer Personalakte, Massenbearbeitung, Löschen und Wiederherstellen, Rücknahme eines Imports, Auswertungen, Sicherungspaket, Neustart |
| `artifact/test/ansicht.e2e.cjs` | alle Ansichten bei 390, 768, 1024 und 1280 px ohne seitliches Überlaufen und ohne Konsolenfehler (hell; 1280 px dunkel); Bildschirme für Installation und Freigabe vorhanden |
| Übernahme eines Datenbestands der vorherigen App-Fassung | mit der bisherigen Fassung erzeugt (Firma, Krankenkasse, Mitarbeiter, abgeschlossene Abrechnung mit PDF) und mit der neuen geöffnet: Abrechnung unverändert, PDF abrufbar, alter Stand als `…-vor-umstellung.json` gesichert |
| Netzwerk | die Prüfumgebung meldet jeden Aufruf fremder Adressen als Fehler; keiner aufgetreten, auch nicht bei der Texterkennung |
| Echte Claude-Desktop-App auf Windows/Mac, echte eingescannte oder handschriftliche Fragebögen, Dateien echter Lohnprogramme | **nicht getestet** – in der Entwicklungsumgebung nicht verfügbar; die Desktop-Schnittstelle ist in den Prüfungen nachgebildet |

## Testläufe 23.12.2026 (Sectron Lohn als eine Datei zum Herunterladen)

Alle Personen sind erfunden. Umgebung: Linux, Chromium (Playwright), Datei über `file://` geöffnet.

| Prüfung | Ergebnis |
|---|---|
| `npm run typecheck` / `npm run lint` / `npm run artifact:build` / `npx vitest run --project unit artifact` | ohne Fehler; 45 Tests bestanden |
| `artifact/test/app.e2e.cjs` mit `LOHN_DATEI=1` | **24 von 24 Abläufen** in der heruntergeladenen Datei erfolgreich, einschließlich PDF-Auslesen und Texterkennung ohne Netz (Ordnerdialog nachgebildet, Dateien echt) |
| `artifact/test/app.e2e.cjs` mit `LOHN_PLATFORM=win32` | **24 von 24 Abläufen** in der App-Fassung weiterhin erfolgreich |
| `artifact/test/datei.e2e.cjs` | Herunterladen liefert das vollständige Programm, Ablehnen und fehlende Speicherfunktion verständlich, eigener Unterordner neben fremden Dateien, zweiter Tab, kein Überschreiben fremder Änderungen, Hinweis in Browsern ohne Ordnerzugriff |
| `artifact/test/ordnerdialog.e2e.cjs` | im echten Browserfenster mit echtem Ordnerdialog: Ordner wählen und freigeben, Sicherungspaket einspielen, Lohnabrechnung als PDF öffnen, Export übergeben, Browser neu starten und Ordner mit einem Klick wieder öffnen, verschobener Ordner |
| `artifact/test/ansicht.e2e.cjs` | alle Ansichten in beiden Fassungen bei 390, 768, 1024 und 1280 px ohne seitliches Überlaufen und ohne Konsolenfehler |
| Dabei behoben | Ein Klick direkt nach dem Öffnen eines Imports konnte verloren gehen (gespeichert wurde erst nach dem Anzeigen); „Endgültig gelöscht“ erschien vor dem Entfernen der Dateien |
| Microsoft Edge, Windows/Mac, der Speicherdialog der echten Artefaktseite | **nicht getestet** – in der Entwicklungsumgebung nicht verfügbar |

## Testläufe 24.12.2026 (Server-Version: Personalakte, Import, Export, Papierkorb, PDF-Vorlage)

Alle Personen sind erfunden. Umgebung: Linux, Node.js 22, Chromium (Playwright), PostgreSQL 16 lokal; Docker mit PostgreSQL 17
für den Container-Test.

| Prüfung | Ergebnis |
|---|---|
| `npm run typecheck` / `npm run lint` / `npm run build` / `npm run artifact:build` | ohne Fehler |
| Unit- und Integrationstests (in drei Gruppen mit eigener Datenbank gestartet) | **251 Unit- und 72 Integrationstests bestanden** |
| `tests/e2e/ablaeufe.e2e.mjs` gegen den Produktions-Build mit leerer Datenbank | **24 von 24 Abläufen** ohne Konsolenfehler: Einrichtung, Mitarbeiter von Hand, Fragebogen als PDF und Scan, CSV mit fehlerhafter Zeile, Ergänzung ohne Dublette, Export und Wiedereinlesen, fehlerhafter Import, Abrechnung mit Abschluss, PDF-Vorlage, Gehaltsänderung mit Stichtag, Urlaub, Dokumente zuordnen, Gehaltsschreiben, fremdes Dokument in einer Akte, Mehrfachauswahl, Löschen und Wiederherstellen, Suche, Rücknahme eines Imports, Auswertungen, Sicherungspaket mit Passwort, Aufgaben |
| `scripts/responsive-check.mjs` | alle Seiten einschließlich der Reiter der Personalakte ohne seitliches Überlaufen, von 280 px (Faltgerät) bis 4K |
| Docker: **Update einer Datenbank im vorherigen Stand** (Mitarbeiter, archivierte Person, Kassen, abgeschlossene Abrechnung mit PDF, Entwurf, Urlaub, übernommener und offener Import) | Migration angewendet; Prüfsummen aller Abrechnungen und Dateien vorher und nachher gleich; alle Bereiche danach im Browser auf Port 3000 bedient |
| `update.ps1` und `start.ps1` mit PowerShell 7.4 unter Linux | `update.ps1` vollständig durchgelaufen (Backup, Prüfung, Austausch, Bau, Start). Ein vorheriger Lauf brach beim Paketdownload ab (falsche Proxy-Adresse der Testumgebung): Daten unverändert, `start.ps1` holte den Bau danach nach |
| Texterkennung im Container | Dabei gefunden und behoben: Das Sprachpaket im Container las Feldrahmen als Zeichen mit, der eingescannte Fragebogen war kaum verwertbar. Seitdem werden Rahmenlinien vorher entfernt und nur das neuere Erkennungsverfahren verwendet; alle Felder des Test-Scans werden richtig gelesen. Schräglage bis etwa 0,5° ohne Verluste, bei 1° fehlte eine von 23 Angaben, bei 1,8° sechs |
| `artifact/test/app.e2e.cjs` mit `LOHN_DATEI=1` | **24 von 24 Abläufen** der Einzelplatz-Version weiterhin erfolgreich |
| Windows-PC mit dieser Fassung, echte eingescannte oder handschriftliche Fragebögen, Dateien echter Lohnprogramme | **nicht getestet** |

## Nicht automatisiert getestet / offen

| Bereich | Status |
|---|---|
| Windows-Skripte (`start.bat`, `stop.bat`, `backup.bat`, `restore.bat`, `logs.bat`) | Erster Lauf von `start.bat` auf einem Windows-11-PC mit Docker Desktop (28.11.2026, vom Anwender ausgeführt): `.env` erzeugt, Image gebaut; Start scheiterte, weil Windows Port 5432 reserviert hatte („Zugriff auf einen Socket … unzulässig“) → Datenbank veröffentlicht seitdem keinen Port mehr. Mit dieser Version: Neuinstallation unter `C:\Lohnabrechnung`, Start erfolgreich, Anwendung im Browser nutzbar (vom Anwender bestätigt). `stop.bat`, `backup.bat`, `restore.bat`, `logs.bat` auf Windows noch nicht ausgeführt. |
| HTTPS mit echter Domain (Caddy + Let's Encrypt) | Konfiguration validiert, Zertifikatsbezug nicht getestet (benötigt öffentliche Domain) |
| Server-Skripte (`generate-env.sh`, `deploy.sh`, `restore.sh`) | Syntax geprüft (`bash -n`); vollständiger Lauf auf einem VPS steht aus |
| Midijob | rechnerisch getestet, aber nicht gegen amtliche Beispielrechnung validiert (siehe BERECHNUNG.md) |
| Lohnsteuer 2025 | aus amtlichem XML generiert, keine BMF-Prüffälle verfügbar |
| Browser-Tests | `tests/e2e/ablaeufe.e2e.mjs` wird von Hand gestartet, nicht als Teil von `npm test` |
