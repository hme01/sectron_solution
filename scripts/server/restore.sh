#!/usr/bin/env bash
# Wiederherstellung auf dem Server (ersetzt die aktuelle Datenbank!)
# Aufruf:  bash scripts/server/restore.sh backups/lohn_....dump.enc
set -euo pipefail
cd "$(dirname "$0")/../.."
COMPOSE="docker compose -f docker-compose.yml -f docker-compose.prod.yml"
FILE="${1:?Bitte Backup-Datei angeben (backups/....dump.enc)}"
NAME="$(basename "$FILE")"
[ -f "backups/$NAME" ] || { echo "backups/$NAME nicht gefunden (Datei muss im Ordner backups liegen)"; exit 1; }
read -rp "Aktuelle Datenbank durch $NAME ersetzen? (JA eingeben) " OK
[ "$OK" = "JA" ] || { echo "Abgebrochen."; exit 0; }
$COMPOSE stop app backup
$COMPOSE up -d db
$COMPOSE run --rm --no-deps -T app npx tsx scripts/restore.ts "/app/backups/$NAME" --yes
$COMPOSE up -d
echo "✔ Wiederherstellung abgeschlossen."
