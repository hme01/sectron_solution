# Vorhandene Installation auf diese Programmversion aktualisieren.
#
# Wird aus dem frisch entpackten Ordner der NEUEN Version gestartet (update.bat):
#   1. vorhandene Installation finden (über Docker, sonst an den üblichen Orten)
#   2. Backup erstellen und prüfen - ohne geprüftes Backup wird nichts geändert
#   3. Programmdateien austauschen; .env, backups und eigene Dateien bleiben unverändert.
#      Liegt die Installation in OneDrive, bietet das Skript den Umzug nach C:\Lohnabrechnung an:
#      Dann wird dort ein neuer Ordner angelegt, der bisherige bleibt vollständig stehen.
#   4. neu bauen und starten (die Datenbank wird dabei automatisch angepasst)
# Es wird nichts gelöscht: Die alten Programmdateien liegen danach unter backups\programm-vorher-<Zeit>.
param([string]$Ziel = "")
. "$PSScriptRoot\common.ps1"
$Source = $Root
$Shell = (Get-Process -Id $PID).Path

function Test-Installation([string]$Dir) {
    if (-not $Dir) { return $false }
    $compose = Join-Path $Dir "docker-compose.yml"
    if (-not ((Test-Path -LiteralPath (Join-Path $Dir ".env")) -and (Test-Path -LiteralPath $compose))) { return $false }
    return [bool](Select-String -LiteralPath $compose -Pattern '^name:\s*lohn\s*$' -Quiet)
}

function Get-DockerInstallation {
    $ids = @(docker ps -a -q --filter "label=com.docker.compose.project=lohn" --filter "label=com.docker.compose.service=app")
    foreach ($id in $ids) {
        if (-not $id) { continue }
        $info = @((docker inspect $id | Out-String) | ConvertFrom-Json)[0]
        $dir = $info.Config.Labels.'com.docker.compose.project.working_dir'
        if ($dir) { return $dir }
    }
    return $null
}

function Find-Installations {
    $desktop = [Environment]::GetFolderPath("Desktop")
    $documents = [Environment]::GetFolderPath("MyDocuments")
    $places = @()
    if ($env:SystemDrive) { $places += "$($env:SystemDrive)\Lohnabrechnung"; $places += "$($env:SystemDrive)\Lohnabrechnung-alt" }
    if ($desktop) { $places += $desktop }
    if ($documents) { $places += $documents }
    if ($env:USERPROFILE) { $places += (Join-Path $env:USERPROFILE "Downloads") }
    $found = @()
    foreach ($place in $places) {
        if (-not (Test-Path -LiteralPath $place)) { continue }
        if (Test-Installation $place) { $found += $place }
        foreach ($sub in @(Get-ChildItem -LiteralPath $place -Directory -ErrorAction SilentlyContinue)) {
            if (Test-Installation $sub.FullName) { $found += $sub.FullName }
            foreach ($inner in @(Get-ChildItem -LiteralPath $sub.FullName -Directory -ErrorAction SilentlyContinue)) {
                if (Test-Installation $inner.FullName) { $found += $inner.FullName }
            }
        }
    }
    return @($found | Select-Object -Unique)
}

function Get-EnvValue([string]$Dir, [string]$Name) {
    $line = Select-String -LiteralPath (Join-Path $Dir ".env") -Pattern "^$Name=(.+)$" | Select-Object -First 1
    if ($line) { return $line.Matches[0].Groups[1].Value.Trim() }
    return ""
}

# Ordner direkt auf dem Laufwerk (außerhalb von OneDrive): der erste freie - oder der eines
# unterbrochenen Umzugs, erkennbar an derselben .env.
function Get-LocalPlace([string]$Dir) {
    if (-not $env:SystemDrive) { return $null }
    $hash = (Get-FileHash -LiteralPath (Join-Path $Dir ".env")).Hash
    foreach ($name in "Lohnabrechnung", "Lohnabrechnung-2", "Lohnabrechnung-3") {
        $path = Join-Path "$($env:SystemDrive)/" $name
        if (-not (Test-Path -LiteralPath $path)) { return $path }
        if (-not @(Get-ChildItem -LiteralPath $path -Force -ErrorAction SilentlyContinue)[0]) { return $path }
        $envFile = Join-Path $path ".env"
        if ((Test-Path -LiteralPath $envFile) -and (Get-FileHash -LiteralPath $envFile).Hash -eq $hash) { return $path }
    }
    return $null
}

function Wait-App([string]$Dir) {
    $port = Get-EnvValue $Dir "APP_PORT"
    if (-not $port) { $port = "3000" }
    for ($i = 0; $i -lt 60; $i++) {
        try { if ((Invoke-WebRequest -Uri "http://localhost:$port/api/health" -UseBasicParsing -TimeoutSec 3).StatusCode -eq 200) { return $true } } catch { }
        Start-Sleep -Seconds 2
    }
    return $false
}

function Start-DockerDesktop {
    docker info --format "{{.ServerVersion}}" 2>$null | Out-Null
    if ($LASTEXITCODE -eq 0) { return }
    if (-not $env:ProgramFiles) { return }
    $exe = Join-Path $env:ProgramFiles "Docker\Docker\Docker Desktop.exe"
    if (-not (Test-Path -LiteralPath $exe)) { return }
    Write-Step "Docker Desktop wird gestartet (bitte warten)"
    Start-Process -FilePath $exe
    for ($i = 0; $i -lt 60; $i++) {
        Start-Sleep -Seconds 3
        docker info --format "{{.ServerVersion}}" 2>$null | Out-Null
        if ($LASTEXITCODE -eq 0) { return }
    }
}

Write-Host "Lohnabrechnung - Aktualisierung" -ForegroundColor White
if (Get-Command docker -ErrorAction SilentlyContinue) { Start-DockerDesktop }
Assert-Docker

# ------------------------------------------------------------------ 1. Installation finden
Write-Step "Vorhandene Installation wird gesucht"
$target = $Ziel
if (-not $target) {
    $target = Get-DockerInstallation
    if (-not (Test-Installation $target)) {
        $found = @(Find-Installations)
        if ($found.Count -eq 1) { $target = $found[0] }
        elseif ($found.Count -gt 1) {
            Write-Warn "Mehrere Installationen gefunden:"
            for ($i = 0; $i -lt $found.Count; $i++) { Write-Host "      [$($i + 1)] $($found[$i])" }
            $choice = 0
            [void][int]::TryParse((Read-Host "    Welche wird benutzt? Nummer eingeben"), [ref]$choice)
            if ($choice -lt 1 -or $choice -gt $found.Count) { Write-Err "Keine gültige Auswahl. Es wurde nichts geändert."; exit 1 }
            $target = $found[$choice - 1]
        }
        else { $target = (Read-Host "    Nicht gefunden. Bitte den Ordner der bisherigen Installation (mit der Datei .env) eingeben").Trim('"', ' ') }
    }
}
if (-not (Test-Installation $target)) {
    Write-Err "In diesem Ordner liegt keine Installation (.env und docker-compose.yml fehlen): $target"
    Write-Err "Es wurde nichts geändert. Für eine Neuinstallation bitte start.bat verwenden."
    exit 1
}
$target = (Resolve-Path -LiteralPath $target).ProviderPath
foreach ($name in "FIELD_ENCRYPTION_KEY", "BACKUP_ENCRYPTION_KEY", "POSTGRES_PASSWORD") {
    if (-not (Get-EnvValue $target $name)) { Write-Err "In der .env der Installation fehlt $name. Es wurde nichts geändert."; exit 1 }
}
Write-Ok "Gefunden: $target"
$newPlace = $null
if ($target -like "*OneDrive*") {
    Write-Warn "Der Ordner liegt in OneDrive: Schlüssel (.env) und Backups werden dadurch in die Cloud übertragen,"
    Write-Warn "und die Synchronisierung bremst das Programm."
    $newPlace = Get-LocalPlace $target
    if ($newPlace) {
        $answer = Read-Host "    Jetzt nach $newPlace umziehen? Empfohlen, alle Daten bleiben erhalten. [J/N]"
        if ("$answer".Trim() -notmatch '^(j|ja|y|yes)?$') { $newPlace = $null; Write-Warn "Der Ordner bleibt in OneDrive." }
    }
}

# ------------------------------------------------------------------ 2. Backup
Set-Location -LiteralPath $target
if (-not @(docker compose ps -q --status running app)[0]) {
    Write-Step "Bisherige Version wird für das Backup gestartet"
    docker compose up -d
    if ($LASTEXITCODE -ne 0) { Write-Err "Start der bisherigen Version fehlgeschlagen. Es wurde nichts geändert."; exit 1 }
}
if (-not (Wait-App $target)) { Write-Err "Die bisherige Version antwortet nicht, daher ist kein Backup möglich. Es wurde nichts geändert."; exit 1 }
& $Shell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $target "scripts/windows/backup.ps1")
if ($LASTEXITCODE -ne 0) { Write-Err "Ohne geprüftes Backup wird nicht aktualisiert. Es wurde nichts geändert."; exit 1 }

# ------------------------------------------------------------------ 3. Programmdateien austauschen
$oldPlace = $null
if ($newPlace) {
    Write-Step "Umzug nach $newPlace (der bisherige Ordner bleibt unverändert stehen)"
    $created = -not (Test-Path -LiteralPath $newPlace)
    try {
        $newBackups = Join-Path $newPlace "backups"
        if (-not (Test-Path -LiteralPath $newBackups)) { New-Item -ItemType Directory -Path $newBackups -ErrorAction Stop | Out-Null }
        foreach ($file in @(Get-ChildItem -LiteralPath (Join-Path $target "backups") -File -Filter "lohn_*" -ErrorAction Stop)) {
            Copy-Item -LiteralPath $file.FullName -Destination $newBackups -Force -ErrorAction Stop
        }
        foreach ($name in ".env", "docker-compose.override.yml") {
            $path = Join-Path $target $name
            if (Test-Path -LiteralPath $path) { Copy-Item -LiteralPath $path -Destination $newPlace -Force -ErrorAction Stop }
        }
        if ((Get-FileHash -LiteralPath (Join-Path $target ".env")).Hash -ne (Get-FileHash -LiteralPath (Join-Path $newPlace ".env")).Hash) { throw "Die Datei .env wurde nicht vollständig kopiert." }
    }
    catch {
        Write-Err "Umzug fehlgeschlagen: $($_.Exception.Message)"
        if ($created -and (Test-Path -LiteralPath $newPlace)) { Remove-Item -LiteralPath $newPlace -Recurse -Force }
        Write-Err "Es wurde nichts geändert, die bisherige Version läuft weiter."
        exit 1
    }
    $oldPlace = $target
    $target = $newPlace
    Write-Ok "Schlüssel und Backups kopiert"
}

$sameFolder = $target.TrimEnd('\', '/') -eq $Source.TrimEnd('\', '/')
if (-not $sameFolder) {
    Write-Step "Programmdateien werden ausgetauscht (.env und backups bleiben unverändert)"
    $keep = ".env", ".git", "backups", "data", "node_modules", ".next"
    $old = Join-Path $target ("backups/programm-vorher-" + (Get-Date -Format "yyyyMMdd-HHmmss"))
    $items = @(Get-ChildItem -LiteralPath $Source -Force | Where-Object { $keep -notcontains $_.Name })
    $done = @()
    try {
        New-Item -ItemType Directory -Path $old -ErrorAction Stop | Out-Null
        foreach ($item in $items) {
            $path = Join-Path $target $item.Name
            $entry = @{ Name = $item.Name; Moved = $false }
            if (Test-Path -LiteralPath $path) { Move-Item -LiteralPath $path -Destination $old -ErrorAction Stop; $entry.Moved = $true }
            $done += $entry
            Copy-Item -LiteralPath $item.FullName -Destination $target -Recurse -Force -ErrorAction Stop
        }
    }
    catch {
        Write-Err "Austausch fehlgeschlagen: $($_.Exception.Message)"
        Write-Warn "Der vorherige Stand wird wiederhergestellt."
        foreach ($entry in $done) {
            $path = Join-Path $target $entry.Name
            if (Test-Path -LiteralPath $path) { Remove-Item -LiteralPath $path -Recurse -Force }
            if ($entry.Moved) { Move-Item -LiteralPath (Join-Path $old $entry.Name) -Destination $target }
        }
        if ((Test-Path -LiteralPath $old) -and -not @(Get-ChildItem -LiteralPath $old -Force)[0]) { Remove-Item -LiteralPath $old }
        Write-Err "Nicht aktualisiert. Bitte Programme schließen, die Dateien aus dem Ordner geöffnet haben, und erneut versuchen."
        exit 1
    }
    if (@(Get-ChildItem -LiteralPath $old -Force)[0]) { Write-Ok "Alte Programmdateien aufbewahrt unter: $old" }
    else { Remove-Item -LiteralPath $old; Write-Ok "Programm liegt jetzt in: $target" }
}

# ------------------------------------------------------------------ 4. Neu bauen und starten
& $Shell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $target "scripts/windows/start.ps1")
if ($LASTEXITCODE -ne 0) {
    Write-Err "Der Start der neuen Version ist fehlgeschlagen. Ihre Daten und das Backup sind vorhanden."
    Write-Err "Bitte start.bat in $target erneut ausführen oder die Meldung oben weitergeben."
    exit 1
}
Write-Host ""
Write-Ok "Aktualisierung abgeschlossen. Die Anmeldung bleibt wie bisher."
if ($oldPlace) {
    Write-Ok "Die Lohnabrechnung liegt jetzt in $target - dort künftig start.bat, stop.bat und backup.bat verwenden."
    Write-Warn "Der alte Ordner wird nicht mehr gebraucht. Bitte zuerst prüfen, ob alles da ist, und ihn dann löschen"
    Write-Warn "(danach auch den Papierkorb von OneDrive leeren): $oldPlace"
}
elseif (-not $sameFolder) { Write-Ok "Ab jetzt wie gewohnt start.bat in $target verwenden. Dieser entpackte Ordner kann gelöscht werden." }
exit 0
