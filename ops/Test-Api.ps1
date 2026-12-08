#requires -Version 5.1
<#
 Kiem thu API thuc te (end-to-end qua HTTP) cho Backend dang chay: Auth, Users, LastOwner, Catalog, Validation, Audit.
 Cac suite nam o ops\tests\*.Tests.ps1 (them nhom moi = them mot file). Windows PowerShell 5.1.

 Thuong KHONG goi truc tiep: ops\Test-All.ps1 tao moi truong thu nghiem dung mot lan roi goi script nay voi -Embedded.

 Chay truc tiep (tuy chon, vao Backend thu nghiem do ban tu dung):
   Mat khau OWNER KHONG nhan qua tham so; dat bien moi truong truoc khi chay:
     $env:SI_E2E_OWNER_USERNAME = '<ten>' ; $env:SI_E2E_OWNER_PASSWORD = '<mat khau>'
   .\ops\Test-Api.ps1 -BaseUrl http://127.0.0.1:18080 -ConfirmDisposableTarget -Container <ten container> -DbName <ten db>
 Script TAO nguoi dung, NCC, SKU va (suite LastOwner) khoa/ha OWNER, nen BAT BUOC co -ConfirmDisposableTarget va chi chap nhan
 dia chi localhost. Tu choi cong 8081 (Backend development). Khong dung voi database development.
 -SkipDbChecks: bo qua cac kiem tra truc tiep database (dem la SKIP, khong tinh la loi).
 -Suite Auth,Catalog : chi chay cac nhom chi dinh. Ma thoat 0 neu moi test PASS, khac 0 neu co FAIL (hoac SKIP khi khong -AllowSkip).
#>
[CmdletBinding()]
param(
    [string]$BaseUrl,
    [string[]]$Suite,
    [string]$ReportRoot,
    [switch]$ConfirmDisposableTarget,
    [string]$Container,
    [string]$DbName = 'smartinv_e2e',
    [switch]$SkipDbChecks,
    [switch]$AllowSkip,
    [switch]$Embedded
)
$ErrorActionPreference = 'Stop'
$opsRoot = $PSScriptRoot
$global:SiOpsRoot = $opsRoot
$testsDir = Join-Path $opsRoot 'tests'
. (Join-Path $opsRoot 'Common.ps1')
. (Join-Path $testsDir 'TestKit.ps1')

$standalone = (-not $Embedded)
if ($standalone) {
    if (-not $ConfirmDisposableTarget) {
        throw 'Test-Api.ps1 tao du lieu (nguoi dung, NCC, SKU) va suite LastOwner khoa/ha OWNER. Chi chay tren moi truong thu nghiem dung mot lan; them -ConfirmDisposableTarget de xac nhan. Khuyen dung ops\Test-All.ps1.'
    }
    if (-not $BaseUrl) { $BaseUrl = $env:SI_E2E_BASE_URL }
    if (-not $BaseUrl) { throw 'Thieu -BaseUrl (hoac bien moi truong SI_E2E_BASE_URL).' }
    $uri = $null
    if (-not [Uri]::TryCreate($BaseUrl, [UriKind]::Absolute, [ref]$uri)) { throw 'BaseUrl khong hop le.' }
    if (@('127.0.0.1', 'localhost', '::1', '[::1]') -notcontains $uri.Host) { throw 'Chi chap nhan BaseUrl tren localhost/127.0.0.1.' }
    if ($uri.Port -eq 8081) { throw 'Tu choi: cong 8081 la Backend development.' }
    $ownerUser = $env:SI_E2E_OWNER_USERNAME
    $ownerPw = $env:SI_E2E_OWNER_PASSWORD
    if ([string]::IsNullOrWhiteSpace($ownerUser) -or [string]::IsNullOrWhiteSpace($ownerPw)) {
        throw 'Thieu bien moi truong SI_E2E_OWNER_USERNAME / SI_E2E_OWNER_PASSWORD (khong nhan mat khau qua tham so).'
    }
    if (-not $SkipDbChecks -and -not $Container) { throw 'Cung cap -Container <ten container PostgreSQL thu nghiem> hoac -SkipDbChecks.' }
    if ($SkipDbChecks) { $AllowSkip = $true; $Container = '' }

    $runId = (Get-Date -Format 'yyyyMMdd-HHmmss') + '-' + (New-RandomText 4 'abcdef0123456789')
    if (-not $ReportRoot) { $ReportRoot = Join-Path $opsRoot 'reports' }
    Initialize-TestRun -RunId $runId -ReportDir (Join-Path $ReportRoot $runId)
    Add-Secret $ownerPw
    $global:SiCtx = @{
        RunId = $runId; Short = (New-RandomText 6 'abcdef0123456789'); Seq = 0; Embedded = $false
        BaseUrl = $BaseUrl.TrimEnd('/'); OwnerUsername = $ownerUser; OwnerPassword = $ownerPw
        Container = $Container; DbName = $DbName
    }
    Import-TestSuites $testsDir
}

$apiSuites = @($global:SiKit.Suites.Values | Where-Object { $_.Kind -eq 'Api' } | Sort-Object { $_.Order })
if ($Suite -and $Suite.Count -gt 0) {
    $valid = @($apiSuites | ForEach-Object { $_.Name })
    $unknown = @($Suite | Where-Object { $valid -notcontains $_ })
    if ($unknown.Count -gt 0) { throw ('Suite API khong hop le: {0}. Hop le: {1}' -f ($unknown -join ', '), ($valid -join ', ')) }
    $apiSuites = @($apiSuites | Where-Object { $Suite -contains $_.Name })
}

# Thiet lap chung: dang nhap OWNER de lay JWT (bien nho, khong in ra).
$global:SiKit.CurrentSuite = 'Setup'
$ctx = $global:SiCtx
$ready = $false
$setupWatch = [Diagnostics.Stopwatch]::StartNew()
try {
    $h = Invoke-Api GET '/actuator/health'
    if ($h.Status -ne 200 -or $h.Body.status -ne 'UP') { throw ('Backend khong UP (HTTP ' + $h.Status + ').') }
    $login = Invoke-Api POST '/api/auth/login' -Body @{ username = $ctx.OwnerUsername; password = $ctx.OwnerPassword }
    if ($login.Status -ne 200) { throw ('Dang nhap OWNER that bai (HTTP ' + $login.Status + ').') }
    Add-Secret $login.Body.accessToken
    $ctx.OwnerToken = [string]$login.Body.accessToken
    $ready = $true
    Add-Result -Suite 'Setup' -Name 'Backend UP va dang nhap OWNER thu nghiem' -Status 'PASS' -DurationMs ([int]$setupWatch.ElapsedMilliseconds) -Quiet
} catch {
    Add-Result -Suite 'Setup' -Name 'Backend UP va dang nhap OWNER thu nghiem' -Status 'FAIL' -DurationMs ([int]$setupWatch.ElapsedMilliseconds) -Message $_.Exception.Message
}

if ($ready) {
    foreach ($s in $apiSuites) { Invoke-Suite $s }
}

if ($standalone) {
    $sum = Write-RunSummary
    Write-Reports @{ mode = 'standalone'; baseUrl = $ctx.BaseUrl; suites = @($apiSuites | ForEach-Object { $_.Name }) }
    $bad = ($sum.failed -gt 0) -or ((-not $AllowSkip) -and ($sum.skipped -gt 0)) -or ($sum.total -eq 0)
    if ($bad) { Write-Host 'KET QUA: FAIL' -ForegroundColor Red; exit 1 }
    Write-Host 'KET QUA: PASS' -ForegroundColor Green
    exit 0
}
