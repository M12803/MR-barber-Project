@echo off
chcp 65001 > nul
title صالون محمد رمضان - تشغيل النظام
echo ====================================================
echo        صالون محمد رمضان - نظام إدارة الحلاقة
echo ====================================================
echo.
echo جاري بدء تشغيل النظام محلياً...
echo.

rem scripts\launch.ps1 checks the port, starts or replaces the server, opens the app and prints the address it opened
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\launch.ps1"
if errorlevel 1 pause
exit
