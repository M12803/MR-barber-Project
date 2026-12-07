# Starts the MR Barbers server (if needed) and opens the app in its own window.
# Used by the desktop shortcut (silent) and by START.bat / تشغيل_الصالون.bat (visible, for troubleshooting).
# It never opens a browser on a server it has not identified as this app, it waits until the
# app really answers before opening the window, and it always says which address it opened.
param(
    [int]$BasePort = 5173,
    [int]$MaxTries = 10,
    [switch]$Silent,
    [switch]$NoBrowser,
    [string]$DataDir = ""
)

# ---- folders ----------------------------------------------------------------

$here = $PSScriptRoot
$projectRoot = Split-Path -Parent $here

# Every path is resolved from the script's own folder, never from the current directory, so the
# app works no matter where it is started from (shortcut, .bat, another folder).
function Normalize-Path([string]$path) {
    if ([string]::IsNullOrEmpty($path)) { return "" }
    $full = $path
    try { $full = [System.IO.Path]::GetFullPath($path) } catch { }
    return $full.TrimEnd([char[]]@('\', '/'))
}

$root = Normalize-Path (Join-Path $projectRoot "dist")
if (-not (Test-Path $root)) { $root = Normalize-Path (Join-Path $here "dist") }
if (-not (Test-Path $root)) {
    Write-Host ""
    Write-Host "ERROR: the built app folder dist was not found next to scripts."
    Write-Host "Expected: $root"
    Write-Host "Extract the whole ZIP (Code > Download ZIP), do not run it from inside the ZIP."
    if (-not $Silent) { Read-Host "Press Enter to close" }
    exit 1
}

$serverScript = Join-Path $here "server.ps1"
if (-not (Test-Path $serverScript)) {
    Write-Host ""
    Write-Host "ERROR: scripts\server.ps1 is missing. The project was not extracted completely."
    if (-not $Silent) { Read-Host "Press Enter to close" }
    exit 1
}

# The one data folder every launch uses (the server defaults to the same place).
if ([string]::IsNullOrEmpty($DataDir)) {
    if ($env:LOCALAPPDATA) { $DataDir = Join-Path $env:LOCALAPPDATA "MRBarbers" }
    elseif ($env:HOME) { $DataDir = Join-Path $env:HOME ".local/share/MRBarbers" }
    else { $DataDir = Join-Path $projectRoot "data" }
}
$dataDir = Normalize-Path $DataDir
$logDir = $dataDir
try {
    if (-not (Test-Path $logDir)) { New-Item -ItemType Directory -Path $logDir -Force | Out-Null }
} catch { }
$logFile = Join-Path $logDir "launcher.log"
$serverLog = Join-Path $logDir "server.log"

# ---- logging and messages ---------------------------------------------------

function Write-Log([string]$text) {
    try {
        $line = "[{0}] {1}" -f (Get-Date -Format "yyyy-MM-dd HH:mm:ss"), $text
        Add-Content -Path $logFile -Value $line -Encoding UTF8
    } catch { }
}

function Get-LogTail([string]$path, [int]$count) {
    try {
        if (-not (Test-Path $path)) { return "" }
        $lines = @(Get-Content -Path $path -Tail $count -ErrorAction SilentlyContinue)
        return ($lines -join " | ")
    } catch { return "" }
}

function Show-Box([string]$message, [int]$icon) {
    try {
        $ws = New-Object -ComObject WScript.Shell
        $ws.Popup($message, 0, "صالون محمد رمضان", $icon) | Out-Null
    } catch { }
}

function Fail([string]$message) {
    $tail = Get-LogTail $serverLog 4
    if (-not $tail) { $tail = Get-LogTail (Join-Path $dataDir "server-err.log") 4 }
    if (-not $tail) { $tail = Get-LogTail (Join-Path $dataDir "server-out.log") 4 }
    Write-Log ("ERROR: " + $message)
    if ($tail) { Write-Log ("server log: " + $tail) }
    $full = $message
    if ($tail) { $full = $message + "`n`n" + "آخر سطور من سجل السيرفر:" + "`n" + $tail }
    $full = $full + "`n`nالسجلات هنا:" + "`n" + $logFile
    if ($Silent) {
        Show-Box $full 16
    } else {
        Write-Host ""
        Write-Host "ERROR: $message"
        if ($tail) { Write-Host "server log: $tail" }
        Write-Host "Logs: $logFile"
        Read-Host "Press Enter to close"
    }
    exit 1
}

function Show-Warning([string]$message) {
    Write-Log ("WARNING: " + $message)
    if ($Silent) {
        Show-Box $message 48
    } else {
        Write-Host ""
        Write-Host "WARNING: $message"
    }
}

# ---- talking to the port ----------------------------------------------------

# Works on Windows and anywhere else: a port is listening when a TCP connect succeeds.
function Test-PortListening([int]$port) {
    $client = New-Object System.Net.Sockets.TcpClient
    try {
        $async = $client.BeginConnect("127.0.0.1", $port, $null, $null)
        $ok = $async.AsyncWaitHandle.WaitOne(600)
        if (-not $ok) { return $false }
        $client.EndConnect($async)
        return $true
    } catch {
        return $false
    } finally {
        try { $client.Close() } catch { }
    }
}

function Invoke-Text([string]$url) {
    try {
        $resp = Invoke-WebRequest -Uri $url -UseBasicParsing -TimeoutSec 3
        return [string]$resp.Content
    } catch {
        return $null
    }
}

# 'free' = nothing listens. 'app' = this app's server (Root says which folder). 'other' = anything else.
function Get-PortState([int]$port) {
    if (-not (Test-PortListening $port)) { return @{ State = "free"; Root = "" } }
    $text = Invoke-Text ("http://127.0.0.1:" + $port + "/__mrbarber.json")
    if ($text) {
        try {
            $info = $text | ConvertFrom-Json
            if ($info.app -eq "mr-barbers") { return @{ State = "app"; Root = (Normalize-Path ([string]$info.root)) } }
        } catch { }
    }
    return @{ State = "other"; Root = "" }
}

# Stops a leftover server of this app (its command line contains server.ps1) that holds the port.
# Never touches other programs. Windows only; elsewhere the launcher simply uses another port.
function Stop-OurServerOnPort([int]$port) {
    if ($env:OS -ne "Windows_NT") { return $false }
    $stopped = $false
    try {
        $conns = Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction Stop
        foreach ($c in $conns) {
            $proc = Get-CimInstance Win32_Process -Filter "ProcessId=$($c.OwningProcess)" -ErrorAction Stop
            if ($proc -and $proc.CommandLine -match "server\.ps1") {
                Stop-Process -Id $proc.ProcessId -Force -ErrorAction Stop
                $stopped = $true
            }
        }
    } catch { }
    if ($stopped) { Start-Sleep -Milliseconds 800 }
    return $stopped
}

# Starts the server and waits until it answers as THIS app serving THIS folder.
# The comparison cleans both sides first: a path like C:\x\scripts\..\dist and C:\x\dist are
# the same folder, and the old code compared the two as raw text, so it never matched.
function Start-OurServer([int]$port) {
    $psExe = (Get-Process -Id $PID).Path
    $serverArgs = @(
        "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", "`"$serverScript`"",
        "-Port", "$port", "-Root", "`"$root`"", "-DataDir", "`"$dataDir`""
    )
    $proc = $null
    try {
        $outLog = Join-Path $dataDir "server-out.log"
        $errLog = Join-Path $dataDir "server-err.log"
        $startArgs = @{
            FilePath = $psExe
            ArgumentList = $serverArgs
            WorkingDirectory = $projectRoot
            PassThru = $true
            RedirectStandardOutput = $outLog
            RedirectStandardError = $errLog
        }
        if ($env:OS -eq "Windows_NT") { $startArgs["WindowStyle"] = "Hidden" }
        $proc = Start-Process @startArgs
    } catch {
        Write-Log ("could not start the server: " + $_.Exception.Message)
        return @{ Ok = $false; Reason = ("could not start PowerShell: " + $_.Exception.Message) }
    }
    for ($i = 0; $i -lt 40; $i++) {
        Start-Sleep -Milliseconds 400
        $s = Get-PortState $port
        if ($s.State -eq "app" -and $s.Root -ieq $root) { return @{ Ok = $true; Reason = "" } }
        if ($proc -and $proc.HasExited -and $s.State -ne "app") {
            $code = ""
            try { $code = [string]$proc.ExitCode } catch { }
            return @{ Ok = $false; Reason = ("the server stopped right after starting (exit code " + $code + ")") }
        }
    }
    return @{ Ok = $false; Reason = "the server started but did not answer as this app within 16 seconds" }
}

# True only when the app page itself answers: the window must never open on a blank or error page.
function Test-AppPage([int]$port) {
    $html = Invoke-Text ("http://127.0.0.1:" + $port + "/")
    if (-not $html) { return $false }
    return ($html -match 'id="root"')
}

function Wait-AppPage([int]$port) {
    for ($i = 0; $i -lt 30; $i++) {
        if (Test-AppPage $port) { return $true }
        Start-Sleep -Milliseconds 400
    }
    return $false
}

function Find-Browser([string]$name) {
    if ($env:OS -ne "Windows_NT") { return $null }
    $dirs = @()
    if ($name -eq "msedge") {
        $dirs = @("$env:ProgramFiles\Microsoft\Edge\Application", "${env:ProgramFiles(x86)}\Microsoft\Edge\Application", "$env:LOCALAPPDATA\Microsoft\Edge\Application")
    } else {
        $dirs = @("$env:ProgramFiles\Google\Chrome\Application", "${env:ProgramFiles(x86)}\Google\Chrome\Application", "$env:LOCALAPPDATA\Google\Chrome\Application")
    }
    foreach ($d in $dirs) {
        if ([string]::IsNullOrEmpty($d)) { continue }
        $exe = Join-Path $d $(if ($name -eq "msedge") { "msedge.exe" } else { "chrome.exe" })
        if (Test-Path $exe) { return $exe }
    }
    return $null
}

# ---- pick a port -------------------------------------------------------------

Write-Log ("start: root=" + $root + " data=" + $dataDir)

$chosen = 0
$note = ""
$replaced = $false
for ($i = 0; $i -lt $MaxTries; $i++) {
    $port = $BasePort + $i
    $s = Get-PortState $port
    if ($s.State -eq "app" -and $s.Root -ieq $root) {
        $chosen = $port; $note = "البرنامج كان شغال من الفولدر ده. بفتحه."; break
    }
    if ($s.State -eq "free") {
        $started = Start-OurServer $port
        if ($started.Ok) { $chosen = $port; $note = "شغّلت سيرفر البرنامج من الفولدر ده."; break }
        # A free port that cannot start the server means the server itself failed: say why instead
        # of trying ten ports and printing a generic message.
        Fail ("السيرفر مش قادر يشتغل. " + $started.Reason + "`n`nاتأكد إنك فكيت الضغط كامل في فولدر ثابت، وإن فولدر dist وscripts موجودين جوه الفولدر.")
    }
    # Held by an older server of this app (or another copy of the folder): replace it, so the
    # address and the saved data stay the same.
    if (Stop-OurServerOnPort $port) {
        $started = Start-OurServer $port
        if ($started.Ok) {
            $chosen = $port; $replaced = $true
            $note = "كان في نسخة قديمة من سيرفر البرنامج شغالة على البورت ده. قفلتها وشغّلت السيرفر من الفولدر الحالي."
            break
        }
        Fail ("كان في نسخة قديمة من البرنامج على البورت " + $port + " وقفلتها، بس السيرفر الجديد مش قادر يشتغل. " + $started.Reason)
    }
    # Held by another program: try the next port.
}

if ($chosen -eq 0) {
    Fail ("مش قادر أشغّل البرنامج. البورتات من " + $BasePort + " لـ " + ($BasePort + $MaxTries - 1) + " كلها مشغولة أو مقفولة. اقفل البرامج اللي شغالة في الخلفية وجرب تاني.")
}

$url = "http://localhost:$chosen"

# Wait for the app itself before opening a window.
if (-not (Wait-AppPage $chosen)) {
    Fail ("السيرفر اشتغل على " + $url + " بس صفحة البرنامج مش بترد. شغّل scripts\stop-server.bat ثم حاول تاني.")
}

# ---- open it in its own window ------------------------------------------------

$opened = $false
$how = "no browser opened"
if (-not $NoBrowser) {
    $edge = Find-Browser "msedge"
    if ($edge) {
        try { Start-Process -FilePath $edge -ArgumentList ("--app=" + $url); $opened = $true; $how = "Edge app mode" } catch { $opened = $false }
    }
    if (-not $opened) {
        $chrome = Find-Browser "chrome"
        if ($chrome) {
            try { Start-Process -FilePath $chrome -ArgumentList ("--app=" + $url); $opened = $true; $how = "Chrome app mode" } catch { $opened = $false }
        }
    }
    if (-not $opened) {
        try { Start-Process $url; $opened = $true; $how = "default browser" } catch { $how = "could not open a browser" }
    }
}

Write-Log ($note + " Opened: " + $url + "  (serving " + $root + ", data " + $dataDir + ", browser: " + $how + ")")

if ($chosen -ne $BasePort) {
    Show-Warning ("البورت " + $BasePort + " مشغول ببرنامج تاني، فالبرنامج فتح على " + $url + ". البيانات بتتحفظ في ملف على الجهاز ومش مربوطة بالعنوان، فمفيش حاجة هتضيع، بس الأفضل تقفل البرنامج التاني وتشغّل الاختصار تاني.")
}

if ($replaced) {
    Show-Warning ("كان في نسخة قديمة من البرنامج شغالة. قفلتها وشغّلت النسخة الجديدة من الفولدر الحالي على " + $url + ". البيانات زي ما هي.")
}

if (-not $Silent) {
    Write-Host ""
    Write-Host "===================================================="
    Write-Host $note
    Write-Host "Opened: $url"
    Write-Host "Serving folder: $root"
    Write-Host "Data file: $(Join-Path $dataDir 'mr-barbers-db.json')"
    Write-Host "Logs: $(Join-Path $dataDir 'launcher.log')"
    Write-Host "===================================================="
    Start-Sleep -Seconds 8
}
