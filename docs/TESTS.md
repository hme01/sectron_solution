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
| `tests/unit/lohnsteuer-bmf.test.ts` | 106 amtliche Prüffälle der BMF-Schnittstelle 2026 (LSt, Soli, KiSt-Bemessung, sonstige Bezüge, Tageslohn) |
| `tests/unit/payroll-engine.test.ts` | Referenzabrechnung März 2026, Steuerklassen/KV/PV/RV/AV, BBG, PV-Zuschlag/-Abschläge/Sachsen, Kirchensteuer, Teilmonat, Einmalzahlung, Märzklausel-Sperre, SFN-Zuschläge, Sachbezug-Freigrenze, Pauschalierung, Netto-Be-/Abzüge, Midijob, blockierende Fälle, automatische Positionen |
| `tests/unit/pdf.test.ts` | PDF: DIN A4, genau eine Seite, stabile Erzeugung |
| `tests/unit/security.test.ts` | AES-256-GCM (Manipulationserkennung), Log-Schwärzung, Audit-Maskierung, Passwortrichtlinie, Standardrollen |
| `tests/unit/validation.test.ts` | IBAN, BIC, Steuer-ID, SV-Nummer, deutsches Zahlenformat |
| `tests/integration/auth.test.ts` | Argon2id, Anmeldung, einheitliche Fehlermeldung, Sperre nach 5 Fehlversuchen, gesperrte Konten, Sitzungsablauf/-widerruf, Passwort-Link |
| `tests/integration/permissions.test.ts` | Rollen (HR ohne Gehalt/Bank/Steuer/SV), Lesender Zugriff, individuelle Rechte, **direkter PDF-/Export-Abruf ohne Recht → 401/403** |
| `tests/integration/employees.test.ts` | Verschlüsselung in der DB, zentrale Validierung, **zwei Benutzer gleichzeitig (optimistische Sperre)**, Vergütungshistorie |
| `tests/integration/payroll.test.ts` | Workflow Entwurf→Abgeschlossen mit PDF, Unveränderlichkeit, Korrekturversion, Sperre bei blockierenden Fällen, Neuberechnung nach Stammdatenänderung, gleichzeitige Bearbeitung derselben Abrechnung, Lohnarten/Zuschläge, Jahreswerte |
| `tests/integration/backup.test.ts` | Verschlüsselte Backups, Wiederherstellungstest, Wiederherstellung in separate DB, falscher Schlüssel, Aufbewahrung, Pfadschutz |

## Protokoll der Testläufe bei der Erstellung (27.11.2026)

Alle Angaben beziehen sich auf tatsächlich ausgeführte Läufe in der Entwicklungsumgebung
(Linux, Node.js 22.23, PostgreSQL 16 lokal bzw. PostgreSQL 17 im Docker-Stack).

| Prüfung | Ergebnis |
|---|---|
| `npm run typecheck` | ohne Fehler |
| `npm run lint` | ohne Fehler/Warnungen |
| `npm test` | **10 Testdateien, 176 Tests bestanden** (Unit 151, Integration 25) |
| `docker build` (Produktions-Build inkl. `next build`) | erfolgreich |
| `docker compose up` (db, app, backup) | alle Dienste gestartet, App „healthy“, Migrationen und Seed beim Start eingespielt |
| Browser-Test (Playwright) lokal und gegen Docker-Stack | Erstanmeldung mit Pflicht-Passwortänderung, Abrechnung Minijob März 2026 anlegen → 36 Std. erfassen → berechnen (Auszahlung 521,95 €) → prüfen → abschließen → PDF-Download; Seiten Dashboard, Mitarbeiter, Personalakte, Firma, Benutzer, Rollen, Einstellungen, Lohnarten, Urlaub, Archiv, Auswertungen, Audit, Backups ohne Fehler |
| Backup im Container (`scripts/backup.ts`, `verify-backup.ts`) | erstellt, Wiederherstellungstest erfolgreich (24 Tabellen) |
| Wiederherstellung im Container (`restore.ts` wie in `restore.bat`) | Sicherheits-Backup erstellt, Wiederherstellung erfolgreich, Anwendung danach „healthy“ |
| `docker compose -f docker-compose.yml -f docker-compose.prod.yml config` | gültig; nur Caddy veröffentlicht Ports 80/443; `COOKIE_SECURE=true` für die App |

## Nicht automatisiert getestet / offen

| Bereich | Status |
|---|---|
| Windows-Skripte (`start.bat`, `stop.bat`, `backup.bat`, `restore.bat`, `logs.bat`) | **auf Windows nicht ausgeführt** (keine Windows-/PowerShell-Umgebung verfügbar). Die darin aufgerufenen Docker-Befehle wurden unter Linux identisch getestet. Bitte beim ersten Start prüfen. |
| HTTPS mit echter Domain (Caddy + Let's Encrypt) | Konfiguration validiert, Zertifikatsbezug nicht getestet (benötigt öffentliche Domain) |
| Server-Skripte (`generate-env.sh`, `deploy.sh`, `restore.sh`) | Syntax geprüft (`bash -n`); vollständiger Lauf auf einem VPS steht aus |
| Midijob | rechnerisch getestet, aber nicht gegen amtliche Beispielrechnung validiert (siehe BERECHNUNG.md) |
| Lohnsteuer 2025 | aus amtlichem XML generiert, keine BMF-Prüffälle verfügbar |
| Browser-Tests | manuell per Playwright-Skript ausgeführt, nicht als Teil von `npm test` eingebunden |
