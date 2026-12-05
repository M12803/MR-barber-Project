# Removes the desktop shortcut "صالون محمد رمضان". The data file is NOT touched.
$lnkPath = Join-Path ([Environment]::GetFolderPath("Desktop")) "صالون محمد رمضان.lnk"
if (Test-Path $lnkPath) {
    Remove-Item $lnkPath -Force
    Write-Host ""
    Write-Host "تم: الاختصار اتشال من سطح المكتب. البيانات في مكانها زي ما هي."
    exit 0
} else {
    Write-Host ""
    Write-Host "مفيش اختصار على سطح المكتب بالاسم ده."
    exit 0
}
