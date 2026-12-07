# MR Barbers local server.
# Serves the built app from dist\ and keeps the salon data in ONE file on this machine,
# outside the browser:  %LOCALAPPDATA%\MRBarbers\mr-barbers-db.json
#
# It listens with a plain TCP socket on 127.0.0.1 (System.Net.Sockets.TcpListener) and answers
# HTTP/1.1 itself. It does NOT use System.Net.HttpListener: HttpListener goes through HTTP.sys,
# and a normal (non-administrator) Windows account can be refused with "Access is denied" unless
# a netsh urlacl reservation was added first. A plain socket needs neither admin rights nor a
# reservation, so the app runs for a normal Windows account out of a freshly extracted ZIP.
#
# Every save is written to a temporary file, flushed to disk, then swapped in with an atomic
# replace, so a crash, a kill or a power cut leaves either the previous file or the new one,
# never half a file. The previous version is kept as mr-barbers-db.bak, and one copy per day
# is kept in backups\.
param(
    [int]$Port = 5173,
    [string]$Root = "",
    [string]$DataDir = ""
)

$ErrorActionPreference = "Continue"

# ---- folders ----------------------------------------------------------------

$projectRoot = Split-Path -Parent $PSScriptRoot
if ([string]::IsNullOrEmpty($Root)) {
    $candidate = Join-Path $projectRoot "dist"
    if (-not (Test-Path $candidate)) { $candidate = Join-Path $PSScriptRoot "dist" }
    $Root = $candidate
}
try {
    $root = [System.IO.Path]::GetFullPath($Root).TrimEnd([char[]]@('\', '/'))
} catch {
    Write-Host "Cannot understand the app folder: $Root"
    exit 1
}
if (-not (Test-Path $root)) {
    Write-Host "The built app folder was not found: $root"
    exit 1
}

# One data folder for every launch: shortcut, .bat, any folder the project was copied to.
if ([string]::IsNullOrEmpty($DataDir)) {
    if ($env:LOCALAPPDATA) { $DataDir = Join-Path $env:LOCALAPPDATA "MRBarbers" }
    elseif ($env:XDG_DATA_HOME) { $DataDir = Join-Path $env:XDG_DATA_HOME "MRBarbers" }
    elseif ($env:HOME) { $DataDir = Join-Path $env:HOME ".local/share/MRBarbers" }
    else { $DataDir = Join-Path $projectRoot "data" }
}
$dataDir = [System.IO.Path]::GetFullPath($DataDir).TrimEnd([char[]]@('\', '/'))
$backupDir = Join-Path $dataDir "backups"
$dbFile = Join-Path $dataDir "mr-barbers-db.json"
$bakFile = Join-Path $dataDir "mr-barbers-db.bak"
$tmpFile = Join-Path $dataDir "mr-barbers-db.tmp"
$logFile = Join-Path $dataDir "server.log"

try {
    if (-not (Test-Path $dataDir)) { New-Item -ItemType Directory -Path $dataDir -Force | Out-Null }
    if (-not (Test-Path $backupDir)) { New-Item -ItemType Directory -Path $backupDir -Force | Out-Null }
} catch {
    Write-Host "Cannot create the data folder $dataDir : $($_.Exception.Message)"
    exit 1
}

# ---- logging ----------------------------------------------------------------

function Write-ServerLog([string]$text) {
    try {
        $line = "[{0}] {1}" -f (Get-Date -Format "yyyy-MM-dd HH:mm:ss"), $text
        if ((Test-Path $logFile) -and ((Get-Item $logFile).Length -gt 1048576)) {
            Move-Item -Path $logFile -Destination ($logFile + ".old") -Force -ErrorAction SilentlyContinue
        }
        Add-Content -Path $logFile -Value $line -Encoding UTF8
    } catch { }
}

# ---- data file helpers -------------------------------------------------------

function Read-DbFile {
    if (-not (Test-Path $dbFile)) { return $null }
    try {
        $text = [System.IO.File]::ReadAllText($dbFile, [System.Text.Encoding]::UTF8)
        if ([string]::IsNullOrWhiteSpace($text)) { return $null }
        $null = $text | ConvertFrom-Json
        return $text
    } catch {
        # The main file is unreadable: fall back to the previous good copy rather than start empty.
        Write-ServerLog ("mr-barbers-db.json is unreadable: " + $_.Exception.Message)
        if (Test-Path $bakFile) {
            try {
                $text = [System.IO.File]::ReadAllText($bakFile, [System.Text.Encoding]::UTF8)
                $null = $text | ConvertFrom-Json
                Write-ServerLog "Using mr-barbers-db.bak instead."
                return $text
            } catch { }
        }
        return $null
    }
}

function Get-DbRev([string]$json) {
    if ([string]::IsNullOrEmpty($json)) { return 0 }
    try {
        $o = $json | ConvertFrom-Json
        if ($null -ne $o.rev) { return [long]$o.rev }
    } catch { }
    return 0
}

# Write the whole document: temp file, flush to the disk, then swap. Never leaves a partial file.
function Write-DbFile([string]$json) {
    $bytes = [System.Text.Encoding]::UTF8.GetBytes($json)
    $fs = [System.IO.File]::Open($tmpFile, [System.IO.FileMode]::Create, [System.IO.FileAccess]::Write, [System.IO.FileShare]::None)
    try {
        $fs.Write($bytes, 0, $bytes.Length)
        $fs.Flush($true)
    } finally {
        $fs.Close()
    }
    if (Test-Path $dbFile) {
        [System.IO.File]::Replace($tmpFile, $dbFile, $bakFile)
    } else {
        [System.IO.File]::Move($tmpFile, $dbFile)
    }
}

# One copy per day next to the data file; the newest 30 are kept.
function Backup-Daily {
    try {
        if (-not (Test-Path $dbFile)) { return }
        $today = Get-Date -Format "yyyy-MM-dd"
        $target = Join-Path $backupDir "mr-barbers-db-$today.json"
        if (-not (Test-Path $target)) {
            Copy-Item -Path $dbFile -Destination $target -Force
        }
        $files = @(Get-ChildItem -Path $backupDir -Filter "mr-barbers-db-*.json" | Sort-Object Name)
        if ($files.Count -gt 30) {
            $files | Select-Object -First ($files.Count - 30) | Remove-Item -Force -ErrorAction SilentlyContinue
        }
    } catch { }
}

# ---- HTTP helpers -----------------------------------------------------------

$script:reasons = @{
    200 = "OK"; 204 = "No Content"; 400 = "Bad Request"; 403 = "Forbidden"
    404 = "Not Found"; 405 = "Method Not Allowed"; 409 = "Conflict"
    413 = "Payload Too Large"; 500 = "Internal Server Error"
}

function Send-Response($stream, [int]$status, [string]$contentType, [byte[]]$body) {
    if ($null -eq $body) { $body = New-Object byte[] 0 }
    $reason = $script:reasons[$status]
    if (-not $reason) { $reason = "OK" }
    $head = "HTTP/1.1 $status $reason`r`n"
    if ($contentType) { $head += "Content-Type: $contentType`r`n" }
    $head += "Content-Length: $($body.Length)`r`n"
    $head += "Cache-Control: no-store`r`n"
    $head += "Access-Control-Allow-Origin: *`r`n"
    $head += "Connection: close`r`n`r`n"
    $headBytes = [System.Text.Encoding]::ASCII.GetBytes($head)
    $stream.Write($headBytes, 0, $headBytes.Length)
    if ($body.Length -gt 0) { $stream.Write($body, 0, $body.Length) }
    $stream.Flush()
}

function Send-Text($stream, [int]$status, [string]$text, [string]$contentType) {
    if ($null -eq $text) { $text = "" }
    Send-Response $stream $status $contentType ([System.Text.Encoding]::UTF8.GetBytes($text))
}

# Reads one HTTP request: request line, headers and body. Returns $null when the connection
# carried nothing (a browser preconnect) or the request was too large to trust.
function Read-Request($stream) {
    $buf = New-Object byte[] 16384
    $ms = New-Object System.IO.MemoryStream
    $headerEnd = -1
    while ($ms.Length -lt 65536) {
        $n = $stream.Read($buf, 0, $buf.Length)
        if ($n -le 0) { break }
        $ms.Write($buf, 0, $n)
        $arr = $ms.ToArray()
        for ($i = 3; $i -lt $arr.Length; $i++) {
            if ($arr[$i - 3] -eq 13 -and $arr[$i - 2] -eq 10 -and $arr[$i - 1] -eq 13 -and $arr[$i] -eq 10) {
                $headerEnd = $i + 1
                break
            }
        }
        if ($headerEnd -gt 0) { break }
    }
    if ($headerEnd -le 0) { return $null }

    $all = $ms.ToArray()
    $headerText = [System.Text.Encoding]::UTF8.GetString($all, 0, $headerEnd - 4)
    $lines = $headerText -split "`r`n"
    if ($lines.Length -lt 1 -or [string]::IsNullOrWhiteSpace($lines[0])) { return $null }
    $requestLine = $lines[0].Split(' ')
    if ($requestLine.Length -lt 2) { return $null }

    $headers = @{}
    for ($i = 1; $i -lt $lines.Length; $i++) {
        $idx = $lines[$i].IndexOf(':')
        if ($idx -gt 0) {
            $name = $lines[$i].Substring(0, $idx).Trim().ToLower()
            $value = $lines[$i].Substring($idx + 1).Trim()
            $headers[$name] = $value
        }
    }

    $contentLength = 0
    if ($headers.ContainsKey("content-length")) {
        $parsedLen = 0
        if ([int]::TryParse($headers["content-length"], [ref]$parsedLen)) { $contentLength = $parsedLen }
    }
    if ($contentLength -lt 0 -or $contentLength -gt 33554432) { return $null }

    $bodyMs = New-Object System.IO.MemoryStream
    if ($all.Length -gt $headerEnd) { $bodyMs.Write($all, $headerEnd, $all.Length - $headerEnd) }
    while ($bodyMs.Length -lt $contentLength) {
        $want = $contentLength - [int]$bodyMs.Length
        if ($want -gt $buf.Length) { $want = $buf.Length }
        $n = $stream.Read($buf, 0, $want)
        if ($n -le 0) { break }
        $bodyMs.Write($buf, 0, $n)
    }

    return @{
        Method  = $requestLine[0].ToUpper()
        Path    = $requestLine[1]
        Headers = $headers
        Body    = $bodyMs.ToArray()
    }
}

# ---- start ------------------------------------------------------------------

$dbText = Read-DbFile
$dbRev = Get-DbRev $dbText
Backup-Daily

$mimeTypes = @{
    ".html" = "text/html; charset=utf-8"
    ".js"   = "application/javascript; charset=utf-8"
    ".css"  = "text/css; charset=utf-8"
    ".json" = "application/json; charset=utf-8"
    ".png"  = "image/png"
    ".jpg"  = "image/jpeg"
    ".jpeg" = "image/jpeg"
    ".svg"  = "image/svg+xml"
    ".ico"  = "image/x-icon"
    ".webmanifest" = "application/manifest+json; charset=utf-8"
    ".txt"  = "text/plain; charset=utf-8"
    ".woff" = "font/woff"
    ".woff2" = "font/woff2"
    ".ttf"  = "font/ttf"
}

$listener = $null
try {
    $listener = New-Object System.Net.Sockets.TcpListener([System.Net.IPAddress]::Loopback, $Port)
    $listener.Start()
} catch {
    Write-ServerLog ("cannot listen on 127.0.0.1:" + $Port + " : " + $_.Exception.Message)
    Write-Host "Cannot listen on port $Port : $($_.Exception.Message)"
    exit 1
}

Write-ServerLog ("serving " + $root + " on http://localhost:" + $Port + "/ with data " + $dbFile)

while ($true) {
    $client = $null
    try {
        $client = $listener.AcceptTcpClient()
        $client.ReceiveTimeout = 8000
        $stream = $client.GetStream()

        # A browser opens idle "preconnect" sockets that never send a request. Wait briefly for
        # the first byte and drop the socket if nothing comes, so an idle socket cannot block
        # the next real request.
        $waited = 0
        while (-not $stream.DataAvailable -and $waited -lt 500) {
            Start-Sleep -Milliseconds 25
            $waited += 25
        }
        if (-not $stream.DataAvailable) { $client.Close(); continue }

        $req = Read-Request $stream
        if ($null -eq $req) { $client.Close(); continue }

        $urlPath = $req.Path
        $q = $urlPath.IndexOf('?')
        if ($q -ge 0) { $urlPath = $urlPath.Substring(0, $q) }
        try { $urlPath = [System.Uri]::UnescapeDataString($urlPath) } catch { }
        $urlPath = $urlPath.TrimStart('/')
        if ([string]::IsNullOrEmpty($urlPath)) { $urlPath = "index.html" }

        # Identity check used by scripts\launch.ps1: says this port is this app, which folder it
        # serves and which data file it uses. root is the cleaned absolute path; the launcher
        # cleans its own copy before comparing.
        if ($urlPath -eq "__mrbarber.json") {
            $info = @{ app = "mr-barbers"; root = $root; port = $Port; dataFile = $dbFile; version = 2 } | ConvertTo-Json -Compress
            Send-Text $stream 200 $info "application/json; charset=utf-8"
            $client.Close()
            continue
        }

        # ---- data API ----
        if ($urlPath -eq "api/db") {
            if ($req.Method -eq "GET") {
                if ([string]::IsNullOrEmpty($dbText)) {
                    Send-Response $stream 204 "" $null
                } else {
                    Send-Text $stream 200 $dbText "application/json; charset=utf-8"
                }
                $client.Close()
                continue
            }
            if ($req.Method -eq "PUT") {
                $body = [System.Text.Encoding]::UTF8.GetString($req.Body)
                $valid = $false
                $incomingRev = 0
                try {
                    $parsed = $body | ConvertFrom-Json
                    if ($null -ne $parsed) {
                        $valid = $true
                        $incomingRev = Get-DbRev $body
                    }
                } catch { $valid = $false }
                if (-not $valid) {
                    Send-Text $stream 400 '{"ok":false,"error":"invalid-json"}' "application/json; charset=utf-8"
                    $client.Close()
                    continue
                }
                # Two windows writing at once: the newer document wins and the other side takes it back.
                if ($incomingRev -lt $dbRev) {
                    Send-Text $stream 409 $dbText "application/json; charset=utf-8"
                    $client.Close()
                    continue
                }
                try {
                    Write-DbFile $body
                    $dbText = $body
                    $dbRev = $incomingRev
                    Backup-Daily
                    $ok = @{ ok = $true; rev = $dbRev; savedAt = (Get-Date).ToString("o"); bytes = [System.Text.Encoding]::UTF8.GetByteCount($body) } | ConvertTo-Json -Compress
                    Send-Text $stream 200 $ok "application/json; charset=utf-8"
                } catch {
                    Write-ServerLog ("save failed: " + $_.Exception.Message)
                    $err = @{ ok = $false; error = [string]$_.Exception.Message } | ConvertTo-Json -Compress
                    Send-Text $stream 500 $err "application/json; charset=utf-8"
                }
                $client.Close()
                continue
            }
            Send-Response $stream 405 "" $null
            $client.Close()
            continue
        }

        if ($urlPath -eq "api/health") {
            $backups = @()
            try { $backups = @(Get-ChildItem -Path $backupDir -Filter "mr-barbers-db-*.json" | Sort-Object Name | ForEach-Object { $_.Name }) } catch { }
            $size = 0
            if (Test-Path $dbFile) { $size = (Get-Item $dbFile).Length }
            $saved = ""
            if (Test-Path $dbFile) { $saved = (Get-Item $dbFile).LastWriteTime.ToString("o") }
            $health = @{
                app = "mr-barbers"
                port = $Port
                dataFile = $dbFile
                backupDir = $backupDir
                hasData = (-not [string]::IsNullOrEmpty($dbText))
                rev = $dbRev
                sizeBytes = $size
                savedAt = $saved
                backups = $backups
            } | ConvertTo-Json -Compress
            Send-Text $stream 200 $health "application/json; charset=utf-8"
            $client.Close()
            continue
        }

        if ($urlPath.StartsWith("api/")) {
            Send-Text $stream 404 '{"ok":false,"error":"not-found"}' "application/json; charset=utf-8"
            $client.Close()
            continue
        }

        # ---- static files ----
        $filePath = $null
        try {
            $filePath = [System.IO.Path]::GetFullPath((Join-Path $root $urlPath))
        } catch { $filePath = $null }
        if ($filePath -and -not $filePath.StartsWith($root, [System.StringComparison]::OrdinalIgnoreCase)) {
            Send-Response $stream 403 "" $null
            $client.Close()
            continue
        }
        if (-not $filePath -or -not (Test-Path $filePath -PathType Leaf)) {
            # Single-page app: anything that is not a file gets index.html.
            $filePath = Join-Path $root "index.html"
        }

        if (Test-Path $filePath -PathType Leaf) {
            $ext = [System.IO.Path]::GetExtension($filePath).ToLower()
            $contentType = $mimeTypes[$ext]
            if (-not $contentType) { $contentType = "application/octet-stream" }
            $bytes = [System.IO.File]::ReadAllBytes($filePath)
            Send-Response $stream 200 $contentType $bytes
        } else {
            Send-Text $stream 404 "Not found" "text/plain; charset=utf-8"
        }

        $client.Close()
    } catch {
        Write-ServerLog ("request failed: " + $_.Exception.Message)
        if ($client) { try { $client.Close() } catch { } }
    }
}
