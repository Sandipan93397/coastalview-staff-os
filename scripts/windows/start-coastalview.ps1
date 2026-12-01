# Coastal View OS — Windows Reception PC Launcher (Option 2: Free Cloudflare Tunnel)
# Usage:
#   powershell -ExecutionPolicy Bypass -File scripts\windows\start-coastalview.ps1

$ErrorActionPreference = "Stop"
$RepoRoot = Resolve-Path (Join-Path $PSScriptRoot "..\..")
Set-Location $RepoRoot

$EnvFile = Join-Path $RepoRoot ".env.windows.local"
if (-not (Test-Path $EnvFile)) {
    Write-Host "ERROR: Missing $EnvFile" -ForegroundColor Red
    Write-Host "Copy .env.production.example to .env.windows.local and fill in your local PostgreSQL + secret values first." -ForegroundColor Yellow
    exit 1
}

# Load .env.windows.local into current process environment
Get-Content $EnvFile | ForEach-Object {
    $line = $_.Trim()
    if ($line -and -not $line.StartsWith("#") -and $line.Contains("=")) {
        $parts = $line.Split("=", 2)
        $key = $parts[0].Trim()
        $val = $parts[1].Trim().Trim('"')
        [Environment]::SetEnvironmentVariable($key, $val, "Process")
    }
}

[Environment]::SetEnvironmentVariable("SERVE_WEB_DIST", "true", "Process")

if (-not (Test-Path "apps\api\dist\server.js") -or -not (Test-Path "apps\web\dist\index.html")) {
    Write-Host "[1/3] Building production bundle..." -ForegroundColor Cyan
    npm.cmd run build:prod
}

Write-Host "[2/3] Starting Coastal View Worker & API server on 127.0.0.1:$($env:PORT)..." -ForegroundColor Cyan
$workerProc = Start-Process -FilePath "node" -ArgumentList "apps\api\dist\worker.js" -NoNewWindow -PassThru
$apiProc = Start-Process -FilePath "node" -ArgumentList "apps\api\dist\server.js" -NoNewWindow -PassThru

Start-Sleep -Seconds 3

$cloudflared = Get-Command cloudflared -ErrorAction SilentlyContinue
if ($cloudflared) {
    Write-Host "[3/3] Starting Cloudflare Tunnel (coastalview)..." -ForegroundColor Cyan
    Write-Host "Press Ctrl+C to stop Tunnel, API, and Worker." -ForegroundColor Gray
    try {
        & cloudflared tunnel --protocol http2 run coastalview
    } finally {
        if (-not $apiProc.HasExited) { Stop-Process -Id $apiProc.Id -Force }
        if (-not $workerProc.HasExited) { Stop-Process -Id $workerProc.Id -Force }
    }
} else {
    Write-Host "[3/3] cloudflared not found. API + Worker are running locally on http://127.0.0.1:$($env:PORT)." -ForegroundColor Yellow
    Write-Host "Install cloudflared with: winget install Cloudflare.cloudflared" -ForegroundColor Yellow
    Wait-Process -Id $apiProc.Id
}
