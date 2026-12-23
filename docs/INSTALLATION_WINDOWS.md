# Installation unter Windows (lokaler Betrieb)

Ziel: Die Lohnabrechnung läuft auf Ihrem PC unter <http://localhost:3000> – mit eigener
PostgreSQL-Datenbank, automatischen Backups und denselben Containern wie später auf dem Server.

## 1. Voraussetzungen

| Komponente | Hinweis |
|---|---|
| Windows 10 (22H2) oder Windows 11, 64 Bit | mind. 8 GB RAM empfohlen |
| **Docker Desktop** | <https://www.docker.com/products/docker-desktop/> – bei der Installation „WSL 2“ verwenden |
| Optional: Git | <https://git-scm.com/download/win> – nur zum Aktualisieren per `git pull` |
| BitLocker (empfohlen) | Laufwerksverschlüsselung schützt Datenbank und Backups zusätzlich |

Nach der Installation von Docker Desktop einmal neu anmelden/neu starten und Docker Desktop öffnen,
bis unten links „Engine running“ angezeigt wird.

## 2. Projekt ablegen

Projektordner z. B. nach `C:\Lohnabrechnung` kopieren (oder `git clone <Repository-URL> C:\Lohnabrechnung`).
Der Pfad sollte keine Sonderzeichen enthalten und nicht in einem synchronisierten Cloud-Ordner (OneDrive) liegen.

## 3. Starten

1. `start.bat` doppelklicken.
2. Beim **ersten Start**:
   - wird `.env` aus `.env.example` erzeugt – mit zufälligem Datenbankpasswort, zwei 256-Bit-Schlüsseln
     und einem Startpasswort für den Administrator,
   - wird das Startpasswort im Fenster **gelb** angezeigt → notieren,
   - werden die Container gebaut (5–10 Minuten, Internetverbindung erforderlich).
3. Sobald die Anwendung bereit ist, öffnet sich der Browser mit <http://localhost:3000>.
4. Anmeldung mit Benutzer `admin` und dem Startpasswort → eigenes Passwort festlegen
   (mind. 12 Zeichen, Groß-/Kleinbuchstaben, Ziffer).

> **Sichern Sie die Datei `.env` sofort** (z. B. in einem Passwort-Manager oder verschlüsselt auf einem USB-Stick).
> `FIELD_ENCRYPTION_KEY` entschlüsselt IBAN, Steuer-ID, SV-Nummer und PDFs, `BACKUP_ENCRYPTION_KEY` die Backups.
> Gehen die Schlüssel verloren, sind diese Daten nicht wiederherstellbar.

## 4. Erste Einrichtung in der Anwendung

1. **Firma** – Firmendaten, Betriebsnummer, Steuernummer, Bankverbindung, Logo, U1-Teilnahme.
2. **Einstellungen → Krankenkassen** – genutzte Kassen mit Zusatzbeitrag und U1/U2-Sätzen anlegen
   (oder über *Datenimport* aus CSV/PDF).
3. **Einstellungen → Jahresparameter** – Hinweise zu prüfenden Werten lesen.
4. **Benutzer** – persönliche Zugänge für alle Mitarbeitenden der Lohnbuchhaltung/Personalabteilung anlegen.
5. **Mitarbeiter** – Personalakten anlegen.

Details zum monatlichen Ablauf: [BEDIENUNG.md](BEDIENUNG.md).

## 5. Täglicher Betrieb

| Aktion | Vorgehen |
|---|---|
| Starten | `start.bat` (schnell, da Image bereits gebaut) |
| Stoppen | `stop.bat` – Daten bleiben erhalten |
| Backup sofort | `backup.bat` (zusätzlich zum automatischen täglichen Backup um 02:30 Uhr; war der PC zu dieser Zeit aus, wird es nach dem nächsten Start nachgeholt) |
| Wiederherstellen | `restore.bat` → Backup auswählen → `JA` eingeben |
| Protokolle | `logs.bat` |
| Aktualisieren | neue Programmversion einspielen (z. B. `git pull`), dann `backup.bat` und `start.bat` – Migrationen laufen automatisch |

### Immer erreichbar (automatischer Start)

1. **Docker Desktop** → Zahnrad (Settings) → **General** → „Start Docker Desktop when you sign in to your computer“
   einschalten → *Apply*.
2. Die Lohnabrechnung einfach **laufen lassen** (nicht mit `stop.bat` beenden). Nach jedem Neustart und jeder
   Anmeldung am PC startet Docker Desktop, und die Lohnabrechnung ist nach etwa einer Minute wieder unter
   <http://localhost:3000> erreichbar (Neustartrichtlinie `unless-stopped`).
   `stop.bat` entfernt die Container – danach ist wieder `start.bat` nötig (Daten bleiben erhalten).
3. **Als App öffnen:** In Microsoft Edge <http://localhost:3000> aufrufen → Menü „…“ → *Apps* →
   *Diese Website als App installieren*. Die Lohnabrechnung erscheint dann mit eigenem Symbol im Startmenü
   und lässt sich an die Taskleiste anheften. Alternativ ein Lesezeichen anlegen.

Backups liegen in `C:\Lohnabrechnung\backups` (verschlüsselt). Kopieren Sie diese regelmäßig zusätzlich auf ein
externes Medium oder NAS.

### Aktualisieren ohne Git (ZIP-Datei)

Ihre Daten liegen nicht im Programmordner, sondern in der Docker-Datenbank (`lohn_db-data`), in `backups` und die
Schlüssel in `.env`. Beim Aktualisieren gilt deshalb:

1. Im alten Ordner `backup.bat` ausführen, danach `stop.bat`.
2. Alten Ordner umbenennen, z. B. `C:\Lohnabrechnung-alt`.
3. Neue ZIP-Datei entpacken und den Ordner `C:\Lohnabrechnung` nennen.
4. **`.env` und den Ordner `backups` aus dem alten in den neuen Ordner kopieren.** Ohne die alte `.env` passen
   Datenbankpasswort und Schlüssel nicht mehr, und verschlüsselte Daten wären nicht lesbar.
5. `start.bat` ausführen. Das Image wird neu gebaut (einige Minuten, Internet nötig), die Datenbank automatisch
   angepasst.

**Niemals** `docker compose down -v` verwenden – das löscht die Datenbank.

## 6. Fehlerbehebung

| Problem | Lösung |
|---|---|
| „Docker Desktop ist nicht gestartet“ | Docker Desktop öffnen, warten bis „Engine running“, erneut `start.bat` |
| „ports are not available … Port 3000“ bzw. „Zugriff auf einen Socket … unzulässig“ | Port belegt oder von Windows reserviert: in `.env` z. B. `APP_PORT=3100` setzen, `start.bat` erneut ausführen und `http://localhost:3100` öffnen |
| Gleiche Meldung mit Port 5432 (ältere Programmversion) | Ab dieser Version veröffentlicht die Datenbank keinen Port mehr – aktuelle Version verwenden. Nur für Datenbank-Werkzeuge: `docker-compose.db-port.yml` (siehe Datei) |
| Skript wird von Windows blockiert | Rechtsklick auf die `.bat` → Eigenschaften → „Zulassen“; die Skripte rufen PowerShell mit `-ExecutionPolicy Bypass` nur für sich selbst auf |
| Anwendung startet nicht | `logs.bat` öffnen; häufig: falsche/fehlende Werte in `.env` |
| Startpasswort vergessen | `docker compose exec app npx tsx scripts/create-admin.ts admin admin@firma.de NeuesPasswort2026!` (setzt Passwort zurück, Änderung bei Anmeldung erzwungen) |
| Alles zurücksetzen (Testdaten löschen) | In der Anwendung: *Einstellungen → Datenlöschung & Aufbewahrung → Alle Daten löschen* |

## 7. Entwicklung mit Claude Code

Für die Weiterentwicklung kann das Projekt zusätzlich ohne Docker gestartet werden (siehe README,
Abschnitt „Entwicklung ohne Docker“). Die Datei [CLAUDE.md](../CLAUDE.md) enthält die wichtigsten Konventionen.
