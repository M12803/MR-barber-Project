# Starts the MR Barbers server (if needed) and opens the app. Used by the launcher .bat in the project root.
# It never opens a browser on a server it has not identified as this app, and it always prints the address it opened.
param(
    [int]$BasePort = 5173,
    [int]$MaxTries = 10
)

$here = $PSScriptRoot
$root = Join-Path $here "..\dist"
if (-not (Test-Path $root)) { $root = Join-Path $here "dist" }
if (-not (Test-Path $root)) {
    Write-Host "ERROR: the 'dist' folder was not found next to this project. Download the project again."
    Read-Host "Press Enter to close"
    exit 1
}
$root = (Resolve-Path $root).Path.TrimEnd('\')
$serverScript = Join-Path $here "server.ps1"

function Test-PortListening([int]$port) {
    $listeners = [System.Net.NetworkInformation.IPGlobalProperties]::GetIPGlobalProperties().GetActiveTcpListeners()
    foreach ($l in $listeners) { if ($l.Port -eq $port) { return $true } }
    return $false
}

# 'free' = nothing listens. 'app' = this app's server (Root says which folder). 'other' = anything else, including an old server of this app.
function Get-PortState([int]$port) {
    if (-not (Test-PortListening $port)) { return @{ State = "free"; Root = "" } }
    try {
        $req = [System.Net.HttpWebRequest]::Create("http://localhost:$port/__mrbarber.json")
        $req.Timeout = 2000
        $resp = $req.GetResponse()
        $reader = New-Object System.IO.StreamReader($resp.GetResponseStream())
        $text = $reader.ReadToEnd()
        $reader.Close(); $resp.Close()
        $info = $text | ConvertFrom-Json
        if ($info.app -eq "mr-barbers") { return @{ State = "app"; Root = [string]$info.root } }
    } catch { }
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
    Start-Process -FilePath "powershell" -WindowStyle Hidden -ArgumentList @(
        "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", "`"$serverScript`"", "-Port", "$port", "-Root", "`"$root`""
    ) | Out-Null
    for ($i = 0; $i -lt 20; $i++) {
        Start-Sleep -Milliseconds 500
        $s = Get-PortState $port
        if ($s.State -eq "app" -and $s.Root.TrimEnd('\') -ieq $root) { return $true }
    }
    return $false
}

$chosen = 0
$note = ""
for ($i = 0; $i -lt $MaxTries; $i++) {
    $port = $BasePort + $i
    $s = Get-PortState $port
    if ($s.State -eq "app" -and $s.Root.TrimEnd('\') -ieq $root) {
        $chosen = $port; $note = "The app was already running from this folder. Opening it."; break
    }
    if ($s.State -eq "free") {
        if (Start-OurServer $port) { $chosen = $port; $note = "Started the app server from this folder."; break }
        continue
    }
    # Held by an older server of this app (or another copy of the folder): replace it so the address and your saved data stay the same.
    if (Stop-OurServerOnPort $port) {
        if (Start-OurServer $port) { $chosen = $port; $note = "An older copy of the app server was running on this port. It was stopped and the server from THIS folder was started."; break }
    }
    # Held by another program: try the next port.
}

if ($chosen -eq 0) {
    Write-Host "ERROR: could not start the app. Ports $BasePort to $($BasePort + $MaxTries - 1) are all in use or blocked."
    Read-Host "Press Enter to close"
    exit 1
}

$url = "http://localhost:$chosen"
$opened = $false
try { Start-Process -FilePath "msedge" -ArgumentList "--app=$url"; $opened = $true } catch { }
if (-not $opened) { try { Start-Process -FilePath "chrome" -ArgumentList "--app=$url"; $opened = $true } catch { } }
if (-not $opened) { Start-Process $url }

Write-Host ""
Write-Host "===================================================="
Write-Host $note
Write-Host "Opened: $url"
Write-Host "Serving folder: $root"
if ($chosen -ne $BasePort) {
    Write-Host ""
    Write-Host "WARNING: port $BasePort is used by another program, so the app opened on port $chosen."
    Write-Host "Saved data belongs to the address. This address starts EMPTY and does not show the data saved at http://localhost:$BasePort."
    Write-Host "To keep your data: close the program that uses port $BasePort and run this launcher again, or take a backup in Settings at the old address and restore it here."
}
Write-Host "===================================================="
Start-Sleep -Seconds 10
