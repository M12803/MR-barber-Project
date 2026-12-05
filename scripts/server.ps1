param(
    [int]$Port = 5173,
    [string]$Root = ""
)

$port = $Port
$root = $Root
if ([string]::IsNullOrEmpty($root)) {
    $root = Join-Path $PSScriptRoot "..\dist"
    if (-not (Test-Path $root)) {
        $root = Join-Path $PSScriptRoot "dist"
    }
}
$root = (Resolve-Path $root).Path.TrimEnd('\')

$listener = New-Object System.Net.HttpListener
$listener.Prefixes.Add("http://localhost:$port/")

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

        # Identity check used by scripts\launch.ps1: tells it this port is this app, and which folder it serves.
        if ($urlPath -eq "__mrbarber.json") {
            $info = @{ app = "mr-barbers"; root = $root; port = $port } | ConvertTo-Json -Compress
            $infoBytes = [System.Text.Encoding]::UTF8.GetBytes($info)
            $response.ContentType = "application/json; charset=utf-8"
            $response.Headers.Add("Cache-Control", "no-store")
            $response.ContentLength64 = $infoBytes.Length
            $response.OutputStream.Write($infoBytes, 0, $infoBytes.Length)
            $response.OutputStream.Close()
            continue
        }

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
        } else {
            $response.StatusCode = 404
        }
        $response.OutputStream.Close()
    } catch {
        # Keep listening on minor errors
    }
}
