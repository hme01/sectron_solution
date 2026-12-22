# Sectron Lohn – Desktop-App (Claude-Artefakt)

Eine abgespeckte Einzelplatz-Version der Lohnabrechnung, die **ohne Docker** als eigene App über die
Claude-Desktop-App (Windows/Mac) installiert wird. Sie rechnet mit **demselben Programmcode** wie die
Server-Version (Engine, amtlicher Lohnsteuer-PAP, Rechengrößen, PDF-Layout) – nur Datenhaltung und
Oberfläche sind eigenständig.

## Installation (Anwender)

1. Claude-Desktop-App öffnen und das veröffentlichte Artefakt „Sectron Lohn“ aufrufen.
2. **„Als App installieren“** klicken und bestätigen – die App erscheint mit eigenem Symbol im Startmenü
   bzw. im Dock und öffnet sich in einem eigenen Fenster.
3. Beim ersten Start einmalig **„Zugriff erlauben“** (Dateizugriff), damit die App ihren Datenordner
   anlegen und PDFs öffnen kann.

Im normalen Browser oder auf dem Handy zeigt das Artefakt nur die Installationsseite – gerechnet wird
ausschließlich in der installierten App, weil nur dort Dateien auf dem Rechner gespeichert werden können.

## Datenablage

Alle Daten liegen **nur auf diesem Rechner** im Ordner `Lohnabrechnung-Daten` im Benutzerverzeichnis
(Windows: `C:\Users\<Name>\Lohnabrechnung-Daten`, Mac: `/Users/<Name>/Lohnabrechnung-Daten`):

| Datei / Ordner | Inhalt |
|---|---|
| `daten.json` | Firma, Logo, Krankenkassen, Mitarbeiter, alle Abrechnungen (Eingaben, Ergebnis, Stammdaten-Stand) |
| `Abrechnungen/<Jahr>/` | PDF jeder abgeschlossenen Abrechnung, z. B. `2026-03_1001_Name_v1.pdf` (Korrektur = `_v2`) |
| `Sicherungen/` | automatische Tagessicherung beim ersten Speichern eines Tages (die letzten 30 bleiben), manuelle Sicherungen (`-manuell`) und Sicherheitskopien vor einer Wiederherstellung |
| `Vorschau/` | Entwurfs-PDFs und Vorlagen-Vorschauen zum Ansehen (werden überschrieben) |
| `Austausch/` | CSV-Vorlage und CSV-Exporte der Mitarbeiter (vorhandene Dateien werden nie überschrieben) |

- `daten.json` wird atomar geschrieben (temporäre Datei + Umbenennen). Hat sich die Datei seit dem
  Laden geändert (z. B. zweites Fenster), bricht das Speichern mit einem Hinweis ab, statt Daten zu
  überschreiben.
- Die Daten sind **nicht verschlüsselt**. Den Rechner mit BitLocker (Windows) bzw. FileVault (Mac)
  schützen und den Ordner regelmäßig zusätzlich auf ein externes Laufwerk kopieren.
- Unter „Datensicherung“ lassen sich Sicherungen anlegen, wiederherstellen und JSON-Dateien importieren.

## Mitarbeiter per CSV übernehmen

„Mitarbeiter“ → **„CSV importieren“**. Eine Datei kann einen oder beliebig viele Mitarbeiter enthalten
(eine Zeile je Mitarbeiter).

1. **„CSV-Vorlage öffnen“** legt `Austausch/Mitarbeiter-Vorlage.csv` an und öffnet sie (z. B. in Excel).
   Sie enthält alle Spalten und zwei erfundene Beispielzeilen, die ersetzt oder gelöscht werden müssen.
   Alternativ **„Vorhandene Mitarbeiter als CSV“** exportieren, in Excel ändern und wieder einlesen.
2. In Excel als **„CSV UTF-8“** oder **„CSV (Trennzeichen-getrennt)“** speichern. Semikolon, Komma und
   Tab sowie UTF-8 und Windows-1252 werden erkannt; Spaltennamen dürfen abweichen (z. B. „Pers.-Nr.“,
   „Steuer-IdNr“, „Bruttogehalt“).
3. **„CSV-Datei wählen“** – die App zeigt jede Zeile als *neu*, *Änderung* (mit „alt → neu“),
   *unverändert* oder *Fehler* inklusive Hinweisen. Fehlerzeilen sind nicht wählbar, einzelne Zeilen
   lassen sich abwählen.
4. **„… Zeilen übernehmen“** – vorher wird automatisch eine Sicherung `…-vor-import.json` angelegt.

Regeln:

- Zuordnung zu vorhandenen Akten über die **Personalnummer**, sonst Steuer-ID, SV-Nummer oder Name +
  Geburtsdatum (dann mit Hinweis zum Prüfen).
- **Leere Zelle = Wert bleibt unverändert.** Für neue Mitarbeiter sind die mit `*` markierten Spalten
  Pflicht; Beschäftigungsart setzt die passenden Vorgaben (Minijob: Schlüssel 6100, Personengruppe 109,
  Pauschsteuer 2 %, Stundenlohn).
- Zahlen deutsch (`3.500,00`) oder `3500`, Datum `TT.MM.JJJJ`. Excel-Fehler wie fehlende führende Null
  bei der PLZ werden mit Hinweis korrigiert; Steuer-IDs in wissenschaftlicher Schreibweise (`8,6E+10`)
  werden abgelehnt.
- Krankenkassen werden über Betriebsnummer oder Namen (auch Kurzform wie „TK“) gefunden. Eine unbekannte
  Kasse wird nur angelegt, wenn die Spalte „Zusatzbeitrag“ gefüllt ist.
- Geprüft wird mit **derselben Prüfung wie das Formular** (`validateEmployeeMasterData`): Pflichtfelder,
  Prüfziffern von Steuer-ID/SV-Nummer/IBAN, Dubletten, Wertebereiche.
- Entwürfe geänderter Mitarbeiter werden wie bei jeder Stammdatenänderung als „neu berechnen“ markiert.

Die Import-Logik liegt in `src/lib/import/` (`csv.ts`, `employee-csv.ts`, `employee-master.ts`) und ist
ohne Datenbank nutzbar; eine Anbindung an die Server-Version ist noch nicht umgesetzt.

## PDF-Vorlage bearbeiten

Menüpunkt **„PDF-Vorlage“**:

- **Texte**: alle Beschriftungen, Überschriften, Fußnoten und die Fußzeile (leeres Feld = Standardtext).
- **Mitteilung** an alle Mitarbeiter (bis zu 2 Zeilen im Hinweisfeld oben rechts).
- **Gestaltung**: Schrift (Helvetica, Times, Courier), Schrift-, Akzent- und Linienfarbe, Linienstärke,
  farbige Tabellenköpfe, Logo (an/aus, Größe, Ausrichtung), Urlaubs- und Bankblock ein-/ausblenden.
- Rechts eine **Live-Vorschau** mit einer erfundenen Beispielperson oder einer vorhandenen Abrechnung
  (Anzeige mit pdf.js von cdnjs; ohne Internet über „Vorschau als PDF öffnen“).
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
| Firma mit Logo, Krankenkassen, Mitarbeiter-Stammdaten mit Prüfung (IBAN, Steuer-ID, SV-Nummer …), CSV-Import/-Export, bearbeitbare PDF-Vorlage | Mehrere Benutzer, Anmeldung, Rollen/Rechte, Zwei-Faktor-Anmeldung, Audit-Protokoll |
| Monatsabrechnung: Stunden/Zeiten, manuelle Lohnarten, automatische Positionen, Entwürfe für alle | SEPA-Überweisungsdatei, Lohnkonto-PDF, DSGVO-Auskunft, Auswertungen |
| Berechnung mit amtlicher Lohnsteuer, SV, Umlagen, Märzklausel, Jahreswerten | Vergütungshistorie (Änderungen im Monat), Urlaubsverwaltung als eigene Seite |
| Abschließen mit PDF (inkl. SHA-256), Korrekturversionen, Archiv | Verschlüsselte Ablage sensibler Felder, verschlüsselte Backups |
| Blockierende Hinweise und Warnungen wie in der Server-Version | Datenaustausch mit der Docker-/Server-Installation (die Datenbestände sind getrennt) |

## Entwicklung

```bash
npm run artifact:build   # erzeugt artifact/dist/core.js (nicht eingecheckt)
```

| Datei | Zweck |
|---|---|
| `artifact/core.ts` | Browser-Kern: bildet die lokalen Daten auf `calculatePayroll`, `payslipCumulative` und das PDF ab – **keine eigene Berechnungslogik** |
| `artifact/shims/*` | Ersatz für serverseitige Module (Logo aus dem Datenbestand statt aus dem Dokumentenspeicher, Klartext statt Entschlüsselung) |
| `artifact/build.mjs` | esbuild-Bündelung; bricht ab, falls serverseitiger Code (`server-only`, `@/server/*`, Prisma, `node:*`) hineingerät |
| `artifact/app.html` | Oberfläche (eine Seite) mit Speicherung über die Desktop-Schnittstelle der Claude-App |

Gemeinsam genutzte reine Funktionen für Jahreswerte liegen in `src/lib/payroll/ytd.ts` und werden auch
von `src/server/services/payroll.ts` verwendet.

Veröffentlichung als Artefakt: Seite `artifact/app.html` mit den Zusatzdateien `core.js`
(aus `artifact/dist/`) und `logo-white.svg` (aus `public/brand/sectron-logo-white.svg`) sowie der
Fähigkeit `desktop`. Die Seite fordert über ihr Manifest das Recht `full-access` (Dateizugriff) an.

Nach Änderungen an Engine, Parametern oder PDF muss das Artefakt neu gebaut und neu veröffentlicht
werden, damit beide Versionen gleich rechnen.
