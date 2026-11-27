@echo off
REM restore.bat - startet scripts\windows\restore.ps1 (PowerShell)
chcp 65001 >nul
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\windows\restore.ps1" %*
pause
