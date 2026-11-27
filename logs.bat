@echo off
REM logs.bat - startet scripts\windows\logs.ps1 (PowerShell)
chcp 65001 >nul
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\windows\logs.ps1" %*

