#!/usr/bin/env bash
# BEISPIEL: Backups zusätzlich auf ein externes Ziel kopieren (getrennte Aufbewahrung).
# Per Cron auf dem Server einrichten, z. B. täglich 03:30:
#   30 3 * * * /opt/lohn/scripts/server/backup-offsite.example.sh >> /var/log/lohn-offsite.log 2>&1
# Die Dateien sind bereits AES-256-verschlüsselt; der Schlüssel liegt NICHT im Backup.
set -euo pipefail
cd "$(dirname "$0")/../.."
# Variante A: rsync auf einen anderen Server / NAS (SSH-Schlüssel erforderlich)
# rsync -av --ignore-existing backups/ backup-user@nas.example.de:/volume1/lohn-backups/
# Variante B: rclone zu einem Cloud-Speicher (vorher "rclone config" ausführen)
# rclone copy backups/ remote:lohn-backups --ignore-existing
echo "Bitte Variante A oder B aktivieren (Kommentarzeichen entfernen)."
