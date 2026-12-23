# Sectron Lohn – Einzelplatz-Version zum Herunterladen (Claude-Artefakt)

Eine abgespeckte Einzelplatz-Version der Lohnabrechnung **ohne Docker**. Das ganze Programm ist eine
einzige Datei, `Sectron Lohn.html`, die auf der Artefaktseite heruntergeladen und mit Microsoft Edge oder
Google Chrome geöffnet wird. Sie rechnet mit **demselben Programmcode** wie die Server-Version (Engine,
amtlicher Lohnsteuer-PAP, Rechengrößen, PDF-Layout) – nur Datenhaltung und Oberfläche sind eigenständig.

## Herunterladen und starten (Anwender)

1. Auf dem Laptop im Browser das Artefakt „Sectron Lohn“ öffnen, **„Herunterladen“** klicken und das
   Speichern bestätigen.
2. Die Datei **`Sectron Lohn.html`** doppelt anklicken. Öffnet sich Firefox oder Safari: rechte Maustaste,
   „Öffnen mit“, „Microsoft Edge“ (oder Google Chrome).
3. Beim ersten Start **einen Ordner für die Daten auswählen**, z. B. einen neuen Ordner `Sectron Lohn` unter
   „Dokumente“, und die Rückfrage des Browsers mit „Zulassen“ bestätigen.

Bei jedem weiteren Start genügt „Sectron Lohn öffnen“ und die Bestätigung des Browsers. Eine Anmeldung bei
Claude, eine Installation oder Internet ist dafür nicht nötig. **Neue Programmversion:** Datei erneut
herunterladen und die alte ersetzen; die Daten bleiben im gewählten Ordner. **Umzug vom anderen Rechner:**
Datenordner kopieren und beim ersten Start auswählen.

Wer die Artefaktseite in der Claude-Desktop-App öffnet, kann Sectron Lohn dort zusätzlich als App
installieren. Dann liegen die Daten immer in `Lohnabrechnung-Daten` im Benutzerverzeichnis; beide Fassungen
verwenden dasselbe Datenformat.

## Datenablage

Alle Daten liegen **nur im gewählten Ordner auf diesem Rechner**. Enthält der Ordner schon andere Dateien,
legt das Programm darin einen eigenen Ordner `Lohnabrechnung-Daten` an:

| Datei / Ordner | Inhalt |
|---|---|
| `daten.json` | Firma, Krankenkassen, Mitarbeiter mit Gültigkeitszeiträumen, Abrechnungen, Abwesenheiten, Dokumentenverzeichnis, Importhistorie, Änderungsverlauf, Papierkorb |
| `Abrechnungen/<Jahr>/` | PDF jeder abgeschlossenen Abrechnung, z. B. `2026-03_1001_Name_v1.pdf` (Korrektur = `_v2`) |
| `Dokumente/` | Originale der abgelegten Dokumente (Fragebögen, Verträge, Bescheinigungen …) |
| `Importe/` | Originaldateien der Importvorgänge |
| `Sicherungen/` | automatische Tagessicherung vor der ersten Änderung eines Tages (die letzten 30), Sicherheitskopien vor Import (die letzten 10) und Wiederherstellung, Sicherungspakete (ZIP) |
| `Austausch/` | Exporte und Vorlagen (vorhandene Dateien werden nie überschrieben) |
| `Vorschau/` | Entwurfs-PDFs und Vorlagen-Vorschauen zum Ansehen (werden überschrieben) |

- `daten.json` wird atomar geschrieben (temporäre Datei + Umbenennen). Hat sich die Datei seit dem
  Laden geändert (z. B. zweites Fenster), bricht das Speichern mit einem Hinweis ab, statt Daten zu
  überschreiben. Die heruntergeladene Datei erkennt außerdem, wenn sie schon in einem anderen Tab läuft.
- Die heruntergeladene Datei darf laut ihrer eigenen Inhaltsrichtlinie nichts aus dem Internet laden und
  nichts dorthin senden; auch die Seitenübersetzung des Browsers ist abgeschaltet.
- Ein Datenbestand der ersten App-Fassung wird beim Öffnen übernommen. Der alte Stand bleibt als
  `Sicherungen/daten-…-vor-umstellung.json` erhalten; abgeschlossene Abrechnungen ändern sich nicht.
- Die Daten sind **nicht verschlüsselt**, auch nicht im Sicherungspaket. Den Rechner mit BitLocker
  (Windows) bzw. FileVault (Mac) schützen und Sicherungen zusätzlich auf einem externen Laufwerk ablegen.
- PDF-Auslesen und Texterkennung laufen in der App selbst (pdf.js, Tesseract mit deutschem Modell). Es
  werden **keine Dokumente oder Daten an KI-, OCR- oder andere Dienste übertragen**.

## Import

„Import“ → Dateien ablegen oder auswählen, auch mehrere auf einmal.

| Datei | Verwendung |
|---|---|
| CSV, Excel (XLSX) | Mitarbeiter oder Krankenkassen, eine Zeile je Datensatz; Vorlagen stehen auf der Seite bereit |
| PDF | ausgefüllte Stammdatenfragebögen (auch als Formular), Arbeitsverträge, Gehaltsschreiben, Bescheinigungen, Krankenkassenschreiben |
| Scan-PDF, JPG, PNG | wie PDF, über die eingebaute Texterkennung |

1. Die Datei wird gelesen und mit dem Bestand verglichen. **Gespeichert wird erst nach „übernehmen“.**
2. Jeder Datensatz ist *neu*, *ändert Angaben*, *unverändert*, *bitte prüfen* oder *Fehler*. „Prüfen“ zeigt je
   Angabe den bisherigen und den neuen Wert; jede Angabe lässt sich korrigieren oder abwählen.
3. Unsicher gelesene oder widersprüchliche Werte müssen ausdrücklich bestätigt werden.
4. Vor der Übernahme entsteht eine Sicherheitskopie. Ein Import lässt sich rückgängig machen; Mitarbeiter, die
   danach geändert oder abgerechnet wurden, bleiben dabei unverändert und werden genannt.

Regeln:

- Zuordnung über Mitarbeiter-ID, Personalnummer, Steuer-ID, SV-Nummer oder Name + Geburtsdatum. Vorhandene
  Mitarbeiter werden ergänzt und **nie doppelt angelegt**; bei mehreren Treffern wird gefragt. Nennt ein Dokument in einer Personalakte erkennbar eine
  andere Person, muss erst geklärt werden, zu wem die Angaben gehören.
- **Leere Zelle = Wert bleibt unverändert.** Nur der Nachname und der Vorname sind nötig; was für die
  Abrechnung fehlt, erscheint unter „Offene Daten und Aufgaben“.
- Änderungen bekommen ein Gültigkeitsdatum. Bereits abgeschlossene Monate bleiben unberührt.
- Geprüft wird mit **derselben Prüfung wie das Formular** (`validateEmployeeMasterData`).
- Eine unbekannte Krankenkasse wird angelegt; abgerechnet werden kann erst, wenn ihre Sätze eingetragen sind.
- Die **Importhistorie** zeigt Status und Zähler je Vorgang. Vorgänge lassen sich wieder öffnen, verwerfen
  und löschen; dieselbe Datei wird beim zweiten Einlesen erkannt.

## Export

„Export“ → Daten, Mitarbeiter, Zeitraum, Spalten und Format (Excel, CSV, PDF) wählen; die Vorschau zeigt
genau das, was ausgegeben wird. Dazu „Vollständiger Systemexport“ (Excel mit allen Bereichen),
„Sicherungspaket“ (ZIP mit Daten und Originalen) und „Alle Lohnabrechnungen“ (PDF im ZIP). Ein
Mitarbeiter-Export lässt sich in Excel ändern und wieder einlesen.

## Löschen und Papierkorb

Das Papierkorb-Symbol steht an jedem Datensatz, in Listen gibt es Mehrfachauswahl. Gelöschtes liegt mit
allen Verknüpfungen im **Papierkorb** und lässt sich wiederherstellen, bis der Papierkorb geleert wird.
Abgeschlossene Abrechnungen bleiben im Archiv erhalten, auch wenn der Mitarbeiter gelöscht ist; sie sind
erst nach Ablauf der Aufbewahrungsfrist löschbar (`src/lib/retention.ts`).

## PDF-Vorlage bearbeiten

Menüpunkt **„PDF-Vorlage“**:

- **Texte**: alle Beschriftungen, Überschriften, Fußnoten und die Fußzeile (leeres Feld = Standardtext).
- **Mitteilung** an alle Mitarbeiter (bis zu 2 Zeilen im Hinweisfeld oben rechts).
- **Gestaltung**: Schrift (Helvetica, Times, Courier), Schrift-, Akzent- und Linienfarbe, Linienstärke,
  farbige Tabellenköpfe, Logo (an/aus, Größe, Ausrichtung), Urlaubs- und Bankblock ein-/ausblenden.
- Rechts eine **Live-Vorschau** mit einer erfundenen Beispielperson oder einer vorhandenen Abrechnung
  (pdf.js wird mitgeliefert).
- **„Als Vorlage übernehmen“** speichert die End-Vorlage. Sie gilt für alle Entwürfe und neuen
  Abschlüsse. Beim Abschließen wird die Vorlage mit der Abrechnung eingefroren – abgeschlossene PDFs
  bleiben unverändert und werden bei Bedarf identisch neu erzeugt.

Seitenaufbau, Beträge und gesetzlich nötige Angaben (Kennzeichen, Korrektur-/Pauschsteuerhinweise) sind
nicht abschaltbar. Unzulässige Eingaben (Zeichen außerhalb der PDF-Schrift, zu wenig Kontrast, zu lange
Texte) werden mit Meldung abgelehnt. Ohne Vorlage entsteht exakt das bisherige PDF; die Server-Version
nutzt weiterhin die Standardvorlage (`src/lib/pdf/payslip-template.ts`).

## Umfang im Vergleich zur Server-Version

| Enthalten | Nicht enthalten (nur Server-Version) |
|---|---|
| Personalakte je Mitarbeiter mit Dokumenten, Vergütungs- und Änderungsverlauf | Mehrere Benutzer, Anmeldung, Rollen/Rechte, Zwei-Faktor-Anmeldung |
| Import und Export, Massenbearbeitung, zentrale Suche, Papierkorb | SEPA-Überweisungsdatei, DSGVO-Auskunft als PDF |
| Monatsabrechnung, automatische Positionen, Korrekturversionen, Archiv, bearbeitbare PDF-Vorlage | Verschlüsselte Ablage sensibler Felder, verschlüsselte Backups |
| Urlaub und Fehlzeiten, Auswertungen, Lohnkonto (PDF), Krankenkassen mit Zeiträumen | Datenaustausch mit der Docker-/Server-Installation (die Datenbestände sind getrennt) |

Ändert sich ein Stand mitten im Monat (z. B. Gehalt ab dem 15.), rechnet die App mit dem am Monatsende
gültigen Stand und zeigt eine Warnung, die vor dem Abschluss bestätigt werden muss.

## Entwicklung

```bash
npm --prefix artifact ci --ignore-scripts   # einmalig: Bausteine der Texterkennung
npm run artifact:build                      # erzeugt artifact/dist (nicht eingecheckt)
npx vitest run --project unit artifact      # Datenlogik der App

# Browser-Prüfungen (Playwright mit Chromium), Bildschirmfotos nach <ordner>
LOHN_HOME=<leerer-ordner> node artifact/test/app.e2e.cjs <ordner>
LOHN_HOME=<derselbe-ordner> node artifact/test/ansicht.e2e.cjs <ordner>
LOHN_PLATFORM=win32 node artifact/test/app.e2e.cjs <ordner>   # mit nachgebildeten Windows-Pfaden
LOHN_DATEI=1 LOHN_HOME=<leerer-ordner> node artifact/test/app.e2e.cjs <ordner>   # als heruntergeladene Datei (file://)
node artifact/test/datei.e2e.cjs <ordner>                     # Herunterladen und Startbildschirme
# echtes Browserfenster mit echtem Ordnerdialog (Linux mit xvfb und xdotool), Paket aus app.e2e.cjs
LOHN_PAKET=<Sicherungspaket.zip> xvfb-run -a -s "-screen 0 1360x900x24" node artifact/test/ordnerdialog.e2e.cjs <ordner>
```

| Datei | Zweck |
|---|---|
| `artifact/core.ts` | Browser-Kern `LohnCore`: öffentliche Funktionen für die Oberfläche |
| `src/lib/records/*` | Datenlogik ohne Oberfläche, gemeinsam mit der Server-Version: Datenmodell, Zeiträume, Import, Dokumente, Export, Papierkorb, Sicherung, Übersicht |
| `artifact/lib/*` | Abrechnung (**keine eigene Lohnberechnung** – gerechnet wird mit `calculatePayroll`) und Texterkennung im Browser |
| `artifact/shims/*` | Ersatz für serverseitige Module (Logo aus dem Datenbestand, Klartext statt Entschlüsselung) |
| `artifact/app.html`, `artifact/js/*` | Oberfläche als klassische Skripte mit gemeinsamem Namensraum; Reihenfolge steht in `app.html`, Grundfunktionen in `basis.js` |
| `artifact/datei/datei.js` | nur in der heruntergeladenen Datei: Datenordner über die Ordnerauswahl des Browsers, Startbildschirme, eingebettete Bausteine. Bildet die Schnittstelle der Desktop-App nach, damit alle Ansichten unverändert bleiben |
| `artifact/build.mjs` | Bündelung nach `artifact/dist` und als eine Datei nach `artifact/dist/download/programm.txt` (wird als `Sectron Lohn.html` gespeichert); bricht ab, falls serverseitiger Code (`server-only`, `@/server/*`, Prisma, `node:*`) hineingerät |
| `artifact/test/*` | Browser-Prüfungen mit nachgebildeter Desktop- bzw. Ordnerschnittstelle und echtem Ordner; Beispieldateien mit erfundenen Personen |

Gemeinsam genutzte reine Funktionen (Jahreswerte, Summen, Aufbewahrungsfrist, PDF-Auslesen) liegen in
`src/lib/` und werden auch von der Server-Version verwendet.

Veröffentlichung als Artefakt: alle Dateien aus `artifact/dist/` unter ihren relativen Pfaden sowie die
Fähigkeiten `downloads` (Herunterladen) und `desktop`. Die Seite fordert über ihr Manifest das Recht `full-access` (Dateizugriff) an.

Nach Änderungen an Engine, Parametern oder PDF muss das Artefakt neu gebaut und neu veröffentlicht
werden, damit beide Versionen gleich rechnen.
