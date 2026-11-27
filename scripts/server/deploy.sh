#!/usr/bin/env bash
# Update/Deployment auf dem Server:
#   1. Backup des aktuellen Stands   2. Code aktualisieren   3. Image bauen
#   4. Neustart (Migrationen laufen automatisch beim Start)   5. Health-Check
# Aufruf:  bash scripts/server/deploy.sh [--no-pull]
set -euo pipefail
cd "$(dirname "$0")/../.."
COMPOSE="docker compose -f docker-compose.yml -f docker-compose.prod.yml"
if $COMPOSE ps --status running app >/dev/null 2>&1 && [ -n "$($COMPOSE ps -q app)" ]; then
  echo "==> Backup vor dem Update"
  $COMPOSE exec -T app npx tsx scripts/backup.ts --kind=pre-update
fi
if [ "${1:-}" != "--no-pull" ] && [ -d .git ]; then
  echo "==> Code aktualisieren"
  git pull --ff-only
fi
echo "==> Image bauen und Dienste neu starten"
$COMPOSE up -d --build
echo "==> Health-Check"
for i in $(seq 1 60); do
  if $COMPOSE exec -T app wget -qO- http://127.0.0.1:3000/api/health >/dev/null 2>&1; then
    echo "✔ Anwendung läuft."; $COMPOSE ps; exit 0
  fi
  sleep 3
done
echo "✖ Anwendung antwortet nicht – Logs: $COMPOSE logs --tail 200 app"; exit 1
