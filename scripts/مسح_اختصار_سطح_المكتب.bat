@echo off
chcp 65001 > nul
title مسح اختصار سطح المكتب - صالون محمد رمضان
echo ====================================================
echo        مسح أيقونة صالون محمد رمضان من سطح المكتب
echo ====================================================
echo.

powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0remove-shortcut.ps1"

echo.
echo ملاحظة: لو ثبّت البرنامج من قائمة المتصفح (تطبيق مستقل)، شيله من
echo صفحة edge://apps أو chrome://apps في المتصفح.
echo البيانات في مكانها زي ما هي، مسح الاختصار مش بيمسح حاجة.
echo.
pause
exit /b 0
