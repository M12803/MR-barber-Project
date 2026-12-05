# Starts the MR Barbers server (if needed) and opens the app in its own window.
# Used by the desktop shortcut (silent) and by تشغيل_الصالون.bat (visible, for troubleshooting).
# It never opens a browser on a server it has not identified as this app, it waits until the
# app really answers before opening the window, and it always says which address it opened.
param(
    [int]$BasePort = 5173,
    [int]$MaxTries = 10,
    [switch]$Silent,
    [string]$DataDir = ""
)

$here = $PSScriptRoot
$root = Join-Path $here "..\dist"
if (-not (Test-Path $root)) { $root = Join-Path $here "dist" }
$serverScript = Join-Path $here "server.ps1"

# The one data folder every launch uses (the server defaults to the same place).
if ([string]::IsNullOrEmpty($DataDir)) {
    if ($env:LOCALAPPDATA) { $DataDir = Join-Path $env:LOCALAPPDATA "MRBarbers" }
    elseif ($env:HOME) { $DataDir = Join-Path $env:HOME ".local/share/MRBarbers" }
    else { $DataDir = Join-Path $here "..\data" }
}
$logDir = $DataDir
try {
    if (-not (Test-Path $logDir)) { New-Item -ItemType Directory -Path $logDir -Force | Out-Null }
} catch { }
$logFile = Join-Path $logDir "launcher.log"

function Write-Log([string]$text) {
    try {
        $line = "[{0}] {1}" -f (Get-Date -Format "yyyy-MM-dd HH:mm:ss"), $text
        Add-Content -Path $logFile -Value $line -Encoding UTF8
    } catch { }
}

function Fail([string]$message) {
    Write-Log ("ERROR: " + $message)
    if ($Silent) {
        try {
            $ws = New-Object -ComObject WScript.Shell
            $ws.Popup($message, 0, "صالون محمد رمضان", 16) | Out-Null
        } catch { }
    } else {
        Write-Host ""
        Write-Host "ERROR: $message"
        Read-Host "Press Enter to close"
    }
    exit 1
}

function Show-Warning([string]$message) {
    Write-Log ("WARNING: " + $message)
    if ($Silent) {
        try {
            $ws = New-Object -ComObject WScript.Shell
            $ws.Popup($message, 0, "صالون محمد رمضان", 48) | Out-Null
        } catch { }
    } else {
        Write-Host ""
        Write-Host "WARNING: $message"
    }
}

function Test-PortListening([int]$port) {
    $listeners = [System.Net.NetworkInformation.IPGlobalProperties]::GetIPGlobalProperties().GetActiveTcpListeners()
    foreach ($l in $listeners) { if ($l.Port -eq $port) { return $true } }
    return $false
}

function Invoke-Text([string]$url) {
    try {
        $req = [System.Net.HttpWebRequest]::Create($url)
        $req.Timeout = 2000
        $resp = $req.GetResponse()
        $reader = New-Object System.IO.StreamReader($resp.GetResponseStream())
        $text = $reader.ReadToEnd()
        $reader.Close()
        $resp.Close()
        return $text
    } catch {
        return $null
    }
}

# 'free' = nothing listens. 'app' = this app's server (Root says which folder). 'other' = anything else.
function Get-PortState([int]$port) {
    if (-not (Test-PortListening $port)) { return @{ State = "free"; Root = "" } }
    $text = Invoke-Text "http://localhost:$port/__mrbarber.json"
    if ($text) {
        try {
            $info = $text | ConvertFrom-Json
            if ($info.app -eq "mr-barbers") { return @{ State = "app"; Root = [string]$info.root } }
        } catch { }
    }
    return @{ State = "other"; Root = "" }
}

# Stops a leftover server of this app (its command line contains server.ps1) that holds the port. Never touches other programs.
function Stop-OurServerOnPort([int]$port) {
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
    if ($stopped) { Start-Sleep -Milliseconds 1000 }
    return $stopped
}

function Start-OurServer([int]$port) {
    # The PowerShell that is running this script (works even when PowerShell is not on PATH).
    $psExe = (Get-Process -Id $PID).Path
    $serverArgs = @("-NoProfile", "-ExecutionPolicy", "Bypass", "-File", "`"$serverScript`"", "-Port", "$port", "-Root", "`"$root`"", "-DataDir", "`"$DataDir`"")
    try {
        $startArgs = @{ FilePath = $psExe; ArgumentList = $serverArgs }
        if ($env:OS -eq "Windows_NT") { $startArgs["WindowStyle"] = "Hidden" }
        Start-Process @startArgs | Out-Null
    } catch {
        Write-Log ("could not start the server: " + $_.Exception.Message)
        return $false
    }
    for ($i = 0; $i -lt 24; $i++) {
        Start-Sleep -Milliseconds 500
        $s = Get-PortState $port
        if ($s.State -eq "app" -and $s.Root.TrimEnd([char[]]@('\','/')) -ieq $root) { return $true }
    }
    return $false
}

# True only when the app page itself answers: the window must never open on a blank or error page.
function Test-AppPage([int]$port) {
    $html = Invoke-Text "http://localhost:$port/"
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
    $dirs = @()
    if ($name -eq "msedge") {
        $dirs = @("$env:ProgramFiles\Microsoft\Edge\Application", "${env:ProgramFiles(x86)}\Microsoft\Edge\Application", "$env:LOCALAPPDATA\Microsoft\Edge\Application")
    } else {
        $dirs = @("$env:ProgramFiles\Google\Chrome\Application", "${env:ProgramFiles(x86)}\Google\Chrome\Application", "$env:LOCALAPPDATA\Google\Chrome\Application")
    }
    foreach ($d in $dirs) {
        if ([string]::IsNullOrEmpty($d)) { continue }
        if ($d.StartsWith("\\")) { continue }
        $exe = Join-Path $d $(if ($name -eq "msedge") { "msedge.exe" } else { "chrome.exe" })
        if (Test-Path $exe) { return $exe }
    }
    return $null
}

# ---- pick a port -------------------------------------------------------------

$chosen = 0
$note = ""
$replaced = $false
for ($i = 0; $i -lt $MaxTries; $i++) {
    $port = $BasePort + $i
    $s = Get-PortState $port
    if ($s.State -eq "app" -and $s.Root.TrimEnd([char[]]@('\','/')) -ieq $root) {
        $chosen = $port; $note = "البرنامج كان شغال من الفولدر ده. بفتحه."; break
    }
    if ($s.State -eq "free") {
        if (Start-OurServer $port) { $chosen = $port; $note = "شغّلت سيرفر البرنامج من الفولدر ده."; break }
        # A free port that cannot start the server means the server itself failed: say so instead of trying 10 ports.
        Fail "السيرفر مش قادر يشتغل. اتأكد إن ملفات المشروع كاملة (فولدر scripts وفولدر dist)، وشغّل تشغيل_الصالون.bat عشان تشوف الرسالة."
    }
    # Held by an older server of this app (or another copy of the folder): replace it, so the address and the saved data stay the same.
    if (Stop-OurServerOnPort $port) {
        if (Start-OurServer $port) {
            $chosen = $port; $replaced = $true
            $note = "كان في نسخة قديمة من سيرفر البرنامج شغالة على البورت ده. قفلتها وشغّلت السيرفر من الفولدر الحالي."
            break
        }
    }
    # Held by another program: try the next port.
}

if ($chosen -eq 0) {
    Fail "مش قادر أشغّل البرنامج. البورتات من $BasePort لـ $($BasePort + $MaxTries - 1) كلها مشغولة أو مقفولة."
}

$url = "http://localhost:$chosen"

# Wait for the app itself before opening a window.
if (-not (Wait-AppPage $chosen)) {
    Fail "السيرفر اشتغل على $url بس صفحة البرنامج مش بترد. اقفل البرنامج وشغّله تاني، ولو المشكلة فضلت شغّل ملف scripts\stop-server.bat ثم حاول تاني."
}

# ---- open it in its own window -------------------------------------------------

$opened = $false
$edge = Find-Browser "msedge"
if ($edge) {
    try { Start-Process -FilePath $edge -ArgumentList "--app=$url"; $opened = $true } catch { $opened = $false }
}
if (-not $opened) {
    $chrome = Find-Browser "chrome"
    if ($chrome) {
        try { Start-Process -FilePath $chrome -ArgumentList "--app=$url"; $opened = $true } catch { $opened = $false }
    }
}
if (-not $opened) {
    try { Start-Process $url; $opened = $true } catch { }
}

Write-Log "$note Opened: $url  (serving $root, data $DataDir)"
Write-Log ("browser: " + $(if ($edge) { "Edge app mode" } elseif ($opened) { "Chrome app mode" } else { "default browser" }))

if ($chosen -ne $BasePort) {
    Show-Warning "البورت $BasePort مشغول ببرنامج تاني، فالبرنامج فتح على $url. البيانات بتتحفظ في ملف على الجهاز ومش مربوطة بالعنوان، فمفيش حاجة هتضيع، بس الأفضل تقفل البرنامج التاني وتشغّل الاختصار تاني."
}

if ($replaced) {
    Show-Warning "كان في نسخة قديمة من البرنامج شغالة. قفلتها وشغّلت النسخة الجديدة من الفولدر الحالي على $url. البيانات زي ما هي."
}

if (-not $Silent) {
    Write-Host ""
    Write-Host "===================================================="
    Write-Host $note
    Write-Host "Opened: $url"
    Write-Host "Serving folder: $root"
    Write-Host "Data file: $(Join-Path $DataDir 'mr-barbers-db.json')"
    Write-Host "===================================================="
    Start-Sleep -Seconds 10
}
