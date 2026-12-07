@echo off
rem Developer path only: needs Node.js. The shop laptop does not use this file.
setlocal
cd /d "%~dp0.."
if not exist node_modules (
    echo Installing packages for the first time...
    call npm install
)
start http://localhost:5173
call npm run dev
exit /b
