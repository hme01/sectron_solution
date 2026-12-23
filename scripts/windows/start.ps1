# Lohnabrechnung starten (Docker Desktop erforderlich)
. "$PSScriptRoot\common.ps1"

Write-Host "Lohnabrechnung - Start" -ForegroundColor White
Assert-Docker

function New-RandomBytes([int]$Count) {
    $bytes = New-Object byte[] $Count
    $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
    $rng.GetBytes($bytes)
    $rng.Dispose()
    return ,$bytes
}
function New-Base64Key { return [Convert]::ToBase64String((New-RandomBytes 32)) }
function New-Hex([int]$Count) { return ((New-RandomBytes $Count) | ForEach-Object { $_.ToString("x2") }) -join "" }

if (-not (Test-Path ".env")) {
    # Neue Schlüssel würden nicht zur vorhandenen Datenbank passen
    if (@(docker volume ls -q --filter "name=^lohn_db-data$")[0]) {
        Write-Err "Auf diesem PC gibt es bereits eine Lohnabrechnung mit Daten, in diesem Ordner fehlt aber die Datei .env."
        Write-Warn "Zum Aktualisieren bitte update.bat in diesem Ordner starten - Ihre Daten bleiben erhalten."
        Write-Warn "Nur wenn Sie ohne die bisherigen Daten neu beginnen wollen: in Docker Desktop unter 'Volumes' lohn_db-data löschen."
        exit 1
    }
    Write-Step "Erster Start: Konfiguration (.env) mit sicheren Zufallsschlüsseln wird erstellt"
    $dbPassword = New-Hex 24
    $adminPassword = "Start" + (New-Hex 5) + "Lohn7"
    $content = [System.IO.File]::ReadAllText((Join-Path $Root ".env.example"), [System.Text.Encoding]::UTF8)
    $content = $content -replace '(?m)^POSTGRES_PASSWORD=.*$', "POSTGRES_PASSWORD=$dbPassword"
    $content = $content -replace '(?m)^DATABASE_URL=.*$', "DATABASE_URL=postgresql://lohn:$dbPassword@localhost:5432/lohn"
    $content = $content -replace '(?m)^FIELD_ENCRYPTION_KEY=.*$', ("FIELD_ENCRYPTION_KEY=" + (New-Base64Key))
    $content = $content -replace '(?m)^BACKUP_ENCRYPTION_KEY=.*$', ("BACKUP_ENCRYPTION_KEY=" + (New-Base64Key))
    $content = $content -replace '(?m)^INITIAL_ADMIN_PASSWORD=.*$', "INITIAL_ADMIN_PASSWORD=$adminPassword"
    # Ohne BOM schreiben (sonst liest Docker Compose die erste Variable falsch)
    [System.IO.File]::WriteAllText((Join-Path $Root ".env"), $content, (New-Object System.Text.UTF8Encoding $false))
    Write-Ok ".env erstellt."
    Write-Host ""
    Write-Host "    ===============================================================" -ForegroundColor Yellow
    Write-Host "    Erste Anmeldung:   Benutzer  admin" -ForegroundColor Yellow
    Write-Host "                       Passwort  $adminPassword" -ForegroundColor Yellow
    Write-Host "    Das Passwort muss bei der ersten Anmeldung geändert werden." -ForegroundColor Yellow
    Write-Host ""
    Write-Host "    WICHTIG: Die Datei .env enthält die Schlüssel für verschlüsselte" -ForegroundColor Yellow
    Write-Host "    Daten und Backups. Bitte eine Kopie sicher aufbewahren" -ForegroundColor Yellow
    Write-Host "    (z. B. Passwort-Safe). Ohne Schlüssel keine Wiederherstellung!" -ForegroundColor Yellow
    Write-Host "    ===============================================================" -ForegroundColor Yellow
}

if (-not (Test-Path "backups")) { New-Item -ItemType Directory -Path "backups" | Out-Null }

Write-Step "Container werden gebaut und gestartet (beim ersten Mal einige Minuten)"
docker compose up -d --build
if ($LASTEXITCODE -ne 0) {
    # Downloads brechen gelegentlich ab. Fertige Schritte sind zwischengespeichert, es geht dort weiter.
    Write-Warn "Der erste Versuch ist fehlgeschlagen (oft nur ein abgebrochener Download). Zweiter Versuch ..."
    docker compose up -d --build
}
if ($LASTEXITCODE -ne 0) { Write-Err "Start fehlgeschlagen. Details: logs.bat"; exit 1 }

$port = 3000
$envLine = Select-String -Path ".env" -Pattern '^APP_PORT=(\d+)' -ErrorAction SilentlyContinue
if ($envLine) { $port = [int]$envLine.Matches[0].Groups[1].Value }
$url = "http://localhost:$port"

Write-Step "Warte auf die Anwendung ($url)"
$ok = $false
for ($i = 0; $i -lt 90; $i++) {
    try {
        $r = Invoke-WebRequest -Uri "$url/api/health" -UseBasicParsing -TimeoutSec 3
        if ($r.StatusCode -eq 200) { $ok = $true; break }
    } catch { }
    Start-Sleep -Seconds 2
}
if (-not $ok) { Write-Err "Die Anwendung antwortet nicht. Details: logs.bat"; exit 1 }

Write-Ok "Lohnabrechnung läuft: $url"
Start-Process $url
