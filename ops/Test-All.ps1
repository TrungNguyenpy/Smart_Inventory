#requires -Version 5.1
<#
 NGHIEM THU TU DONG: mot lenh duy nhat   .\ops\Test-All.ps1
 Windows PowerShell 5.1 (cung chay duoc tren PowerShell 7). Can Docker dang chay.

 Quy trinh:
   1. Kiem tra moi truong (Docker, Java 21, Gradle wrapper).
   2. Kiem tra hash migration V1/V2/V3/V4 (truoc).
   3. Build + chay TOAN BO test Gradle bang ops\Test-Backend.ps1 (hoac, voi -SkipBuild, xac thuc ket qua build co san theo dau
      build khop ma nguon, jar va ket qua test; du lieu cu thi that bai).
   4. Tao container PostgreSQL 16 DUNG MOT LAN (rieng cho lan chay nay), cap role + database bang ops\Initialize-DevDatabase.ps1.
   5. Khoi dong Backend tu jar tren cong ngau nhien (khong 8081), cho /actuator/health UP (co timeout).
   6. Chay cac suite API bang ops\Test-Api.ps1 (dang nhap, JWT, Users, Catalog, Validation, Audit, LastOwner...).
   7. Don dep dung tai nguyen cua CHINH lan chay nay (Backend, container, bien moi truong), ke ca khi that bai.
   8. Kiem tra lai hash migration (sau), xuat bao cao console + ops\reports\<runId>\test-report.json + junit.xml.

 Khong dung smartinv_dev, smart-inv-pg, .env.local hay OWNER that. Bi mat sinh ngau nhien moi lan chay, khong qua tham so dong lenh.
 Ma thoat: 0 khi moi test PASS; khac 0 khi co FAIL, SKIP (tru khi -AllowSkip) hoac loi ha tang.

 Tham so:
   -Suite Auth,Catalog     chi chay cac nhom chi dinh (Migration, Unit, Auth, Users, Catalog, Validation, Audit, LastOwner, ...)
   -SkipBuild              khong build lai; xac thuc ket qua build co san
   -MinUnitTests 597       muc toi thieu so test Gradle (tang dan theo cac dot; khong phai gioi han co dinh)
   -ReportRoot <thu muc>   thu muc goc cua bao cao (mac dinh ops\reports)
   -CleanupStale           chu dong xoa container e2e cua lan chay da chet (chi khi co nhan va PID chu khong con chay)
   -AllowSkip              khong coi SKIP la loi
#>
[CmdletBinding()]
param(
    [string[]]$Suite,
    [switch]$SkipBuild,
    [string]$ReportRoot,
    [int]$MinUnitTests = 597,
    [int]$BuildTimeoutMinutes = 25,
    [int]$HealthTimeoutSeconds = 90,
    [int]$TotalTimeoutMinutes = 45,
    [string]$PgImage = 'postgres:16',
    [switch]$CleanupStale,
    [switch]$AllowSkip
)
$ErrorActionPreference = 'Stop'
$opsRoot = $PSScriptRoot
$global:SiOpsRoot = $opsRoot
$testsDir = Join-Path $opsRoot 'tests'
. (Join-Path $opsRoot 'Common.ps1')
. (Join-Path $testsDir 'TestKit.ps1')
. (Join-Path $testsDir 'BuildStamp.ps1')
. (Join-Path $testsDir 'E2eEnv.ps1')

function Stop-ProcessTree {
    param([int]$ProcessId)
    if ($env:OS -eq 'Windows_NT') {
        [void](Invoke-Proc -Exe 'taskkill' -Arguments @('/PID', [string]$ProcessId, '/T', '/F') -TimeoutSec 60)
    } else {
        Stop-Process -Id $ProcessId -Force -ErrorAction SilentlyContinue
    }
}

# ---------------------------------------------------------------- khoi tao lan chay
$runId = (Get-Date -Format 'yyyyMMdd-HHmmss') + '-' + (New-RandomText 4 'abcdef0123456789')
if (-not $ReportRoot) { $ReportRoot = Join-Path $opsRoot 'reports' }
$reportDir = Join-Path $ReportRoot $runId
Initialize-TestRun -RunId $runId -ReportDir $reportDir
Set-RunDeadline $TotalTimeoutMinutes
$global:SiCtx = @{
    RunId = $runId; Short = (New-RandomText 6 'abcdef0123456789'); Seq = 0; Embedded = $true
    MinUnitTests = $MinUnitTests; BuildOk = $false; BuildNote = 'chua build'
    BaseUrl = $null; Container = $null; DbName = $null; OwnerUsername = $null; OwnerPassword = $null
}
$ctx = $global:SiCtx
Import-TestSuites $testsDir

$allSuites = @($global:SiKit.Suites.Values | Sort-Object { $_.Order })
$selected = $allSuites
if ($Suite -and $Suite.Count -gt 0) {
    $unknown = @($Suite | Where-Object { -not $global:SiKit.Suites.ContainsKey($_) })
    if ($unknown.Count -gt 0) { throw ('Suite khong hop le: {0}. Hop le: {1}' -f ($unknown -join ', '), (($allSuites | ForEach-Object { $_.Name }) -join ', ')) }
    $selected = @($allSuites | Where-Object { $Suite -contains $_.Name })
}
$migrationSuite = @($selected | Where-Object { $_.Name -eq 'Migration' })
$unitSuite = @($selected | Where-Object { $_.Name -eq 'Unit' })
$apiSuites = @($selected | Where-Object { $_.Kind -eq 'Api' })
$needBackend = ($apiSuites.Count -gt 0)
$needBuildData = ($needBackend -or $unitSuite.Count -gt 0)
$testcontainersNeeded = ($needBackend -or ($unitSuite.Count -gt 0 -and -not $SkipBuild))

Write-Host ('Smart Inventory - nghiem thu tu dong (runId {0})' -f $runId) -ForegroundColor Cyan
Write-Host ('Nhom test: {0}' -f (($selected | ForEach-Object { $_.Name }) -join ', '))
Write-Host ('Bao cao: {0}' -f $reportDir)

$bk = $null
$dbRef = $null
$fatal = $false
$buildOk = $true
$ownContainerName = 'smartinv-e2e-' + $runId

try {
    # ---- 1. moi truong
    $global:SiKit.CurrentSuite = 'Preflight'
    if ($testcontainersNeeded) {
        Test-Case 'Docker dang chay' { [void](Assert-DockerReady) }
    }
    if ($needBackend) {
        Test-Case 'Java 21 de chay Backend' { [void](Resolve-JavaExe) }
    }
    if ($needBuildData -and -not $SkipBuild) {
        Test-Case 'Gradle wrapper co san (backend\gradlew)' {
            $name = 'gradlew'
            if ($env:OS -eq 'Windows_NT') { $name = 'gradlew.bat' }
            Assert-True (Test-Path -LiteralPath (Join-Path (Get-BackendDir) $name)) ('Chua co ' + $name + '. Chay ops\New-GradleWrapper.ps1 truoc.')
        }
    }
    if (@($global:SiKit.Results | Where-Object { $_.suite -eq 'Preflight' -and $_.status -eq 'FAIL' }).Count -gt 0) { throw 'Kiem tra moi truong that bai, dung lai.' }
    if ($needBackend) {
        $others = Get-OtherE2eContainerCount $ownContainerName
        if ($others -gt 0) { Write-Host ('Luu y: dang co {0} container smartinv-e2e khac (co the cua lan chay khac). Khong dong toi chung; dung -CleanupStale de xoa cac container da chet.' -f $others) -ForegroundColor Yellow }
        if ($CleanupStale) {
            $gone = @(Remove-StaleE2eContainers $ownContainerName)
            Write-Host ('Da xoa {0} container e2e cua lan chay da chet.' -f $gone.Count)
        }
    }

    # ---- 2. hash migration (truoc) - luon chay
    $global:SiKit.CurrentSuite = 'Migration'
    Test-Case 'hash V1/V2/V3/V4 truoc khi chay' {
        $global:LASTEXITCODE = 0
        $out = & (Join-Path $opsRoot 'Verify-MigrationHashes.ps1') 6>&1
        if ($LASTEXITCODE -ne 0) { throw ('Verify-MigrationHashes that bai: ' + ((@($out) | ForEach-Object { "$_" }) -join ' | ')) }
    }
    if (@($global:SiKit.Results | Where-Object { $_.name -eq 'hash V1/V2/V3/V4 truoc khi chay' -and $_.status -ne 'PASS' }).Count -gt 0) { throw 'V1/V2/V3/V4 khong khop hash, khong chay tiep.' }
    foreach ($s in $migrationSuite) { Invoke-Suite $s }

    # ---- 3. build + test Gradle (hoac xac thuc ket qua co san)
    $jar = $null
    if ($needBuildData) {
        $global:SiKit.CurrentSuite = 'Build'
        if ($SkipBuild) {
            $v = Test-BuildStamp
            $ctx.BuildOk = $v.Ok
            $ctx.BuildNote = $v.Message
            $jar = $v.Jar
            Add-Result -Suite 'Build' -Name 'xac thuc ket qua build co san (-SkipBuild)' -Status $(if ($v.Ok) { 'PASS' } else { 'FAIL' }) -Message $(if ($v.Ok) { '' } else { $v.Message })
            if (-not $v.Ok) { $buildOk = $false }
        } else {
            Write-Host ''
            Write-Host '=== Build + test Gradle (ops\Test-Backend.ps1) - co the mat vai phut ===' -ForegroundColor Cyan
            $sw = [Diagnostics.Stopwatch]::StartNew()
            $psExe = (Get-Process -Id $PID).Path
            $argList = @('-NoProfile')
            if ($env:OS -eq 'Windows_NT') { $argList += @('-ExecutionPolicy', 'Bypass') }
            $argList += @('-File', ('"' + (Join-Path $opsRoot 'Test-Backend.ps1') + '"'))
            $p = Start-Process -FilePath $psExe -ArgumentList $argList -NoNewWindow -PassThru
            $null = $p.Handle
            $finished = $p.WaitForExit($BuildTimeoutMinutes * 60000)
            if (-not $finished) {
                Stop-ProcessTree $p.Id
                $ctx.BuildNote = ('Qua thoi gian build ({0} phut)' -f $BuildTimeoutMinutes)
                Add-Result -Suite 'Build' -Name 'gradlew clean build (Test-Backend.ps1)' -Status 'FAIL' -DurationMs ([int]$sw.ElapsedMilliseconds) -Message $ctx.BuildNote
                $buildOk = $false
            } else {
                $p.WaitForExit()
                if ($p.ExitCode -eq 0) {
                    try {
                        [void](Write-BuildStamp)
                        $v = Test-BuildStamp
                        $ctx.BuildOk = $v.Ok
                        $ctx.BuildNote = $v.Message
                        $jar = $v.Jar
                        Add-Result -Suite 'Build' -Name 'gradlew clean build (Test-Backend.ps1)' -Status $(if ($v.Ok) { 'PASS' } else { 'FAIL' }) -DurationMs ([int]$sw.ElapsedMilliseconds) -Message $(if ($v.Ok) { '' } else { $v.Message })
                        if (-not $v.Ok) { $buildOk = $false }
                    } catch {
                        $ctx.BuildNote = $_.Exception.Message
                        Add-Result -Suite 'Build' -Name 'gradlew clean build (Test-Backend.ps1)' -Status 'FAIL' -DurationMs ([int]$sw.ElapsedMilliseconds) -Message $_.Exception.Message
                        $buildOk = $false
                    }
                } else {
                    $ctx.BuildNote = ('Test-Backend.ps1 thoat voi ma ' + $p.ExitCode)
                    Add-Result -Suite 'Build' -Name 'gradlew clean build (Test-Backend.ps1)' -Status 'FAIL' -DurationMs ([int]$sw.ElapsedMilliseconds) -Message $ctx.BuildNote
                    $buildOk = $false
                }
            }
        }
        foreach ($s in $unitSuite) { Invoke-Suite $s }
        if ($needBackend -and -not $buildOk) {
            Write-Host 'Build/test Gradle khong hop le nen KHONG chay E2E API (bao cao se ghi that bai).' -ForegroundColor Red
        }
    }

    # ---- 4-6. moi truong dung mot lan + Backend + suite API
    if ($needBackend -and $buildOk) {
        Assert-NotTimedOut
        $global:SiKit.CurrentSuite = 'Environment'
        $E = @{}
        $ctx.OwnerUsername = 'e2e-owner-' + $ctx.Short
        $ctx.OwnerPassword = New-TestPassword
        Test-Case 'container PostgreSQL dung mot lan san sang (role, database, quyen)' {
            $E.db = Start-E2eDatabase -RunId $runId -Image $PgImage -OpsRoot $opsRoot
        }
        if (-not $E.db) { throw 'Khong khoi dong duoc database thu nghiem.' }
        $ctx.Container = $E.db.Name
        $ctx.DbName = $E.db.DbName
        Test-Case 'Backend khoi dong tu jar tren cong rieng va health UP' {
            $E.bk = Start-E2eBackend -Jar $jar -Db $E.db -OwnerUser $ctx.OwnerUsername -OwnerPw $ctx.OwnerPassword -LogDir $reportDir -HealthTimeoutSec $HealthTimeoutSeconds
        }
        if (-not $E.bk) { throw 'Backend thu nghiem khong khoi dong duoc.' }
        Write-Host ('Backend thu nghiem: {0} (cong rieng, khong phai 8081); database: container {1}' -f $ctx.BaseUrl, $ctx.Container) -ForegroundColor DarkGray
        & (Join-Path $opsRoot 'Test-Api.ps1') -Embedded -Suite @($apiSuites | ForEach-Object { $_.Name })
    }
} catch {
    $fatal = $true
    Add-Result -Suite 'Run' -Name 'dieu phoi lan chay' -Status 'FAIL' -Message $_.Exception.Message
} finally {
    # ---- 7. don dep: chi tai nguyen cua lan chay nay
    $global:SiKit.CurrentSuite = 'Cleanup'
    $bk = $global:SiCtx.BackendRef
    $dbRef = $global:SiCtx.DbRef
    if ($bk) {
        $bkLocal = $bk
        Test-Case 'Backend do lan chay nay da dung va cong da giai phong' {
            Assert-True (Stop-E2eBackend $bkLocal) 'Khong dung duoc tien trinh Backend hoac cong con mo.'
        }
        try { Save-BackendLog $bk $reportDir } catch { }
    }
    if ($dbRef -and $dbRef.Created) {
        $nameLocal = $dbRef.Name
        Test-Case 'container PostgreSQL cua lan chay nay da bi xoa' {
            Assert-True (Remove-E2eDatabase $nameLocal) ('Khong xoa duoc container ' + $nameLocal + '. Xoa tay: docker rm -f -v ' + $nameLocal)
        }
    }
    try { Restore-ScopedEnv } catch { }

    # ---- 8. hash migration (sau) - ke ca khi test that bai
    $global:SiKit.CurrentSuite = 'Migration'
    Test-Case 'hash V1/V2/V3/V4 sau khi chay (ke ca khi test that bai)' {
        $global:LASTEXITCODE = 0
        $out = & (Join-Path $opsRoot 'Verify-MigrationHashes.ps1') 6>&1
        if ($LASTEXITCODE -ne 0) { throw ('Verify-MigrationHashes that bai: ' + ((@($out) | ForEach-Object { "$_" }) -join ' | ')) }
    }
}

$sum = Write-RunSummary
$info = @{
    mode = 'Test-All'
    suites = @($selected | ForEach-Object { $_.Name })
    skipBuild = [bool]$SkipBuild
    minUnitTests = $MinUnitTests
    postgresImage = $PgImage
    backendPort = $(if ($global:SiCtx.BackendRef) { $global:SiCtx.BackendRef.Port } else { $null })
    container = $(if ($global:SiCtx.DbRef) { $global:SiCtx.DbRef.Name } else { $null })
}
try { Write-Reports $info } catch { Write-Host ('Khong ghi duoc bao cao: ' + (Hide-Secrets $_.Exception.Message)) -ForegroundColor Red }

$bad = ($sum.failed -gt 0) -or ($sum.total -eq 0) -or ((-not $AllowSkip) -and ($sum.skipped -gt 0)) -or $fatal
Write-Host ''
if ($bad) {
    Write-Host ('KET QUA: FAIL ({0} that bai, {1} bo qua) - ma thoat 1' -f $sum.failed, $sum.skipped) -ForegroundColor Red
    exit 1
}
Write-Host ('KET QUA: PASS ({0} test) - ma thoat 0' -f $sum.passed) -ForegroundColor Green
exit 0
