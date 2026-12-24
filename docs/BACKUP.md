# Backup-Strategie und Wiederherstellung

## Überblick

| Merkmal | Umsetzung |
|---|---|
| Inhalt | vollständige PostgreSQL-Datenbank (`pg_dump`, Custom-Format) – inkl. archivierter PDFs, Logos, Audit-Protokoll |
| Verschlüsselung | AES-256-GCM (authentifiziert) mit `BACKUP_ENCRYPTION_KEY`; Manipulation oder falscher Schlüssel werden erkannt |
| Speicherort | Ordner `backups/` auf dem Host (Bind-Mount) – **getrennt** vom Datenbank-Volume; optional zusätzlich `BACKUP_COPY_DIR` (z. B. NAS) |
| Häufigkeit | täglich automatisch (`BACKUP_TIME`, Standard 02:30) durch den Dienst `backup` – ist das letzte Backup beim Start des Dienstes älter als 24 Stunden (PC war aus), wird es nach 3 Minuten nachgeholt; zusätzlich manuell (Oberfläche *Datensicherung*, `backup.bat`) und automatisch vor jeder Wiederherstellung (`pre-restore`) und jedem Server-Update (`pre-update`) |
| Aufbewahrung | die neuesten `BACKUP_KEEP` Dateien (Standard 30); ältere werden entfernt. Für Monats-/Jahresstände Dateien zusätzlich extern archivieren |
| Prüfung | Wiederherstellungstest in eine temporäre Datenbank mit Abgleich der Zeilenzahlen je Tabelle und der SHA-256-Prüfsumme – sonntags automatisch, jederzeit über Oberfläche/`backup.bat` |
| Manifest | zu jeder Datei eine `.json` mit Zeitpunkt, Größe, SHA-256, Zeilenzahlen und Prüfergebnis |

Dateiformat: `LOHNBAK1` | IV (12 Byte) | Chiffrat | GCM-Tag (16 Byte). Implementierung: `src/server/backup/backup.ts`
(eine Implementierung für Oberfläche und Skripte).

## Sicherungspaket (zusätzlich)

*Datensicherung → Sicherungspaket herunterladen* erzeugt eine einzelne Datei mit Mitarbeitern, Abrechnungen samt PDFs,
Dokumenten, Importen, Firmendaten und PDF-Vorlage. Sie braucht **keinen Schlüssel aus der `.env`** und eignet sich deshalb für den Umzug oder als
Kopie außer Haus – dann unbedingt mit Passwort. Beim Einspielen wird nur ergänzt, was fehlt.

| | Backup | Sicherungspaket |
|---|---|---|
| Zweck | kompletter Stand, auch Benutzer, Rechte, Protokoll | Daten übertragen oder einzelne Akten zurückholen |
| Wiederherstellen | ersetzt die Datenbank | ergänzt die vorhandenen Daten |
| Schlüssel | aus `.env` | eigenes Passwort |

Das Paket ersetzt die täglichen Backups nicht.

## Die Schlüssel – das Wichtigste

- `BACKUP_ENCRYPTION_KEY` entschlüsselt die Backups, `FIELD_ENCRYPTION_KEY` die verschlüsselten Felder **in** der Datenbank.
- Beide stehen nur in `.env` – **nicht** im Backup. Ohne sie ist ein Backup wertlos.
- Bewahren Sie eine Kopie der `.env` (oder beider Schlüssel) getrennt auf: Passwort-Manager, verschlüsselter USB-Stick im Tresor.

## 3-2-1-Empfehlung

- **3** Kopien: Live-Datenbank, `backups/` auf dem Rechner/Server, externe Kopie
- **2** verschiedene Medien: z. B. Server-Festplatte und NAS/Cloud eines anderen Anbieters
- **1** Kopie außer Haus: `scripts/server/backup-offsite.example.sh` (rsync/rclone) oder regelmäßig manuell auf externen Datenträger

## Wiederherstellen

**Windows:** `restore.bat` → Backup wählen → `JA`.
**Server:** `bash scripts/server/restore.sh backups/<datei>.dump.enc`.
**Manuell:** `npm run backup:restore -- backups/<datei>.dump.enc --yes`

Ablauf: Anwendung stoppen → Sicherheits-Backup des aktuellen Stands → `pg_restore --clean --single-transaction`
→ Anwendung starten. Schlägt die Wiederherstellung fehl, bleibt die Datenbank dank Transaktion unverändert.

Backup mit anderem Schlüssel (z. B. Serverumzug): Umgebungsvariable `RESTORE_BACKUP_KEY` setzen (siehe SERVER_UMZUG.md).

## Prüfen der Wiederherstellbarkeit (empfohlen monatlich zusätzlich manuell)

1. Oberfläche *Datensicherung* → „Testen“ beim neuesten Backup, oder `backup.bat` (erstellt und testet).
2. Ergebnis „erfolgreich“ mit Tabellen-/Datensatzzahl wird im Manifest und im Audit-Protokoll gespeichert.
3. Halbjährlich: vollständige Wiederherstellung auf einem Testrechner (zweite lokale Installation) durchspielen.

## Automatisierte Tests

`tests/integration/backup.test.ts` prüft: Verschlüsselung (kein Klartext in der Datei), Wiederherstellungstest,
Wiederherstellung in eine separate Datenbank, Erkennung falscher Schlüssel, Aufbewahrung, Schutz vor Pfadmanipulation.
