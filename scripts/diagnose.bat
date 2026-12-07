@echo off
rem Collects a report for support when the app does not start. ASCII name on purpose.
setlocal
cd /d "%~dp0.."
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0diagnose.ps1"
echo.
pause
exit /b
