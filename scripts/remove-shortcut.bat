@echo off
rem Removes the desktop shortcut. The data file is not touched. ASCII name on purpose.
setlocal
cd /d "%~dp0.."
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0remove-shortcut.ps1"
echo.
pause
exit /b
