# MR Barbers local server.
# Serves the built app from dist\ and keeps the salon data in ONE file on this machine,
# outside the browser:  %LOCALAPPDATA%\MRBarbers\mr-barbers-db.json
# Every save is written to a temporary file, flushed to disk, then swapped in with an atomic
# replace, so a crash, a kill or a power cut leaves either the previous file or the new one,
# never half a file. The previous version is kept as mr-barbers-db.bak, and one copy per day
# is kept in backups\.
param(
    [int]$Port = 5173,
    [string]$Root = "",
    [string]$DataDir = ""
)

$port = $Port
$root = $Root
if ([string]::IsNullOrEmpty($root)) {
    $root = Join-Path $PSScriptRoot "..\dist"
    if (-not (Test-Path $root)) {
        $root = Join-Path $PSScriptRoot "dist"
    }
}
$root = (Resolve-Path $root).Path.TrimEnd('\', '/')

# One data folder for every launch: shortcut, .bat, any folder the project was copied to.
if ([string]::IsNullOrEmpty($DataDir)) {
    if ($env:LOCALAPPDATA) { $DataDir = Join-Path $env:LOCALAPPDATA "MRBarbers" }
    elseif ($env:XDG_DATA_HOME) { $DataDir = Join-Path $env:XDG_DATA_HOME "MRBarbers" }
    elseif ($env:HOME) { $DataDir = Join-Path $env:HOME ".local/share/MRBarbers" }
    else { $DataDir = Join-Path $PSScriptRoot "..\data" }
}
$dataDir = $DataDir
$backupDir = Join-Path $dataDir "backups"
$dbFile = Join-Path $dataDir "mr-barbers-db.json"
$bakFile = Join-Path $dataDir "mr-barbers-db.bak"
$tmpFile = Join-Path $dataDir "mr-barbers-db.tmp"

try {
    if (-not (Test-Path $dataDir)) { New-Item -ItemType Directory -Path $dataDir -Force | Out-Null }
    if (-not (Test-Path $backupDir)) { New-Item -ItemType Directory -Path $backupDir -Force | Out-Null }
} catch {
    Write-Host "Cannot create the data folder $dataDir : $($_.Exception.Message)"
    exit 1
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
        if (Test-Path $bakFile) {
            try {
                $text = [System.IO.File]::ReadAllText($bakFile, [System.Text.Encoding]::UTF8)
                $null = $text | ConvertFrom-Json
                Write-Host "WARNING: mr-barbers-db.json was unreadable. Using mr-barbers-db.bak."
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
        $files = Get-ChildItem -Path $backupDir -Filter "mr-barbers-db-*.json" | Sort-Object Name
        if ($files.Count -gt 30) {
            $files | Select-Object -First ($files.Count - 30) | Remove-Item -Force -ErrorAction SilentlyContinue
        }
    } catch { }
}

function Send-Text($response, [int]$status, [string]$text, [string]$contentType) {
    $bytes = [System.Text.Encoding]::UTF8.GetBytes($text)
    $response.StatusCode = $status
    $response.ContentType = $contentType
    try { $response.Headers.Add("Cache-Control", "no-store") } catch { }
    $response.ContentLength64 = $bytes.Length
    $response.OutputStream.Write($bytes, 0, $bytes.Length)
    $response.OutputStream.Close()
}

function Send-Empty($response, [int]$status) {
    $response.StatusCode = $status
    try { $response.Headers.Add("Cache-Control", "no-store") } catch { }
    $response.ContentLength64 = 0
    $response.OutputStream.Close()
}

function Read-Body($request) {
    $len = $request.ContentLength64
    if ($len -gt 0) {
        $buf = New-Object byte[] $len
        $read = 0
        while ($read -lt $len) {
            $n = $request.InputStream.Read($buf, $read, $len - $read)
            if ($n -le 0) { break }
            $read += $n
        }
        return [System.Text.Encoding]::UTF8.GetString($buf, 0, $read)
    }
    $reader = New-Object System.IO.StreamReader($request.InputStream, [System.Text.Encoding]::UTF8)
    $text = $reader.ReadToEnd()
    $reader.Close()
    return $text
}

# ---- start ------------------------------------------------------------------

$dbText = Read-DbFile
$dbRev = Get-DbRev $dbText
Backup-Daily

$listener = New-Object System.Net.HttpListener
$listener.Prefixes.Add("http://localhost:$port/")
# Also answer on the literal loopback address, so either address works.
try { $listener.Prefixes.Add("http://127.0.0.1:$port/") } catch { }

try {
    $listener.Start()
} catch {
    # Port is held by another program: say so and exit with an error (scripts\launch.ps1 picks another port)
    Write-Host "Cannot listen on port $port : $($_.Exception.Message)"
    exit 1
}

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
    ".woff2"= "font/woff2"
    ".ttf"  = "font/ttf"
}

while ($listener.IsListening) {
    try {
        $context = $listener.GetContext()
        $request = $context.Request
        $response = $context.Response

        $urlPath = $request.Url.LocalPath.TrimStart('/')
        if ([string]::IsNullOrEmpty($urlPath) -or $urlPath -eq "/") {
            $urlPath = "index.html"
        }

        # Identity check used by scripts\launch.ps1: tells it this port is this app, which folder it serves and which data file it uses.
        if ($urlPath -eq "__mrbarber.json") {
            $info = @{ app = "mr-barbers"; root = $root; port = $port; dataFile = $dbFile } | ConvertTo-Json -Compress
            Send-Text $response 200 $info "application/json; charset=utf-8"
            continue
        }

        # ---- data API ----
        if ($urlPath -eq "api/db") {
            if ($request.HttpMethod -eq "GET") {
                if ([string]::IsNullOrEmpty($dbText)) { Send-Empty $response 204 }
                else { Send-Text $response 200 $dbText "application/json; charset=utf-8" }
                continue
            }
            if ($request.HttpMethod -eq "PUT") {
                $body = Read-Body $request
                $incomingRev = 0
                $valid = $false
                try {
                    $parsed = $body | ConvertFrom-Json
                    if ($null -ne $parsed) {
                        $valid = $true
                        $incomingRev = Get-DbRev $body
                    }
                } catch { $valid = $false }
                if (-not $valid) {
                    Send-Text $response 400 '{"ok":false,"error":"invalid-json"}' "application/json; charset=utf-8"
                    continue
                }
                # Two windows writing at once: the newer document wins and the other side takes it back.
                if ($incomingRev -lt $dbRev) {
                    Send-Text $response 409 $dbText "application/json; charset=utf-8"
                    continue
                }
                try {
                    Write-DbFile $body
                    $dbText = $body
                    $dbRev = $incomingRev
                    Backup-Daily
                    $ok = @{ ok = $true; rev = $dbRev; savedAt = (Get-Date).ToString("o"); bytes = [System.Text.Encoding]::UTF8.GetByteCount($body) } | ConvertTo-Json -Compress
                    Send-Text $response 200 $ok "application/json; charset=utf-8"
                } catch {
                    $err = @{ ok = $false; error = [string]$_.Exception.Message } | ConvertTo-Json -Compress
                    Send-Text $response 500 $err "application/json; charset=utf-8"
                }
                continue
            }
            Send-Empty $response 405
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
                port = $port
                dataFile = $dbFile
                backupDir = $backupDir
                hasData = (-not [string]::IsNullOrEmpty($dbText))
                rev = $dbRev
                sizeBytes = $size
                savedAt = $saved
                backups = $backups
            } | ConvertTo-Json -Compress
            Send-Text $response 200 $health "application/json; charset=utf-8"
            continue
        }

        if ($urlPath.StartsWith("api/")) {
            Send-Text $response 404 '{"ok":false,"error":"not-found"}' "application/json; charset=utf-8"
            continue
        }

        # ---- static files ----
        $filePath = Join-Path $root $urlPath
        if (-not (Test-Path $filePath -PathType Leaf)) {
            $filePath = Join-Path $root "index.html"
        }

        if (Test-Path $filePath -PathType Leaf) {
            $ext = [System.IO.Path]::GetExtension($filePath).ToLower()
            $contentType = $mimeTypes[$ext]
            if (-not $contentType) { $contentType = "application/octet-stream" }
            $response.ContentType = $contentType
            $response.Headers.Add("Access-Control-Allow-Origin", "*")
            # never let the browser keep an old build after an update
            $response.Headers.Add("Cache-Control", "no-store")

            $bytes = [System.IO.File]::ReadAllBytes($filePath)
            $response.ContentLength64 = $bytes.Length
            $response.OutputStream.Write($bytes, 0, $bytes.Length)
            $response.OutputStream.Close()
        } else {
            $response.StatusCode = 404
            $response.OutputStream.Close()
        }
    } catch {
        # Keep listening on minor errors
    }
}
