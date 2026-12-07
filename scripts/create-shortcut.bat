@echo off
rem Creates the "صالون محمد رمضان" shortcut on the Desktop. ASCII name on purpose.
setlocal
cd /d "%~dp0.."
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0create-shortcut.ps1"
echo.
pause
exit /b
