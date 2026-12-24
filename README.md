# Lohnabrechnung – interne webbasierte Lohnabrechnungssoftware

Eigene Lohnabrechnungssoftware für das Unternehmen: Mitarbeiter einmalig anlegen, jeden Monat nur
Stunden, Zuschläge und Sonderzahlungen erfassen – das Programm berechnet Brutto/Netto (Lohnsteuer nach
dem **amtlichen Programmablaufplan des BMF**), erzeugt eine druckfertige PDF-Abrechnung und archiviert
sie unveränderlich.

Läuft **lokal auf einem Windows-PC** (Docker Desktop) und später **unverändert auf einem eigenen Server**
mit Domain und HTTPS. Mehrere Benutzer arbeiten gleichzeitig mit eigenen Zugängen und Rollen.

> **Wichtig:** Die Software ist kein systemgeprüftes Entgeltabrechnungsprogramm im Sinne der GKV
> (ITSG-Zertifizierung). Elektronische Meldungen (ELStAM-Abruf, Lohnsteuer-Anmeldung, Beitragsnachweise,
> DEÜV-Meldungen) sind **nicht** enthalten. Welche Berechnungsfälle vollständig umgesetzt, validiert,
> nur eingeschränkt oder gar nicht unterstützt sind, steht in [docs/BERECHNUNG.md](docs/BERECHNUNG.md).
> Nicht unterstützte Fälle werden in der Anwendung als **blockierend** markiert – solche Abrechnungen
> können nicht geprüft oder abgeschlossen werden.

---

## Schnellstart (Windows)

1. **Docker Desktop** installieren und starten: <https://www.docker.com/products/docker-desktop/>
2. Projektordner auf den PC kopieren (oder `git clone`).
3. **`start.bat`** doppelklicken.
   - Beim ersten Start wird automatisch eine `.env` mit sicheren Zufallsschlüsseln erzeugt.
   - Das **Startpasswort des Administrators** wird im Fenster angezeigt.
4. Der Browser öffnet <http://localhost:3000>. Anmelden mit `admin` und dem angezeigten Passwort,
   danach ein eigenes Passwort vergeben.
5. **`.env` sichern** (z. B. im Passwort-Safe) – sie enthält die Schlüssel für verschlüsselte Daten und Backups.

Ausführliche Anleitung mit Screenshots-Hinweisen und Fehlerbehebung: [docs/INSTALLATION_WINDOWS.md](docs/INSTALLATION_WINDOWS.md)

| Datei | Zweck |
|---|---|
| `start.bat` | Anwendung bauen/starten, Browser öffnen |
| `update.bat` | Vorhandene Installation auf diese Version aktualisieren (aus dem neu entpackten Ordner starten) |
| `stop.bat` | Anwendung stoppen (Daten bleiben erhalten) |
| `backup.bat` | Verschlüsseltes Backup erstellen **und** Wiederherstellung testen |
| `restore.bat` | Backup auswählen und wiederherstellen (vorher automatisches Sicherheits-Backup) |
| `logs.bat` | Protokolle anzeigen |

### Alternative: Einzelplatz-Version ohne Docker

Für einen einzelnen Laptop gibt es zusätzlich **„Sectron Lohn“** als eine Datei zum Herunterladen, die mit
Microsoft Edge oder Google Chrome geöffnet wird (Daten nur in einem selbst gewählten Ordner auf dem Rechner,
gleiche Berechnung und gleiches PDF, dazu digitale Personalakte, Import aus CSV/Excel/PDF/Scan, Export,
Papierkorb und Sicherung, aber ohne Benutzerverwaltung und SEPA). Details und
Unterschiede: [artifact/README.md](artifact/README.md)

## Funktionsumfang

- **Mehrbenutzer & Rechte:** eigene Konten, Rollen *Administrator, Lohnbuchhaltung, Personalverwaltung,
  Lesender Zugriff*, individuelle Rechte, Einladungs-/Passwort-Links, Sperren, aktive Sitzungen verwalten.
  Alle Rechte werden **serverseitig** geprüft (auch für PDF-/Export-URLs).
- **Übersicht:** offene Daten und Aufgaben (Fehler, Warnungen, Hinweise) mit direktem Sprung zum Datensatz, Kennzahlen
  des Monats, letzte Aktivitäten. **Zentrale Suche** über Personen, Kassen, Dokumente und Abrechnungen.
- **Firma:** Stammdaten, Logo, Bankverbindung, U1-Teilnahme. Abgeschlossene Abrechnungen behalten die damaligen Firmendaten.
- **Digitale Personalakte:** Stammdaten, Vertrag, Vergütung, Steuer, Sozialversicherung, Krankenkasse, Bank, Dokumente,
  Urlaub, Abrechnungen und Änderungsverlauf an einer Stelle; Änderungen mit „gültig ab“; Anzeige fehlender Angaben;
  mehrere Mitarbeiter gemeinsam ändern.
- **Datenimport:** Mitarbeiter und Krankenkassen aus CSV, Excel, JSON, PDF, Scan oder Foto (lokale Texterkennung), Vorschau mit
  Entscheidung je Angabe, Erkennung vorhandener Personen, Historie mit Rücknahme.
- **Dokumente:** automatische Zuordnung zur Personalakte, Ablage „Noch nicht zugeordnet“.
- **Datenexport:** Excel, CSV und PDF mit Auswahl von Daten, Mitarbeitern, Zeitraum und Spalten; vollständiger Systemexport.
- **Löschen & Papierkorb:** mit zwei Klicks löschen, vollständig wiederherstellen oder endgültig entfernen; abgeschlossene
  Abrechnungen bleiben. Zurücksetzen und verschlüsseltes Aufbewahrungsarchiv für Administratoren.
- **Monatsabrechnung:** alle Mitarbeiter eines Monats in einer Tabelle – Stunden eintragen, gemeinsam berechnen,
  prüfen und abschließen; wiederkehrende Lohnarten aus dem Vormonat übernehmen; **SEPA-Überweisungsdatei**
  (pain.001, Kategorie Lohn/Gehalt) für das Online-Banking.
- **Abrechnungsassistent (8 Schritte)** für Einzelfälle: Mitarbeiter → Monat → Stammdaten → Arbeitszeit →
  Zuschläge/Lohnarten → Berechnen → Prüfen → Abschließen & PDF.
- **Berechnung:** Lohnsteuer/Soli/Kirchensteuer nach amtlichem PAP (2025, 2026), KV/PV/RV/AV mit BBG,
  Minijob, Midijob, kurzfristige Beschäftigung, privat Versicherte (AG-Zuschuss), Einmalzahlungen inkl.
  Märzklausel, steuerfreie SFN-Zuschläge, Teilmonate, Sachbezüge, Pauschalierung, Umlagen, Arbeitgeberkosten,
  Jahreswerte. Nachvollziehbarer Rechenweg in der Oberfläche.
- **PDF:** „Abrechnung der Brutto-Netto-Bezüge“ – DIN A4, eine Seite, neutral schwarz/weiß im klassischen
  Raster: Kopfdaten (Pers.-Nr., Abteilung, Kostenstelle, SV-Nummer, Steuer-ID, Kasse, St.Kl./Kinder, KV-Satz,
  PV-Zuschlag, Übergangsbereich, MFB, Freibetrag/Hinzurechnung), SV-/Steuertage monatlich/kumuliert mit
  Beitragsgruppen, Urlaub, Anschrift für Fensterkuvert (DIN 5008), Lohnarten mit St/SV/GB-Kennzeichen,
  Steuer/SV mit Jahressummen (Σ), Nettoentgelt, aufgelaufene Jahreswerte, Netto-Be-/Abzüge, Bankverbindung,
  Auszahlungsbetrag, Entgeltbescheinigung nach § 108 GewO. **Texte, Schrift, Farben und Bereiche sind anpassbar**
  (PDF-Vorlage mit Live-Vorschau).
- **Oberfläche:** Sectron-Logo und Markenfarben (Navy/Orange), bedienbar auf Smartphone (iOS/Android), Tablet,
  Laptop, PC, großen Monitoren und Fernsehern; als Web-App auf dem Startbildschirm installierbar.
- **Archiv:** Suche nach Mitarbeiter, Personalnummer, Monat, Jahr, Status. Status *Entwurf, Berechnet, Geprüft,
  Abgeschlossen, Korrigiert*. Korrekturen als neue Version; Original bleibt unverändert (inkl. PDF-Prüfsumme).
- **Urlaub:** Anspruch, Resturlaub Vorjahr, genommen, verbleibend, Historie; Vorbelegung im Assistenten.
- **Auswertungen:** Lohnjournal je Monat, Beiträge je Krankenkasse, Jahreswerte je Mitarbeiter, CSV-Export,
  Lohnkonto je Mitarbeiter (PDF), Datenauskunft nach Art. 15 DSGVO (JSON).
- **Sicherheit:** Argon2id, Zwei-Faktor-Anmeldung (Authenticator-App, je Rolle verpflichtend schaltbar),
  serverseitige Sitzungen, Sperre nach Fehlversuchen, Inaktivitäts-Abmeldung,
  AES-256-GCM-Verschlüsselung von IBAN/Steuer-ID/SV-Nummer/Dokumenten, Audit-Protokoll, Sicherheits-Header.
- **Backups:** täglich automatisch, verschlüsselt, getrennt gespeichert, wöchentlicher Wiederherstellungstest,
  Wiederherstellung per Skript. Zusätzlich **Sicherungspaket** als eine Datei zum Aufbewahren oder Umziehen.

## Dokumentation

| Dokument | Inhalt |
|---|---|
| [docs/INSTALLATION_WINDOWS.md](docs/INSTALLATION_WINDOWS.md) | Lokale Installation unter Windows Schritt für Schritt |
| [docs/BEDIENUNG.md](docs/BEDIENUNG.md) | Bedienung: Ersteinrichtung und monatlicher Ablauf |
| [docs/BERECHNUNG.md](docs/BERECHNUNG.md) | Berechnungsengine: Grundlagen, Validierung, **nicht unterstützte Fälle** |
| [docs/SERVER_UMZUG.md](docs/SERVER_UMZUG.md) | Umzug auf einen VPS mit Domain und HTTPS, Updates, Monitoring |
| [docs/BACKUP.md](docs/BACKUP.md) | Backup-Strategie, Wiederherstellung, Prüfung |
| [docs/DATENSCHUTZ_SICHERHEIT.md](docs/DATENSCHUTZ_SICHERHEIT.md) | Datenschutz- und Sicherheitskonzept, Lösch-/Aufbewahrungskonzept |
| [docs/ARCHITEKTUR.md](docs/ARCHITEKTUR.md) | Aufbau, Datenmodell, Module, Erweiterung |
| [docs/TECHNOLOGIEN.md](docs/TECHNOLOGIEN.md) | Verwendete Technologien und Versionen |
| [docs/TESTS.md](docs/TESTS.md) | Automatisierte Tests und dokumentierte Testläufe |
| [artifact/README.md](artifact/README.md) | Einzelplatz-Version ohne Docker (Claude-Artefakt): Herunterladen, Datenablage, Import/Export, Papierkorb, PDF-Vorlage, Umfang |
| [CLAUDE.md](CLAUDE.md) | Hinweise für die Weiterentwicklung mit Claude Code |

## Entwicklung ohne Docker (optional)

Voraussetzungen: Node.js ≥ 22.13, PostgreSQL ≥ 16. Für die Texterkennung eingescannter PDFs zusätzlich
`poppler-utils` und `tesseract-ocr` mit deutschem Sprachpaket (im Docker-Image enthalten).

```bash
npm install                      # installiert Abhängigkeiten und erzeugt den Prisma-Client
cp .env.example .env             # DATABASE_URL und Schlüssel eintragen (openssl rand -base64 32)
npx prisma migrate deploy        # Datenbankschema anlegen
npm run db:seed                  # Rollen, Lohnarten, Jahresparameter, erster Admin
npm run dev                      # http://localhost:3000
```

Weitere Befehle:

| Befehl | Zweck |
|---|---|
| `npm test` | alle Tests (Unit + Integration; Integration benötigt PostgreSQL, legt `<db>_test` an) |
| `npm run test:unit` | nur Unit-Tests (ohne Datenbank) |
| `npm run typecheck` / `npm run lint` | Typprüfung / Linting |
| `npm run db:migrate -- --name <name>` | neue Migration nach Schemaänderung |
| `npm run pap:generate` | Lohnsteuer-Code aus BMF-XML neu erzeugen |
| `npm run pap:fetch-testcases` | amtliche Prüffälle vom BMF abrufen |
| `npm run backup` / `backup:verify` / `backup:restore` | Backups per Kommandozeile |
| `npm run admin:create -- <user> <mail> <pass>` | Notfall-Administrator anlegen/zurücksetzen |

## Projektstruktur

```
prisma/               Datenbankschema, Migrationen, Seed (Grunddaten, optionale Demodaten)
scripts/              Backup/Restore/Verify, PAP-Generator, Windows- und Server-Skripte
src/app/              Next.js App Router: Seiten, Server Actions, API-Routen
src/components/       UI-Komponenten (shadcn/ui-Stil)
src/lib/payroll/      Berechnungsengine (rein funktional, ohne DB): PAP, Parameter, SV, Engine
src/lib/records/      Personalakte, Import, Export, Papierkorb, Urlaub (rein funktional, auch für die Einzelplatz-Version)
src/lib/import/       Erkennung von Mitarbeiter- und Krankenkassendaten in Tabellen und Dokumenten
src/lib/pdf/          PDF-Lohnabrechnung und -Vorlage, PDF-Auslesen und Texterkennung
src/lib/auth/         Rechte, Sitzungen, Passwörter, Rate Limiting
src/server/records/   Laden und Speichern der Akten, Rechte je Bereich
src/server/services/  Geschäftslogik mit Datenbankzugriff (Mitarbeiter, Abrechnung, Urlaub …)
src/server/backup/    Verschlüsselte Backups
tests/                Unit- und Integrationstests, Browser-Abläufe (e2e), amtliche BMF-Prüffälle
docker/, Dockerfile, docker-compose*.yml   Deployment
```
