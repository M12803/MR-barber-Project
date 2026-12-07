# Writes a diagnostics report next to the project so a problem can be seen without guessing.
# Run it with scripts\diagnose.bat (or: powershell -ExecutionPolicy Bypass -File scripts\diagnose.ps1).
# It changes nothing: it reads the folders, tries each port, starts the server once on a spare
# port to see whether it answers, then stops it again.
param(
    [string]$ReportPath = ""
)

$ErrorActionPreference = "Continue"
$here = $PSScriptRoot
$projectRoot = Split-Path -Parent $here
$out = New-Object System.Collections.Generic.List[string]

function Add-Line([string]$text) { $out.Add($text) }
function Add-Head([string]$text) { $out.Add(""); $out.Add("== " + $text + " ==") }

function Normalize-Path([string]$path) {
    if ([string]::IsNullOrEmpty($path)) { return "" }
    $full = $path
    try { $full = [System.IO.Path]::GetFullPath($path) } catch { }
    return $full.TrimEnd([char[]]@('\', '/'))
}

function Test-PortListening([int]$port) {
    $client = New-Object System.Net.Sockets.TcpClient
    try {
        $async = $client.BeginConnect("127.0.0.1", $port, $null, $null)
        $ok = $async.AsyncWaitHandle.WaitOne(500)
        if (-not $ok) { return $false }
        $client.EndConnect($async)
        return $true
    } catch {
        return $false
    } finally {
        try { $client.Close() } catch { }
    }
}

function Get-PortOwner([int]$port) {
    if (-not (Test-PortListening $port)) { return "free" }
    try {
        $resp = Invoke-WebRequest -Uri ("http://127.0.0.1:" + $port + "/__mrbarber.json") -UseBasicParsing -TimeoutSec 2
        $info = [string]$resp.Content | ConvertFrom-Json
        if ($info.app -eq "mr-barbers") { return ("MR Barbers server, folder " + $info.root) }
    } catch { }
    return "another program"
}

Add-Line "MR Barbers diagnostics"
Add-Line ("date: " + (Get-Date).ToString("yyyy-MM-dd HH:mm:ss"))
Add-Line ("computer: " + $env:COMPUTERNAME + "  user: " + $env:USERNAME)
Add-Line ("windows: " + [System.Environment]::OSVersion.VersionString)
Add-Line ("powershell: " + $PSVersionTable.PSVersion.ToString() + "  edition: " + $PSVersionTable.PSEdition)
try { Add-Line ("execution policy: " + (Get-ExecutionPolicy).ToString()) } catch { }

Add-Head "folders"
Add-Line ("project root: " + $projectRoot)
Add-Line ("scripts folder: " + $here)
Add-Line ("dist folder: " + (Join-Path $projectRoot "dist") + "  exists: " + (Test-Path (Join-Path $projectRoot "dist")))
Add-Line ("dist/index.html exists: " + (Test-Path (Join-Path $projectRoot "dist\index.html")))
$assets = @()
try { $assets = @(Get-ChildItem -Path (Join-Path $projectRoot "dist\assets") -ErrorAction SilentlyContinue) } catch { }
Add-Line ("dist/assets files: " + $assets.Count)
foreach ($f in @("START.bat", "تشغيل_الصالون.bat", "scripts\launch.ps1", "scripts\server.ps1", "scripts\create-shortcut.ps1")) {
    Add-Line ($f + " exists: " + (Test-Path (Join-Path $projectRoot $f)))
}

Add-Head "data"
if ([string]::IsNullOrEmpty($env:LOCALAPPDATA)) { $dataDir = Join-Path $projectRoot "data" } else { $dataDir = Join-Path $env:LOCALAPPDATA "MRBarbers" }
Add-Line ("data folder: " + $dataDir)
$dbFile = Join-Path $dataDir "mr-barbers-db.json"
if (Test-Path $dbFile) {
    $item = Get-Item $dbFile
    Add-Line ("data file: " + $item.Length + " bytes, last write " + $item.LastWriteTime.ToString("yyyy-MM-dd HH:mm:ss"))
} else {
    Add-Line "data file: not created yet (first run)"
}
$backups = @()
try { $backups = @(Get-ChildItem -Path (Join-Path $dataDir "backups") -Filter "*.json" -ErrorAction SilentlyContinue) } catch { }
Add-Line ("daily backups: " + $backups.Count)

Add-Head "ports 5173-5182"
foreach ($port in 5173..5182) {
    Add-Line ("port " + $port + ": " + (Get-PortOwner $port))
}

Add-Head "browser"
$edge = @("$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe", "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe", "$env:LOCALAPPDATA\Microsoft\Edge\Application\msedge.exe")
$edgeFound = $false
foreach ($p in $edge) { if ($p -and (Test-Path $p)) { Add-Line ("Edge: " + $p); $edgeFound = $true; break } }
if (-not $edgeFound) { Add-Line "Edge: not found" }

Add-Head "server self test"
$testPort = 0
foreach ($port in 5190..5199) { if (-not (Test-PortListening $port)) { $testPort = $port; break } }
if ($testPort -eq 0) {
    Add-Line "no spare port to test with (5190-5199 busy)"
} else {
    $tempDir = [System.IO.Path]::GetTempPath()
    $tmpOut = Join-Path $tempDir ("mrbarber-diag-" + $testPort + "-out.log")
    $tmpErr = Join-Path $tempDir ("mrbarber-diag-" + $testPort + "-err.log")
    $psExe = (Get-Process -Id $PID).Path
    $diagArgs = @("-NoProfile", "-ExecutionPolicy", "Bypass", "-File", "`"$here\server.ps1`"", "-Port", "$testPort", "-Root", "`"$projectRoot\dist`"", "-DataDir", "`"$dataDir`"")
    $proc = $null
    try {
        $startArgs = @{ FilePath = $psExe; ArgumentList = $diagArgs; PassThru = $true; RedirectStandardOutput = $tmpOut; RedirectStandardError = $tmpErr }
        if ($env:OS -eq "Windows_NT") { $startArgs["WindowStyle"] = "Hidden" }
        $proc = Start-Process @startArgs
    } catch {
        Add-Line ("could not start the server for the test: " + $_.Exception.Message)
    }
    if ($proc) {
        $ok = $false
        for ($i = 0; $i -lt 20; $i++) {
            Start-Sleep -Milliseconds 400
            if (Test-PortListening $testPort) { $ok = $true; break }
            if ($proc.HasExited) { break }
        }
        Add-Line ("test port " + $testPort + ": " + $(if ($ok) { "server answered" } else { "server did NOT answer" }))
        try { if ($proc -and -not $proc.HasExited) { Stop-Process -Id $proc.Id -Force -ErrorAction SilentlyContinue } } catch { }
        foreach ($f in @($tmpOut, $tmpErr)) {
            try {
                if (Test-Path $f) {
                    $text = (Get-Content -Path $f -ErrorAction SilentlyContinue | Select-Object -Last 15) -join " | "
                    if ($text) { Add-Line ((Split-Path -Leaf $f) + ": " + $text) }
                }
            } catch { }
        }
    }
}

Add-Head "last log lines"
foreach ($name in @("launcher.log", "server.log", "server-err.log", "server-out.log")) {
    $p = Join-Path $dataDir $name
    Add-Line ("-- " + $name)
    try {
        if (Test-Path $p) {
            $lines = @(Get-Content -Path $p -Tail 20 -ErrorAction SilentlyContinue)
            foreach ($l in $lines) { Add-Line ("   " + $l) }
        } else {
            Add-Line "   (missing)"
        }
    } catch {
        Add-Line ("   (could not read: " + $_.Exception.Message + ")")
    }
}

if ([string]::IsNullOrEmpty($ReportPath)) { $ReportPath = Join-Path $projectRoot "diagnostics.txt" }
try {
    Set-Content -Path $ReportPath -Value $out -Encoding UTF8
    Write-Host ""
    Write-Host "تم. التقرير اتحفظ هنا:"
    Write-Host "  $ReportPath"
    Write-Host ""
    Write-Host "ابعت الملف ده زي ما هو."
} catch {
    Write-Host ""
    Write-Host "مش قادر أكتب الملف في $ReportPath ، هطبعه على الشاشة:"
    $out | ForEach-Object { Write-Host $_ }
}
Write-Host ""
$out | ForEach-Object { Write-Host $_ }
