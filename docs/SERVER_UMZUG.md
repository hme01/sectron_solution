# Serverbetrieb und Umzug auf einen VPS

Die Anwendung läuft auf dem Server mit **denselben Containern** wie lokal. Zusätzlich übernimmt
**Caddy** als Reverse Proxy HTTPS mit automatisch erneuerten Let's-Encrypt-Zertifikaten
(`docker-compose.prod.yml`). Datenbank und Anwendung sind von außen nicht erreichbar.

```
Internet ──443/80──▶ Caddy (TLS, HSTS) ──▶ app:3000 (Next.js) ──▶ db:5432 (PostgreSQL, nur intern)
                                                    ▲
                                    backup (täglich, verschlüsselt) ──▶ ./backups ──▶ Offsite-Kopie
```

## 1. Server auswählen

| Punkt | Empfehlung |
|---|---|
| Standort | Rechenzentrum in der EU/Deutschland, **Auftragsverarbeitungsvertrag (AVV)** mit dem Hoster abschließen |
| Größe | 2 vCPU, 4 GB RAM, 40 GB SSD (für < 100 Mitarbeiter mehr als ausreichend) |
| System | Ubuntu Server 24.04 LTS (oder Debian 12) |
| Domain | z. B. `lohn.meinefirma.de` mit **A-Record** (und ggf. AAAA) auf die Server-IP |

## 2. Server vorbereiten (einmalig, als root bzw. mit sudo)

```bash
# System aktuell halten, automatische Sicherheitsupdates
apt update && apt -y upgrade
apt -y install unattended-upgrades ufw git
dpkg-reconfigure -plow unattended-upgrades

# Firewall: nur SSH, HTTP, HTTPS
ufw allow OpenSSH && ufw allow 80/tcp && ufw allow 443/tcp && ufw allow 443/udp && ufw enable

# Docker installieren (offizielles Skript)
curl -fsSL https://get.docker.com | sh

# Eigener Benutzer für den Betrieb
adduser --disabled-password lohn && usermod -aG docker lohn
```

SSH absichern: Anmeldung nur mit SSH-Schlüssel (`PasswordAuthentication no` in `/etc/ssh/sshd_config`).

## 3. Anwendung installieren

```bash
su - lohn
git clone <Repository-URL> /home/lohn/lohnabrechnung   # oder Dateien per scp kopieren
cd /home/lohn/lohnabrechnung
bash scripts/server/generate-env.sh      # erzeugt .env mit EIGENEN Schlüsseln, Domain, ACME-E-Mail
```

> Lokale und produktive Umgebung verwenden **getrennte Datenbanken und getrennte Zugangsdaten**
> (eigenes Datenbankpasswort, eigener Backup-Schlüssel, eigene Benutzerpasswörter).
> **Ausnahme beim Datenumzug:** siehe Abschnitt 5 – der `FIELD_ENCRYPTION_KEY` muss zu den Daten passen.

Starten:

```bash
docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d --build
docker compose -f docker-compose.yml -f docker-compose.prod.yml ps
```

Nach 1–2 Minuten ist die Anwendung unter `https://<Ihre-Domain>` erreichbar (Zertifikat wird automatisch bezogen).
Erste Anmeldung mit dem von `generate-env.sh` angezeigten Startpasswort.

Tipp: Alias anlegen: `echo "alias lohn='docker compose -f docker-compose.yml -f docker-compose.prod.yml'" >> ~/.bashrc`

## 4. Neu starten auf dem Server ODER mit lokalen Daten umziehen?

**Variante A – frischer Start (empfohlen, wenn lokal nur getestet wurde):** fertig nach Abschnitt 3.

**Variante B – lokale Daten übernehmen:** Abschnitt 5.

## 5. Datenumzug lokal → Server

1. **Lokal**: `backup.bat` ausführen → neueste Datei in `backups\lohn_…_manual.dump.enc`.
2. **Lokal** aus `.env` notieren: `FIELD_ENCRYPTION_KEY` und `BACKUP_ENCRYPTION_KEY`.
3. Backup verschlüsselt übertragen:
   `scp backups\lohn_…_manual.dump.enc lohn@server:/home/lohn/lohnabrechnung/backups/`
4. **Server** – in `.env` den `FIELD_ENCRYPTION_KEY` durch den **lokalen** Wert ersetzen
   (sonst sind IBAN, Steuer-ID, SV-Nummer und PDFs nicht lesbar). Datenbankpasswort und Backup-Schlüssel
   bleiben die **eigenen** Serverwerte.
5. **Server** – Datenbank starten und Backup mit dem lokalen Backup-Schlüssel einspielen:
   ```bash
   lohn up -d db
   lohn run --rm --no-deps -T -e RESTORE_BACKUP_KEY='<lokaler BACKUP_ENCRYPTION_KEY>' \
        app npx tsx scripts/restore.ts /app/backups/lohn_…_manual.dump.enc --yes --no-safety-backup
   lohn up -d
   ```
6. Anmelden, Stichproben prüfen (Mitarbeiter, Abrechnungen, PDF-Download).
7. Server-Backup erstellen und prüfen:
   `lohn exec -T app npx tsx scripts/backup.ts && lohn exec -T app npx tsx scripts/verify-backup.ts`
8. Alle Benutzer sollten ihre Passwörter ändern (Benutzerverwaltung → „Link zum Zurücksetzen“).
9. Lokale Kopien der Echtdaten nach erfolgreichem Umzug löschen bzw. sicher verwahren.

## 6. Backups auf dem Server

- Automatisch täglich um `BACKUP_TIME` (Container `backup`), sonntags mit Wiederherstellungstest.
- Aufbewahrung: `BACKUP_KEEP` Dateien (Standard 30).
- **Getrennte Aufbewahrung:** `scripts/server/backup-offsite.example.sh` als Vorlage für `rsync`/`rclone`
  per Cron auf ein NAS oder einen Cloud-Speicher eines anderen Anbieters. Die Dateien sind verschlüsselt;
  den `BACKUP_ENCRYPTION_KEY` getrennt (Passwort-Safe) aufbewahren.
- Wiederherstellung: `bash scripts/server/restore.sh backups/<datei>`.

Details: [BACKUP.md](BACKUP.md)

## 7. Updates und Migrationen

```bash
bash scripts/server/deploy.sh
```

Das Skript erstellt ein Backup (`pre-update`), holt den neuen Stand (`git pull`), baut das Image, startet
die Dienste neu (Datenbankmigrationen werden beim Start automatisch mit `prisma migrate deploy` eingespielt)
und prüft die Erreichbarkeit. Bei Problemen: letztes `pre-update`-Backup wiederherstellen und vorherigen
Git-Stand auschecken.

## 8. Monitoring und Fehlerprotokollierung

| Thema | Umsetzung |
|---|---|
| Automatische Neustarts | `restart: unless-stopped` für alle Dienste; Docker startet nach Server-Neustart automatisch |
| Health-Check | `GET /api/health` (prüft DB-Verbindung, keine sensiblen Daten); Docker-Healthcheck im Image |
| Externe Überwachung | z. B. Uptime Kuma (selbst gehostet) oder UptimeRobot auf `https://<domain>/api/health` mit E-Mail-Alarm |
| Fehlerprotokolle | strukturierte JSON-Logs (sensible Felder geschwärzt): `lohn logs --tail 200 app`; Rotation 5 × 10 MB je Dienst |
| Backup-Überwachung | Seite *Datensicherung* warnt, wenn das letzte Backup älter als 36 h ist; Logs des Containers `backup` |
| Speicherplatz | `df -h` regelmäßig prüfen; Docker-Altlasten: `docker image prune` |
| Zertifikate | Caddy erneuert automatisch; Logs: `lohn logs caddy` |

## 9. Alternative: nginx statt Caddy

Caddy wurde gewählt, weil es Zertifikate ohne zusätzliche Werkzeuge bezieht und erneuert. Wer nginx bevorzugt,
ersetzt den Dienst `caddy` durch nginx + certbot und leitet `https://<domain>` an `app:3000` weiter
(`proxy_set_header X-Forwarded-For $remote_addr; proxy_set_header Host $host;`).
