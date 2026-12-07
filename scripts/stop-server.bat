@echo off
rem Stops the hidden MR Barbers server (only processes started from server.ps1).
setlocal
powershell -NoProfile -ExecutionPolicy Bypass -Command "Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -match server\.ps1 -and $_.ProcessId -ne $PID } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }; Write-Host Server stopped."
timeout /t 3 /nobreak > nul
exit /b
