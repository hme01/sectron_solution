# Protokolle der Anwendung anzeigen (Beenden mit Strg+C)
. "$PSScriptRoot\common.ps1"
Assert-Docker
docker compose logs -f --tail 200 app backup
