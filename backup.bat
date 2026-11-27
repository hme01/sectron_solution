@echo off
REM backup.bat - startet scripts\windows\backup.ps1 (PowerShell)
chcp 65001 >nul
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\windows\backup.ps1" %*
pause
