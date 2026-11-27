# Gemeinsame Hilfsfunktionen für die Windows-Skripte

# "Continue": Windows PowerShell 5.1 wertet Ausgaben von Docker auf stderr sonst als Fehler.
# Fehler werden über $LASTEXITCODE geprüft.
$ErrorActionPreference = "Continue"
# Projektverzeichnis (zwei Ebenen über scripts\windows)
$Root = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
Set-Location $Root

function Write-Step([string]$Text) { Write-Host ""; Write-Host "==> $Text" -ForegroundColor Cyan }
function Write-Ok([string]$Text) { Write-Host "    $Text" -ForegroundColor Green }
function Write-Warn([string]$Text) { Write-Host "    $Text" -ForegroundColor Yellow }
function Write-Err([string]$Text) { Write-Host "    $Text" -ForegroundColor Red }

function Assert-Docker {
    if (-not (Get-Command docker -ErrorAction SilentlyContinue)) { Write-Err "Docker ist nicht installiert. Bitte Docker Desktop installieren: https://www.docker.com/products/docker-desktop/"; exit 1 }
    docker info --format "{{.ServerVersion}}" 2>$null | Out-Null
    if ($LASTEXITCODE -ne 0) { Write-Err "Docker Desktop ist nicht gestartet. Bitte Docker Desktop starten und warten, bis es bereit ist."; exit 1 }
}
