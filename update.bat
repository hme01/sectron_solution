@echo off
REM update.bat - aktualisiert eine vorhandene Installation (scripts\windows\update.ps1)
chcp 65001 >nul
cd /d "%~dp0"
if not exist "%~dp0scripts\windows\update.ps1" (
  echo Bitte zuerst die ZIP-Datei vollständig entpacken: Rechtsklick - "Alle extrahieren".
  pause
  exit /b 1
)
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\windows\update.ps1" %*
pause
