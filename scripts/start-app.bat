@echo off
rem Starts the MR Barbers app (server + app window). ASCII name on purpose: this file still
rem works when a ZIP extractor mangles the Arabic file names.
setlocal
cd /d "%~dp0.."
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0launch.ps1"
if errorlevel 1 pause
exit /b
