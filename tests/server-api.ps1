# Checks the local server (scripts\server.ps1) end to end without a browser.
# Run it after changing the server:  powershell -NoProfile -ExecutionPolicy Bypass -File tests\server-api.ps1
# It starts the server on a spare port with a throw-away data folder, calls the real endpoints,
# and stops it again. It works on Windows and on Linux/macOS PowerShell 7.
$ErrorActionPreference = "Continue"

$here = $PSScriptRoot
$projectRoot = Split-Path -Parent $here
$serverScript = Join-Path $projectRoot "scripts\server.ps1"
$distRoot = Join-Path $projectRoot "dist"
$tempData = Join-Path ([System.IO.Path]::GetTempPath()) ("mrbarber-test-" + [Guid]::NewGuid().ToString("N").Substring(0, 8))
$port = 0
$passed = 0
$failed = 0

function Check([string]$name, [bool]$ok, [string]$detail) {
    if ($ok) {
        $script:passed++
        Write-Host ("PASS - " + $name + $(if ($detail) { " :: " + $detail } else { "" }))
    } else {
        $script:failed++
        Write-Host ("FAIL - " + $name + $(if ($detail) { " :: " + $detail } else { "" }))
    }
}

function Test-PortListening([int]$p) {
    $client = New-Object System.Net.Sockets.TcpClient
    try {
        $async = $client.BeginConnect("127.0.0.1", $p, $null, $null)
        if (-not $async.AsyncWaitHandle.WaitOne(500)) { return $false }
        $client.EndConnect($async)
        return $true
    } catch { return $false } finally { try { $client.Close() } catch { } }
}

function Get-Text([string]$url) {
    try {
        $r = Invoke-WebRequest -Uri $url -UseBasicParsing -TimeoutSec 5
        return @{ Status = [int]$r.StatusCode; Body = [string]$r.Content }
    } catch {
        $code = 0
        try { $code = [int]$_.Exception.Response.StatusCode } catch { }
        return @{ Status = $code; Body = "" }
    }
}

function Send-Put([string]$url, [string]$body) {
    try {
        $r = Invoke-WebRequest -Uri $url -Method Put -Body $body -ContentType "application/json" -UseBasicParsing -TimeoutSec 5
        return @{ Status = [int]$r.StatusCode; Body = [string]$r.Content }
    } catch {
        $code = 0
        try { $code = [int]$_.Exception.Response.StatusCode } catch { }
        return @{ Status = $code; Body = "" }
    }
}

foreach ($p in 5290..5299) { if (-not (Test-PortListening $p)) { $port = $p; break } }
if ($port -eq 0) { Write-Host "No spare port in 5290-5299."; exit 1 }
New-Item -ItemType Directory -Path $tempData -Force | Out-Null

$psExe = (Get-Process -Id $PID).Path
$args2 = @("-NoProfile", "-ExecutionPolicy", "Bypass", "-File", "`"$serverScript`"", "-Port", "$port", "-Root", "`"$distRoot`"", "-DataDir", "`"$tempData`"")
$startArgs = @{ FilePath = $psExe; ArgumentList = $args2; PassThru = $true }
if ($env:OS -eq "Windows_NT") { $startArgs["WindowStyle"] = "Hidden" }
$proc = Start-Process @startArgs

try {
    $up = $false
    for ($i = 0; $i -lt 25; $i++) {
        Start-Sleep -Milliseconds 400
        if (Test-PortListening $port) { $up = $true; break }
    }
    Check "server listens on 127.0.0.1:$port" $up
    if (-not $up) { throw "server did not start" }

    $base = "http://127.0.0.1:$port"
    $id = Get-Text ($base + "/__mrbarber.json")
    Check "identity endpoint answers 200" ($id.Status -eq 200) ("status " + $id.Status)
    $info = $null
    try { $info = $id.Body | ConvertFrom-Json } catch { }
    Check "identity names the app and its folder" ($info -and $info.app -eq "mr-barbers" -and $info.root) ("root " + $info.root)

    $index = Get-Text ($base + "/")
    Check "index page is served" ($index.Status -eq 200 -and $index.Body -match 'id="root"') ("status " + $index.Status)

    $empty = Get-Text ($base + "/api/db")
    Check "empty data file answers 204" ($empty.Status -eq 204) ("status " + $empty.Status)

    $doc = '{"rev":5,"users":[{"id":"u1","role":"ADMIN"}]}'
    $put = Send-Put ($base + "/api/db") $doc
    Check "save answers 200" ($put.Status -eq 200) ("status " + $put.Status)
    $file = Join-Path $tempData "mr-barbers-db.json"
    Check "data landed in the file on disk" ((Test-Path $file) -and ((Get-Content $file -Raw).Trim() -eq $doc))

    $read = Get-Text ($base + "/api/db")
    Check "saved document reads back" ($read.Status -eq 200 -and $read.Body.Trim() -eq $doc)

    $stale = Send-Put ($base + "/api/db") '{"rev":4}'
    Check "an older revision is refused with 409" ($stale.Status -eq 409) ("status " + $stale.Status)

    $bad = Send-Put ($base + "/api/db") 'not json'
    Check "broken JSON is refused with 400" ($bad.Status -eq 400) ("status " + $bad.Status)

    $health = Get-Text ($base + "/api/health")
    $h = $null
    try { $h = $health.Body | ConvertFrom-Json } catch { }
    Check "health reports the data file" ($health.Status -eq 200 -and $h.rev -eq 5) ("rev " + $h.rev)

    $asset = $null
    $jsName = ""
    $assets = @(Get-ChildItem -Path (Join-Path $distRoot "assets") -Filter "*.js" -ErrorAction SilentlyContinue)
    if ($assets.Count -gt 0) { $jsName = $assets[0].Name }
    if ($jsName) {
        $asset = Get-Text ($base + "/assets/" + $jsName)
        Check "built script is served" ($asset.Status -eq 200 -and $asset.Body.Length -gt 1000) ("status " + $asset.Status)
    }

    $spa = Get-Text ($base + "/some/deep/route")
    Check "unknown page falls back to index.html" ($spa.Status -eq 200 -and $spa.Body -match 'id="root"')

    $unknown = Get-Text ($base + "/api/nope")
    Check "unknown API path answers 404" ($unknown.Status -eq 404) ("status " + $unknown.Status)

    $trav = Get-Text ($base + "/../../../etc/passwd")
    Check "path traversal is refused" ($trav.Status -ne 200 -or $trav.Body -notmatch 'root:') ("status " + $trav.Status)

    $daily = @(Get-ChildItem -Path (Join-Path $tempData "backups") -Filter "*.json" -ErrorAction SilentlyContinue)
    Check "a daily backup copy was kept" ($daily.Count -ge 1) ("files " + $daily.Count)
} catch {
    Check "test ran without throwing" $false $_.Exception.Message
} finally {
    try { if ($proc -and -not $proc.HasExited) { Stop-Process -Id $proc.Id -Force -ErrorAction SilentlyContinue } } catch { }
    try { Remove-Item -Path $tempData -Recurse -Force -ErrorAction SilentlyContinue } catch { }
}

Write-Host ""
Write-Host ("{0}/{1} checks passed" -f $passed, ($passed + $failed))
if ($failed -gt 0) { exit 1 }
exit 0
