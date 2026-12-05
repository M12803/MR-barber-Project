# Creates the desktop shortcut "صالون محمد رمضان".
# The shortcut starts the launcher hidden, so no black window appears: it opens the app in its
# own window (Edge app mode) with the salon logo as its icon.
$ErrorActionPreference = "Stop"
$root = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$launch = Join-Path $root "scripts\launch.ps1"
$icon = Join-Path $root "dist\brand\logo.ico"
if (-not (Test-Path $icon)) { $icon = Join-Path $root "public\brand\logo.ico" }

if (-not (Test-Path $launch)) {
    Write-Host "خطأ: ملف scripts\launch.ps1 مش موجود. المشروع ناقص ملفات."
    exit 1
}

# The PowerShell that is running this script: on Windows that is powershell.exe.
$psExe = (Get-Process -Id $PID).Path
$desktop = [Environment]::GetFolderPath("Desktop")
$lnkPath = Join-Path $desktop "صالون محمد رمضان.lnk"

$sh = New-Object -ComObject WScript.Shell
$s = $sh.CreateShortcut($lnkPath)
$s.TargetPath = $psExe
$s.Arguments = '-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "' + $launch + '" -Silent'
$s.WorkingDirectory = $root
if (Test-Path $icon) { $s.IconLocation = "$icon,0" }
$s.WindowStyle = 7
$s.Description = "نظام إدارة صالون محمد رمضان"
$s.Save()

if (Test-Path $lnkPath) {
    Write-Host ""
    Write-Host "تم: الاختصار «صالون محمد رمضان» موجود على سطح المكتب."
    Write-Host "الأيقونة: $icon"
    Write-Host "بيفتح: $launch"
    exit 0
} else {
    Write-Host "خطأ: مش قادر أعمل الاختصار على سطح المكتب."
    exit 1
}
