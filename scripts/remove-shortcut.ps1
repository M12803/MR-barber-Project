# Removes the desktop shortcut "صالون محمد رمضان" (and the .bat fallback if that was used).
# The data file is NOT touched.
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
    Write-Host "مش لاقي فولدر سطح المكتب."
    exit 0
}

$removed = 0
foreach ($name in @("صالون محمد رمضان.lnk", "صالون محمد رمضان.bat")) {
    $p = Join-Path $desktop $name
    if (Test-Path $p) {
        Remove-Item -Path $p -Force -ErrorAction SilentlyContinue
        $removed++
    }
}

if ($removed -gt 0) {
    Write-Host ""
    Write-Host "تم: الاختصار اتشال من سطح المكتب. البيانات في مكانها زي ما هي."
} else {
    Write-Host ""
    Write-Host "مفيش اختصار على سطح المكتب بالاسم ده."
}
exit 0
