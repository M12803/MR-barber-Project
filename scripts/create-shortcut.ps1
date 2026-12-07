# Creates the desktop shortcut "صالون محمد رمضان".
# The shortcut starts the launcher hidden, so no black window appears: it opens the app in its
# own window (Edge app mode) with the salon logo as its icon.
# If Windows refuses to create the .lnk for any reason, a .bat with the same name is written to
# the Desktop instead, so there is always something to double-click.
$ErrorActionPreference = "Stop"

$here = $PSScriptRoot
try { $root = (Resolve-Path (Join-Path $here "..")).Path } catch { $root = Split-Path -Parent $here }
$launch = Join-Path $here "launch.ps1"
$icon = Join-Path $root "dist\brand\logo.ico"
if (-not (Test-Path $icon)) { $icon = Join-Path $root "public\brand\logo.ico" }

if (-not (Test-Path $launch)) {
    Write-Host "خطأ: ملف scripts\launch.ps1 مش موجود. المشروع مش كامل، فك الضغط تاني."
    exit 1
}

# The PowerShell that is running this script: on Windows that is powershell.exe.
$psExe = (Get-Process -Id $PID).Path

function Get-DesktopFolder {
    $d = [Environment]::GetFolderPath("Desktop")
    if (-not [string]::IsNullOrEmpty($d) -and (Test-Path $d)) { return $d }
    if (-not [string]::IsNullOrEmpty($env:OneDrive)) {
        $o = Join-Path $env:OneDrive "Desktop"
        if (Test-Path $o) { return $o }
    }
    if (-not [string]::IsNullOrEmpty($env:USERPROFILE)) {
        $u = Join-Path $env:USERPROFILE "Desktop"
        if (Test-Path $u) { return $u }
    }
    return $null
}

$desktop = Get-DesktopFolder
if (-not $desktop) {
    Write-Host "خطأ: مش لاقي فولدر سطح المكتب. اعمل الاختصار بإيدك: كليك يمين على START.bat واختار Send to > Desktop (create shortcut)."
    exit 1
}

$lnkPath = Join-Path $desktop "صالون محمد رمضان.lnk"
$made = $false
try {
    $sh = New-Object -ComObject WScript.Shell
    $s = $sh.CreateShortcut($lnkPath)
    $s.TargetPath = $psExe
    $s.Arguments = '-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "' + $launch + '" -Silent'
    $s.WorkingDirectory = $root
    if (Test-Path $icon) { $s.IconLocation = "$icon,0" }
    $s.WindowStyle = 7
    $s.Description = "نظام إدارة صالون محمد رمضان"
    $s.Save()
    $made = (Test-Path $lnkPath)
} catch {
    $made = $false
}

if ($made) {
    Write-Host ""
    Write-Host "تم: الاختصار «صالون محمد رمضان» موجود على سطح المكتب."
    Write-Host "الأيقونة: $icon"
    Write-Host "بيفتح: $launch"
    Write-Host ""
    Write-Host "لو الاختصار ما فتحش البرنامج، شغّل scripts\diagnose.bat وابعت الملف اللي هيطلع."
    exit 0
}

# Fallback: a .bat on the Desktop with the same name. It always works, even when the .lnk fails.
$batPath = Join-Path $desktop "صالون محمد رمضان.bat"
try {
    $lines = @(
        '@echo off',
        'rem Opens the salon app.',
        ('call "' + (Join-Path $root "START.bat") + '"')
    )
    Set-Content -Path $batPath -Value $lines -Encoding ASCII
    Write-Host ""
    Write-Host "مش قادر أعمل اختصار .lnk، بس عملت ملف على سطح المكتب اسمه «صالون محمد رمضان.bat» وبيفتح البرنامج."
    Write-Host "دوس عليه دبل كليك."
    exit 0
} catch {
    Write-Host ""
    Write-Host "خطأ: مش قادر أعمل الاختصار على سطح المكتب."
    Write-Host "بديل: كليك يمين على START.bat في فولدر البرنامج واختار Send to > Desktop (create shortcut)."
    exit 1
}
