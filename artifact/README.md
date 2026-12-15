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
| `Vorschau/` | Entwurfs-PDFs zum Ansehen (werden überschrieben) |

- `daten.json` wird atomar geschrieben (temporäre Datei + Umbenennen). Hat sich die Datei seit dem
  Laden geändert (z. B. zweites Fenster), bricht das Speichern mit einem Hinweis ab, statt Daten zu
  überschreiben.
- Die Daten sind **nicht verschlüsselt**. Den Rechner mit BitLocker (Windows) bzw. FileVault (Mac)
  schützen und den Ordner regelmäßig zusätzlich auf ein externes Laufwerk kopieren.
- Unter „Datensicherung“ lassen sich Sicherungen anlegen, wiederherstellen und JSON-Dateien importieren.

## Umfang im Vergleich zur Server-Version

| Enthalten | Nicht enthalten (nur Server-Version) |
|---|---|
| Firma mit Logo, Krankenkassen, Mitarbeiter-Stammdaten mit Prüfung (IBAN, Steuer-ID, SV-Nummer …) | Mehrere Benutzer, Anmeldung, Rollen/Rechte, Zwei-Faktor-Anmeldung, Audit-Protokoll |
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
