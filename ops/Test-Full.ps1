#requires -Version 5.1
<#
 NGHIEM THU TOAN BO: .\ops\Test-Full.ps1
 Chay ops\Test-All.ps1 (Backend) roi ops\Test-Web.ps1 (Admin Web), moi phan trong mot tien trinh PowerShell rieng,
 sau do ghi bao cao tong hop ops\reports\full-<thoi diem>\summary.json. Backend FAIL van chay tiep phan web.
 Ma thoat 0 khi CA HAI phan PASS.

 Tham so:
   -SkipBuild                chuyen cho Test-All (khong build lai Backend)
   -CleanupStale             chuyen cho Test-All
   -SkipInstall              chuyen cho Test-Web (khong npm ci)
   -BrowserChannel msedge    chuyen cho Test-Web
   -ReportRoot <thu muc>     thu muc goc cua bao cao (mac dinh ops\reports)
#>
[CmdletBinding()]
param(
    [switch]$SkipBuild,
    [switch]$CleanupStale,
    [switch]$SkipInstall,
    [string]$BrowserChannel,
    [string]$ReportRoot
)
$ErrorActionPreference = 'Stop'
$opsRoot = $PSScriptRoot
if (-not $ReportRoot) { $ReportRoot = Join-Path $opsRoot 'reports' }
$ReportRoot = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($ReportRoot)
$fullDir = Join-Path $ReportRoot ('full-' + (Get-Date -Format 'yyyyMMdd-HHmmss'))
New-Item -ItemType Directory -Path $fullDir -Force | Out-Null
$backendDir = Join-Path $fullDir 'backend'
$webReportDir = Join-Path $fullDir 'web'

$psExe = (Get-Process -Id $PID).Path
$hostArgs = @('-NoProfile')
if ($env:OS -eq 'Windows_NT') { $hostArgs += @('-ExecutionPolicy', 'Bypass') }

$backendArgs = @('-File', (Join-Path $opsRoot 'Test-All.ps1'), '-ReportRoot', $backendDir)
if ($SkipBuild) { $backendArgs += '-SkipBuild' }
if ($CleanupStale) { $backendArgs += '-CleanupStale' }
$webArgs = @('-File', (Join-Path $opsRoot 'Test-Web.ps1'), '-ReportRoot', $webReportDir)
if ($SkipInstall) { $webArgs += '-SkipInstall' }
if ($BrowserChannel) { $webArgs += @('-BrowserChannel', $BrowserChannel) }

# Goi truc tiep o muc script (khong qua ham, khong pipe) de dau ra hien ngay tren console.
$ErrorActionPreference = 'Continue'
Write-Host '=== PHAN 1/2: Backend (Test-All.ps1) ===' -ForegroundColor Cyan
& $psExe @hostArgs @backendArgs
$backendCode = $LASTEXITCODE
Write-Host ''
Write-Host '=== PHAN 2/2: Admin Web (Test-Web.ps1) ===' -ForegroundColor Cyan
& $psExe @hostArgs @webArgs
$webCode = $LASTEXITCODE
$ErrorActionPreference = 'Stop'

function Get-PartResult {
    param([string]$Name, [string]$Dir, [int]$ExitCode)
    $part = [ordered]@{ name = $Name; exitCode = $ExitCode; report = $null; total = 0; passed = 0; failed = 0; skipped = 0 }
    $file = Get-ChildItem -LiteralPath $Dir -Recurse -Filter 'test-report.json' -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($file) {
        $data = Get-Content -Raw -LiteralPath $file.FullName -Encoding UTF8 | ConvertFrom-Json
        $part.report = $file.FullName
        $part.total = [int]$data.summary.total
        $part.passed = [int]$data.summary.passed
        $part.failed = [int]$data.summary.failed
        $part.skipped = [int]$data.summary.skipped
    }
    return $part
}

$parts = @(
    (Get-PartResult 'Backend' $backendDir $backendCode),
    (Get-PartResult 'Admin Web' $webReportDir $webCode)
)
$ok = $true
foreach ($p in $parts) { if ($p.exitCode -ne 0 -or -not $p.report) { $ok = $false } }
$result = 'FAIL'
if ($ok) { $result = 'PASS' }
$json = [ordered]@{ result = $result; parts = $parts } | ConvertTo-Json -Depth 5
[IO.File]::WriteAllText((Join-Path $fullDir 'summary.json'), $json, (New-Object System.Text.UTF8Encoding($false)))

Write-Host ''
Write-Host '=== BAO CAO TONG HOP ===' -ForegroundColor Cyan
foreach ($p in $parts) {
    Write-Host ('{0,-10} ma thoat {1}  tong {2,4}  PASS {3,4}  FAIL {4,3}  SKIP {5,3}' -f $p.name, $p.exitCode, $p.total, $p.passed, $p.failed, $p.skipped)
}
Write-Host ('Bao cao: ' + (Join-Path $fullDir 'summary.json'))
if (-not $ok) {
    Write-Host 'KET QUA: FAIL - ma thoat 1' -ForegroundColor Red
    exit 1
}
Write-Host 'KET QUA: PASS - ma thoat 0' -ForegroundColor Green
exit 0
