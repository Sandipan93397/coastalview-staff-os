# Coastal View OS — Windows Always-On Supervision & Sleep-Disable Script
# Run in an elevated PowerShell prompt once:
#   powershell -ExecutionPolicy Bypass -File scripts\windows\setup-always-on.ps1

$ErrorActionPreference = "Stop"
$RepoRoot = Resolve-Path (Join-Path $PSScriptRoot "..\..")

Write-Host "[1/3] Disabling Windows AC Sleep & Hibernate so the server never drops on idle..." -ForegroundColor Cyan
powercfg /change standby-timeout-ac 0
powercfg /change hibernate-timeout-ac 0
Write-Host "  -> AC Sleep & Hibernate set to 0 (Never)." -ForegroundColor Green

Write-Host "[2/3] Creating supervised watchdog loop script..." -ForegroundColor Cyan
$WatchdogPath = Join-Path $PSScriptRoot "watchdog.ps1"
@"
`$RepoRoot = '$RepoRoot'
Set-Location `$RepoRoot
while (`$true) {
    try {
        `$r = Invoke-WebRequest -Uri 'http://127.0.0.1:4000/health' -UseBasicParsing -TimeoutSec 5
        if (`$r.StatusCode -ne 200) { throw "Unhealthy status: `$(`$r.StatusCode)" }
    } catch {
        Write-Host "[Watchdog `$(Get-Date -Format o)] API down — launching Coastal View..." -ForegroundColor Yellow
        Start-Process -FilePath 'node' -ArgumentList 'apps\api\dist\server.js' -WorkingDirectory `$RepoRoot -WindowStyle Hidden
        Start-Sleep -Seconds 5
    }
    Start-Sleep -Seconds 30
}
"@ | Set-Content -Path $WatchdogPath -Encoding UTF8

Write-Host "[3/3] Registering Windows Scheduled Task 'CoastalViewWatchdog' (starts at logon, auto-restarts)..." -ForegroundColor Cyan
$Action = New-ScheduledTaskAction -Execute "powershell.exe" -Argument "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$WatchdogPath`""
$Trigger = New-ScheduledTaskTrigger -AtLogOn
$Settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) -ExecutionTimeLimit (New-TimeSpan -Days 365)
Register-ScheduledTask -TaskName "CoastalViewWatchdog" -Action $Action -Trigger $Trigger -Settings $Settings -Force | Out-Null

Write-Host "Done! Note: For power outages, connect the Reception PC & router to a UPS." -ForegroundColor Green
