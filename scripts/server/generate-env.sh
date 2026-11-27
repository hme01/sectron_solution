#!/usr/bin/env bash
# Erzeugt die .env für den Serverbetrieb mit eigenen, sicheren Schlüsseln.
# Aufruf im Projektverzeichnis:  bash scripts/server/generate-env.sh
set -euo pipefail
cd "$(dirname "$0")/../.."
if [ -f .env ]; then echo ".env existiert bereits – Abbruch (nichts überschrieben)."; exit 1; fi
read -rp "Domain (z. B. lohn.meinefirma.de): " DOMAIN
read -rp "E-Mail für Let's-Encrypt-Benachrichtigungen: " ACME_EMAIL
read -rp "Benutzername des ersten Administrators [admin]: " ADMIN_USER
ADMIN_USER=${ADMIN_USER:-admin}
read -rp "E-Mail des ersten Administrators: " ADMIN_EMAIL
DB_PW=$(openssl rand -hex 24)
ADMIN_PW="Start$(openssl rand -hex 5)Lohn7"
sed -e "s|^POSTGRES_PASSWORD=.*|POSTGRES_PASSWORD=${DB_PW}|" \
    -e "s|^DATABASE_URL=.*|DATABASE_URL=postgresql://lohn:${DB_PW}@localhost:5432/lohn|" \
    -e "s|^FIELD_ENCRYPTION_KEY=.*|FIELD_ENCRYPTION_KEY=$(openssl rand -base64 32)|" \
    -e "s|^BACKUP_ENCRYPTION_KEY=.*|BACKUP_ENCRYPTION_KEY=$(openssl rand -base64 32)|" \
    -e "s|^INITIAL_ADMIN_USERNAME=.*|INITIAL_ADMIN_USERNAME=${ADMIN_USER}|" \
    -e "s|^INITIAL_ADMIN_EMAIL=.*|INITIAL_ADMIN_EMAIL=${ADMIN_EMAIL}|" \
    -e "s|^INITIAL_ADMIN_PASSWORD=.*|INITIAL_ADMIN_PASSWORD=${ADMIN_PW}|" \
    -e "s|^APP_URL=.*|APP_URL=https://${DOMAIN}|" \
    -e "s|^COOKIE_SECURE=.*|COOKIE_SECURE=true|" \
    -e "s|^# DOMAIN=.*|DOMAIN=${DOMAIN}|" \
    -e "s|^# ACME_EMAIL=.*|ACME_EMAIL=${ACME_EMAIL}|" \
    .env.example > .env
chmod 600 .env
mkdir -p backups && chown 1000:1000 backups 2>/dev/null || true
echo
echo "✔ .env erstellt (Rechte 600)."
echo "  Erste Anmeldung: ${ADMIN_USER} / ${ADMIN_PW}  (muss geändert werden)"
echo "  WICHTIG: FIELD_ENCRYPTION_KEY und BACKUP_ENCRYPTION_KEY sicher außerhalb des Servers aufbewahren!"
