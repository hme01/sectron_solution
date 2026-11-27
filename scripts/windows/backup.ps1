# Manuelles Backup erstellen und Wiederherstellung testen
. "$PSScriptRoot\common.ps1"
Assert-Docker
Write-Step "Verschlüsseltes Backup wird erstellt"
docker compose exec -T app npx tsx scripts/backup.ts --kind=manual
if ($LASTEXITCODE -ne 0) { Write-Err "Backup fehlgeschlagen (läuft die Anwendung? start.bat)"; exit 1 }
Write-Step "Wiederherstellung wird in einer Testdatenbank geprüft"
docker compose exec -T app npx tsx scripts/verify-backup.ts
if ($LASTEXITCODE -ne 0) { Write-Err "Backup-Prüfung fehlgeschlagen!"; exit 1 }
Write-Ok "Backups liegen im Ordner: $Root\backups"
Write-Warn "Tipp: Backups regelmäßig zusätzlich auf ein externes Medium kopieren."
