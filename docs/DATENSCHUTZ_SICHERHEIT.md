# Datenschutz- und Sicherheitskonzept

Diese Software verarbeitet besonders schutzwürdige personenbezogene Daten (Art. 4, 32 DSGVO):
Gehälter, Steuer-Identifikationsnummern, Sozialversicherungsnummern, Bankverbindungen, Konfession.
Dieses Dokument beschreibt die umgesetzten technischen und organisatorischen Maßnahmen (TOM)
und dient als Grundlage für das Verzeichnis von Verarbeitungstätigkeiten.

## 1. Zugriffskontrolle und Berechtigungen

- Persönliche Benutzerkonten – keine Sammelzugänge. Rollen: Administrator, Lohnbuchhaltung,
  Personalverwaltung, Lesender Zugriff; zusätzlich individuelle Rechte je Benutzer (erlauben/entziehen).
- **Serverseitige Prüfung** in jeder Seite, jeder Server Action und jeder API-Route
  (`src/lib/auth/guard.ts`). Die Oberfläche blendet nur zusätzlich aus.
- Datenminimierung je Rolle: Abschnittsweise Freigabe (Vergütung, Bank, Steuer, SV). Ohne Recht werden
  geschützte Werte **gar nicht** an den Browser übertragen (auch nicht verborgen).
- PDF- und Exportdownloads prüfen `payroll.view`/`payroll.pdf` bzw. `data.export`; Zugriffe werden protokolliert.
- Getestet: `tests/integration/permissions.test.ts` (u. a. direkter URL-/API-Aufruf ohne Recht → 401/403).

## 2. Authentifizierung und Sitzungen

| Maßnahme | Umsetzung |
|---|---|
| Passwort-Hashes | Argon2id (m = 19 MiB, t = 2, p = 1, OWASP-Empfehlung) |
| Passwortrichtlinie | ≥ 12 Zeichen, Groß-/Kleinbuchstaben, Ziffer, nicht Benutzername/E-Mail; Erstpasswort muss geändert werden |
| Brute-Force-Schutz | Sperre nach 5 Fehlversuchen für 15 Min. (konfigurierbar), zusätzlich IP-basiertes Limit; einheitliche Fehlermeldung (keine Benutzer-Enumeration), konstante Prüfzeit |
| Sitzungen | serverseitig gespeichert; Cookie enthält 256-Bit-Zufallstoken, DB nur SHA-256-Hash; `HttpOnly`, `SameSite=Strict`, `Secure` im Serverbetrieb |
| Ablauf | Abmeldung nach Inaktivität (Standard 30 Min., konfigurierbar) und nach max. 12 h; Rollenwechsel/Sperre/Passwortänderung beenden Sitzungen |
| Zwei-Faktor-Anmeldung | TOTP nach RFC 6238 (Authenticator-App), Geheimnis verschlüsselt gespeichert, Schutz vor Wiederverwendung eines Codes, max. 5 Versuche je Anmeldung, 10 Wiederherstellungscodes (nur Hash gespeichert); je Rolle verpflichtend schaltbar (empfohlen: Administrator, Lohnbuchhaltung); Zurücksetzen durch Administrator wird protokolliert |
| Passwort-Zurücksetzung | einmalig nutzbare Links (Einladung 72 h, Zurücksetzen 2 h), Token nur als Hash gespeichert; Übermittlung durch den Administrator auf sicherem Weg (kein E-Mail-Versand integriert) |
| Sitzungsverwaltung | Administrator sieht aktive Sitzungen (Zeit, IP, Browser) und kann sie beenden |

## 3. Schutz gegen typische Angriffe

| Angriff | Schutz |
|---|---|
| CSRF | Server Actions nur per POST mit Origin-Prüfung durch Next.js; `SameSite=Strict`-Cookies; GET-Routen sind lesend |
| XSS | React-Escaping, keine `dangerouslySetInnerHTML`; Content-Security-Policy (`default-src 'self'`, `frame-ancestors 'none'`, `object-src 'none'`) |
| SQL-Injection | ausschließlich Prisma (parametrisiert); Roh-SQL nur als Tagged Template (`SELECT 1`) bzw. mit festen Tabellennamen in Backups |
| Clickjacking | `X-Frame-Options: DENY`, `frame-ancestors 'none'` |
| Datei-Uploads | Logo (PNG/JPEG, ≤ 1 MB, Prüfung der Dateisignatur); Datenimport: CSV/PDF (PDF ≤ 10 MB und 10 Seiten, Prüfung der Signatur), nur mit Recht `data.import` |
| Pfadmanipulation | Backup-Downloads nur mit validiertem Dateinamen |
| Transport | HTTPS mit HSTS über Caddy (Let's Encrypt); lokal nur `localhost` |

## 4. Verschlüsselung

**Ruhende Daten (zusätzlich zur Festplattenverschlüsselung):** AES-256-GCM mit `FIELD_ENCRYPTION_KEY`
(`src/lib/crypto.ts`, Format `v1.<iv>.<tag>.<chiffrat>`).

| Feld/Daten | verschlüsselt? | Begründung |
|---|---|---|
| IBAN (Mitarbeiter, Firma) | ja | Finanzdaten, Missbrauchsrisiko (Lastschriftbetrug) |
| Steuer-ID | ja | lebenslange eindeutige Kennung, Identitätsdiebstahl |
| SV-Nummer | ja | lebenslange Kennung, enthält Geburtsdatum |
| Importdateien und offene Import-Vorschauen | ja | enthalten Personalstammdaten |
| PDF-Lohnabrechnungen, Logos | ja (gesamtes Dokument) | enthalten alle obigen Daten |
| Momentaufnahmen in Abrechnungen | IBAN/Steuer-ID/SV-Nr. bleiben verschlüsselt | – |
| Gehälter, Beträge | nein | werden für Berechnung, Summen und Suche benötigt; Schutz über Rechte + Festplattenverschlüsselung |
| Aufbewahrungsarchiv (Download) | ZIP, AES-256 mit eigenem Passwort; Dateinamen (mit Namen) bleiben sichtbar | für die Aufbewahrung außerhalb des Programms |
| Name, Anschrift, Geburtsdatum | nein | Suche/Sortierung; Schutz über Rechte + Festplattenverschlüsselung |
| Konfession | nein (nur Kürzel für Kirchensteuer) | Art. 9 DSGVO: Zugriff nur mit Steuerdatenrecht |

**Backups:** AES-256-GCM mit separatem `BACKUP_ENCRYPTION_KEY`.
**Empfehlung:** BitLocker (Windows) bzw. verschlüsselte Volumes beim VPS-Anbieter.
**Schlüsselrotation:** derzeit manuell (Daten mit neuem Präfix `v2` neu verschlüsseln) – als Erweiterung vorgesehen.

## 5. Geheimnisse und Protokollierung

- Alle Geheimnisse ausschließlich in `.env` (nicht in Git, nicht im Image; `.gitignore`/`.dockerignore`).
  `start.bat` bzw. `generate-env.sh` erzeugen zufällige Werte; keine Zugangsdaten im Quellcode.
- Logs: strukturiertes JSON; Schlüssel wie `password`, `token`, `iban`, `steuer`, `gehalt` werden automatisch geschwärzt
  (`src/lib/logger.ts`, getestet). Fehlermeldungen an den Browser enthalten keine internen Details.
- **Audit-Protokoll** (`AuditLog`): Anmeldungen, Benutzer-/Rechteänderungen, Stammdatenänderungen (Feldvergleich),
  Abrechnungsschritte, PDF-Abrufe, Exporte, Backups. Sensible Werte werden als „geändert“ maskiert.

## 6. Integrität und Nachvollziehbarkeit

- Abgeschlossene Abrechnungen sind unveränderlich; Korrekturen als neue Version, Original bleibt inkl. PDF erhalten.
- PDF-Prüfsumme (SHA-256) wird gespeichert und beim Abruf geprüft.
- Momentaufnahme von Firmen-, Stamm- und Parameterdaten je Abrechnung.
- Optimistische Sperre verhindert, dass gleichzeitige Bearbeitungen sich unbemerkt überschreiben.

## 7. Lösch- und Aufbewahrungskonzept

| Datenkategorie | Aufbewahrung | Rechtsgrundlage (Auszug) |
|---|---|---|
| Lohnkonto, Abrechnungen, Lohnsteuerunterlagen | bis Ende des 6. Kalenderjahres nach der letzten Eintragung | § 41 Abs. 1 S. 9 EStG |
| Buchungsbelege / Lohnbuchhaltung als Belege | 8 bzw. 10 Jahre | § 147 AO, § 257 HGB |
| Entgeltunterlagen Sozialversicherung | bis Ablauf des auf die letzte Betriebsprüfung folgenden Kalenderjahres | § 28f SGB IV |

Umsetzung (konservativ): Personalakten werden **10 volle Kalenderjahre** nach dem Jahr des Austritts bzw. der
letzten Abrechnung aufbewahrt (`RETENTION_YEARS`). Danach listet *Einstellungen → Datenlöschung & Aufbewahrung*
die Akten; ein Administrator kann sie endgültig löschen (inkl. Abrechnungen und PDFs; protokolliert).
Vorher: Archivieren (Status „Archiviert“) – die Daten bleiben vollständig erhalten.

- **Löschen in zwei Stufen:** Gelöschtes kommt in den Papierkorb (Recht „Datensätze löschen …“) und ist wiederherstellbar.
  Erst „Endgültig löschen“ (Recht „Papierkorb endgültig leeren“) entfernt Zeilen, Dateien, Verlauf und Importzeilen aus der
  Datenbank. Der Papierkorb wird nicht automatisch geleert – für Löschersuchen daher auch dort löschen.
- **Abgeschlossene Abrechnungen** bleiben beim Löschen einer Person immer im Archiv, mit Momentaufnahme und PDF; von der
  Person bleibt nur, was dafür nötig ist. Entfernen lassen sie sich ausschließlich über die Bereinigung unten.
- **Vorzeitige Bereinigung** aufbewahrungspflichtiger Akten nur nach Export eines Aufbewahrungsarchivs (höchstens
  24 Stunden alt, danach keine Änderung), ausdrücklicher Erklärung, Bestätigungstext und Passwort. Die
  Aufbewahrungspflicht geht damit auf das Archiv über; ob das im Einzelfall genügt (z. B. Lesbarkeit und
  Unveränderbarkeit nach GoBD), sollte mit der Steuerberatung abgestimmt werden.
- **Beim Löschen einer Person** werden Stamm-, Steuer-, SV- und Bankdaten, Abrechnungen, Dokumente, Importdateien
  und offene Vorschauen entfernt; Protokoll- und Historieneinträge werden inhaltsleer, ebenso Dateinamen, die
  den Nachnamen nennen. Freitexte, die Benutzer an anderer Stelle selbst eingetragen haben, werden nicht durchsucht.
- **Krankenkasse löschen:** abgeschlossene Abrechnungen behalten Kassenname und Sätze in ihrer Momentaufnahme.
- **Komplett zurücksetzen:** siehe [BEDIENUNG.md](BEDIENUNG.md#daten-löschen); danach verbleibt ein einziger
  Protokolleintrag über den Vorgang.
- Benutzerkonten mit Beteiligung an Abrechnungen werden **gesperrt statt gelöscht** (Nachvollziehbarkeit).
- **Heruntergeladene Dateien** (Exporte, Sicherungspakete, PDFs) unterliegen nicht der Löschung im Programm. Sicherungspakete
  mit Passwort speichern (AES-256); ohne Passwort enthalten sie alle Personaldaten im Klartext.
- Backups enthalten gelöschte Daten bis zu ihrer Rotation (max. `BACKUP_KEEP` Tage) – im Verzeichnis von
  Verarbeitungstätigkeiten dokumentieren.
- Anmeldeversuche werden nach 30 Tagen, abgelaufene Sitzungen nach 7 Tagen entfernt.

## 8. Organisatorische Empfehlungen

- Auftragsverarbeitungsvertrag mit dem VPS-Anbieter; Serverstandort EU.
- Rollen restriktiv vergeben; Rechte halbjährlich prüfen (Benutzerverwaltung, Audit-Protokoll).
- Zwei-Personen-Prinzip: Prüfen und Abschließen durch unterschiedliche Personen (organisatorisch; technisch über Rechte steuerbar).
- Schlüssel (`.env`) getrennt und zugriffsgeschützt aufbewahren; Notfallzugang dokumentieren (`npm run admin:create`).
- Regelmäßige Updates (`deploy.sh`), Betriebssystem-Sicherheitsupdates (unattended-upgrades).

## 9. Bekannte Grenzen / Ausbaumöglichkeiten

- Kein E-Mail-Versand (Einladungs-/Reset-Links werden angezeigt und müssen sicher übermittelt werden).
- Der Datenimport arbeitet vollständig auf dem eigenen Rechner/Server (Texterkennung mit Tesseract); es werden
  keine Dokumente an Dienste Dritter übertragen. Die Texterkennung verwendet kurzzeitig eine unverschlüsselte
  Kopie im temporären Verzeichnis des Containers, die danach gelöscht wird.
- CSP erlaubt `'unsafe-inline'` für Skripte (Next.js-Hydration); Erweiterung: Nonce-basierte CSP.
- Keine automatische Schlüsselrotation.
- Auskunftsersuchen (Art. 15 DSGVO) und Datenübertragbarkeit (Art. 20): strukturierter JSON-Export je Person
  (Personalakte → „Datenauskunft“, nur Administratoren, protokolliert) zusätzlich zu den PDF-Abrechnungen.
- SEPA-Dateien enthalten IBAN und Beträge im Klartext (für die Bank erforderlich) – nach dem Upload ins
  Online-Banking löschen und nicht per E-Mail versenden.
