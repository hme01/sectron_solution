#!/bin/sh
# Startskript des Containers
#   web               – Migrationen einspielen, Grunddaten seeden, Webanwendung starten
#   backup-scheduler  – automatischer Backup-Dienst
#   <befehl>          – beliebigen Befehl ausführen (z. B. Skripte)
set -e
case "$1" in
  web)
    echo "[start] Datenbankmigrationen werden eingespielt ..."
    npx prisma migrate deploy
    echo "[start] Grunddaten werden geprüft ..."
    npx tsx prisma/seed.ts
    echo "[start] Webanwendung startet auf Port ${PORT:-3000}"
    exec npx next start -H 0.0.0.0 -p "${PORT:-3000}"
    ;;
  backup-scheduler)
    exec npx tsx scripts/backup-scheduler.ts
    ;;
  *)
    exec "$@"
    ;;
esac
