# Lohnabrechnung stoppen (Daten bleiben erhalten)
. "$PSScriptRoot\common.ps1"
Assert-Docker
Write-Step "Container werden gestoppt"
docker compose down
if ($LASTEXITCODE -eq 0) { Write-Ok "Gestoppt. Alle Daten bleiben in der Datenbank erhalten." }
