# Backup wiederherstellen (ersetzt die aktuelle Datenbank!)
param([string]$File)
. "$PSScriptRoot\common.ps1"
Assert-Docker

$files = Get-ChildItem -Path "backups" -Filter "*.dump.enc" -ErrorAction SilentlyContinue | Sort-Object LastWriteTime -Descending
if (-not $files) { Write-Err "Keine Backups im Ordner backups gefunden."; exit 1 }

if (-not $File) {
    Write-Host "Verfügbare Backups:"
    for ($i = 0; $i -lt [Math]::Min($files.Count, 20); $i++) { Write-Host ("  [{0}] {1}  ({2:N0} KB)" -f ($i + 1), $files[$i].Name, ($files[$i].Length / 1KB)) }
    $choice = Read-Host "Nummer des Backups"
    $idx = [int]$choice - 1
    if ($idx -lt 0 -or $idx -ge $files.Count) { Write-Err "Ungültige Auswahl."; exit 1 }
    $File = $files[$idx].Name
}
$File = Split-Path -Leaf $File
if (-not (Test-Path (Join-Path "backups" $File))) { Write-Err "Datei backups\$File nicht gefunden."; exit 1 }

Write-Warn "ACHTUNG: Die aktuelle Datenbank wird durch '$File' ersetzt."
Write-Warn "Vorher wird automatisch ein Sicherheits-Backup des aktuellen Stands erstellt."
$confirm = Read-Host "Zum Fortfahren JA eingeben"
if ($confirm -ne "JA") { Write-Host "Abgebrochen."; exit 0 }

Write-Step "Anwendung wird angehalten"
docker compose stop app backup
docker compose up -d db
Write-Step "Wiederherstellung läuft"
docker compose run --rm --no-deps -T app npx tsx scripts/restore.ts "/app/backups/$File" --yes
$code = $LASTEXITCODE
Write-Step "Anwendung wird wieder gestartet"
docker compose up -d
if ($code -ne 0) { Write-Err "Wiederherstellung fehlgeschlagen."; exit 1 }
Write-Ok "Wiederherstellung abgeschlossen."
