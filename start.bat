@echo off
REM start.bat - startet scripts\windows\start.ps1 (PowerShell)
chcp 65001 >nul
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\windows\start.ps1" %*
pause
