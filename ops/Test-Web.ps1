#requires -Version 5.1
<#
 KIEM THU ADMIN WEB: .\ops\Test-Web.ps1
 Windows PowerShell 5.1 (cung chay duoc tren PowerShell 7). Can Docker, Java 21, Node.js dung ban trong admin-web\.nvmrc.

 Quy trinh:
   1. Kiem tra moi truong va jar Backend (theo dau build cua Test-All, hoac -Jar).
   2. npm ci, lint, typecheck, unit test, build.
   3. Tao PostgreSQL dung mot lan + Backend cong ngau nhien (ops\tests\E2eEnv.ps1), chay Playwright voi ban build cua web.
   4. Don dep, xuat ops\reports\<runId>\test-report.json + junit.xml.

 So test unit va E2E thuc chay phai dat muc toi thieu trong ops\web-test-baseline.json, khong FAIL, khong SKIP.
 -E2eOnly va -Jar danh cho CI: khong dung de nghiem thu (docs\36).

 Che do -Spec (docs\36 muc 8): chi chay MOT file E2E voi Backend that, de lap lai nhanh khi dang sua test. Ket qua luon la PARTIAL:
 KHONG dung de nghiem thu, nang baseline hay thay Test-Web day du. Khong chay lint, typecheck, unit test va khong kiem baseline.
 Van dung database dung mot lan, khong dung smartinv_dev. Khong co test nao chay, co test ngoai spec, FAIL hoac SKIP deu la that bai (ma thoat 1).

 Khong dung smartinv_dev, .env.local hay OWNER that. Bi mat sinh ngau nhien, khong qua tham so dong lenh.
 Trinh duyet: chay "npx playwright install chromium" mot lan trong admin-web, hoac dung -BrowserChannel msedge / chrome.
 Dung "npm run dev" truoc khi chay (npm ci khong ghi de duoc file dang mo).

 Tham so:
   -SkipInstall              bo qua npm ci (dung node_modules co san)
   -E2eOnly                  bo qua lint, typecheck, unit test (van build)
   -Jar <duong dan>          jar Backend dung cho E2E, khong kiem tra dau build (dung trong CI)
   -BrowserChannel msedge    dung trinh duyet da cai san
   -ReportRoot <thu muc>     thu muc goc cua bao cao (mac dinh ops\reports)
   -Spec <ten file>          chi chay mot file E2E trong admin-web\e2e, vi du: -Spec documents.spec.ts (ket qua PARTIAL; khong ket hop voi -E2eOnly)
#>
[CmdletBinding()]
param(
    [switch]$SkipInstall,
    [switch]$E2eOnly,
    [string]$Jar,
    [string]$BrowserChannel,
    [string]$ReportRoot,
    [string]$Spec,
    [string]$PgImage = 'postgres:16',
    [int]$HealthTimeoutSeconds = 90,
    [int]$TotalTimeoutMinutes = 30
)
$ErrorActionPreference = 'Stop'
$opsRoot = $PSScriptRoot
$global:SiOpsRoot = $opsRoot
$testsDir = Join-Path $opsRoot 'tests'
. (Join-Path $opsRoot 'Common.ps1')
. (Join-Path $testsDir 'TestKit.ps1')
. (Join-Path $testsDir 'BuildStamp.ps1')
. (Join-Path $testsDir 'E2eEnv.ps1')
. (Join-Path $testsDir 'WebBaseline.ps1')
. (Join-Path $testsDir 'WebSpec.ps1')
$baselineFile = Join-Path $opsRoot 'web-test-baseline.json'
# Co -Spec (ke ca rong) la che do rieng; khong co thi hanh vi nhu truoc.
$specMode = $PSBoundParameters.ContainsKey('Spec')

# Dua tung test trong file junit (vitest, Playwright) vao bao cao chung.
function Import-JUnitResults {
    param([string]$Path, [string]$SuiteName)
    if (-not (Test-Path -LiteralPath $Path)) {
        Add-Result -Suite $SuiteName -Name 'bao cao junit' -Status 'FAIL' -Message ('Khong co file ' + $Path)
        return
    }
    [xml]$doc = Get-Content -Raw -LiteralPath $Path -Encoding UTF8
    $cases = @($doc.SelectNodes('//testcase'))
    if ($cases.Count -eq 0) {
        Add-Result -Suite $SuiteName -Name 'bao cao junit' -Status 'FAIL' -Message 'Khong co test nao trong bao cao.'
        return
    }
    foreach ($case in $cases) {
        $status = 'PASS'
        $message = ''
        $bad = $case.SelectSingleNode('failure')
        if ($null -eq $bad) { $bad = $case.SelectSingleNode('error') }
        if ($null -ne $bad) {
            $status = 'FAIL'
            $message = [string]$bad.GetAttribute('message')
            if (-not $message) { $message = [string]$bad.InnerText }
            if ($message.Length -gt 600) { $message = $message.Substring(0, 600) }
        } elseif ($null -ne $case.SelectSingleNode('skipped')) {
            $status = 'SKIP'
            $message = 'bi bo qua'
        }
        $seconds = 0.0
        [void][double]::TryParse([string]$case.GetAttribute('time'), [Globalization.NumberStyles]::Float, [Globalization.CultureInfo]::InvariantCulture, [ref]$seconds)
        $name = ([string]$case.GetAttribute('classname')) + ' > ' + ([string]$case.GetAttribute('name'))
        Add-Result -Suite $SuiteName -Name $name -Status $status -DurationMs ([int]($seconds * 1000)) -Message $message -Quiet
    }
    Write-Host ('{0}: {1} test trong bao cao junit' -f $SuiteName, $cases.Count)
}

function Test-StepFailed {
    param([string]$Name)
    return (@($global:SiKit.Results | Where-Object { $_.name -eq $Name -and $_.status -ne 'PASS' }).Count -gt 0)
}

# ---------------------------------------------------------------- khoi tao lan chay
$runId = (Get-Date -Format 'yyyyMMdd-HHmmss') + '-' + (New-RandomText 4 'abcdef0123456789')
if (-not $ReportRoot) { $ReportRoot = Join-Path $opsRoot 'reports' }
$ReportRoot = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($ReportRoot)
$reportDir = Join-Path $ReportRoot $runId
Initialize-TestRun -RunId $runId -ReportDir $reportDir
Set-RunDeadline $TotalTimeoutMinutes
$global:SiCtx = @{
    RunId = $runId; Short = (New-RandomText 6 'abcdef0123456789'); Seq = 0; Embedded = $true
    BaseUrl = $null; Container = $null; DbName = $null; DbRef = $null; BackendRef = $null
}
$webDir = Join-Path (Get-RepoRoot) 'admin-web'
$npm = 'npm'
if ($env:OS -eq 'Windows_NT') { $npm = 'npm.cmd' }
$unitXml = Join-Path $reportDir 'web-unit-junit.xml'
$e2eXml = Join-Path $reportDir 'web-e2e-junit.xml'
$S = @{ Jar = $null; Db = $null; Bk = $null; Spec = $null }
$fatal = $false
$specResult = $null
$commitInfo = Get-GitCommitInfo (Get-RepoRoot)

Write-Host ('Smart Inventory - kiem thu Admin Web (runId {0})' -f $runId) -ForegroundColor Cyan
Write-Host ('Bao cao: {0}' -f $reportDir)

try {
    # ---- 0. che do -Spec: kiem tra tham so truoc khi dung Docker hay Backend
    if ($specMode) {
        $global:SiKit.CurrentSuite = 'Web-Spec'
        Write-Host 'CHE DO -Spec: ket qua PARTIAL, khong dung de nghiem thu.' -ForegroundColor Yellow
        Test-Case 'tham so -Spec hop le' {
            Assert-True (-not $E2eOnly) '-Spec khong ket hop voi -E2eOnly.'
            $S.Spec = Resolve-WebSpec -WebDir $webDir -Spec $Spec
        }
        if (-not $S.Spec) { throw 'Tham so -Spec khong hop le, dung lai.' }
    }

    # ---- 1. moi truong
    $global:SiKit.CurrentSuite = 'Web-Env'
    Test-Case 'Node.js dung ban trong admin-web\.nvmrc' {
        $want = (Get-Content -Raw -LiteralPath (Join-Path $webDir '.nvmrc')).Trim().TrimStart('v')
        $got = (Invoke-Proc -Exe 'node' -Arguments @('-v') -TimeoutSec 30).Out.Trim().TrimStart('v')
        Assert-Equal $want $got 'Node.js'
    }
    Test-Case 'Docker dang chay' { [void](Assert-DockerReady) }
    Test-Case 'Java 21 de chay Backend' { [void](Resolve-JavaExe) }
    Test-Case 'jar Backend hop le' {
        if ($Jar) {
            Assert-True (Test-Path -LiteralPath $Jar) ('Khong thay jar: ' + $Jar)
            $S.Jar = (Resolve-Path -LiteralPath $Jar).Path
        } else {
            $stamp = Test-BuildStamp
            Assert-True $stamp.Ok $stamp.Message
            $S.Jar = $stamp.Jar
        }
    }
    if (@($global:SiKit.Results | Where-Object { $_.status -eq 'FAIL' }).Count -gt 0) { throw 'Kiem tra moi truong that bai, dung lai.' }

    Push-Location $webDir
    try {
        # ---- 2. cai dat, kiem tra tinh, unit test, build
        $global:SiKit.CurrentSuite = 'Web-Static'
        if (-not $SkipInstall) {
            Test-Case 'npm ci' { Invoke-Native -Exe $npm -Arguments @('ci') -What 'npm ci' | Out-Host }
            if (Test-StepFailed 'npm ci') { throw 'npm ci that bai, dung lai.' }
        }
        if ((-not $E2eOnly) -and (-not $specMode)) {
            Test-Case 'lint' { Invoke-Native -Exe $npm -Arguments @('run', 'lint') -What 'npm run lint' | Out-Host }
            Test-Case 'typecheck' { Invoke-Native -Exe $npm -Arguments @('run', 'typecheck') -What 'npm run typecheck' | Out-Host }
            $global:SiKit.CurrentSuite = 'Web-Unit'
            Test-Case 'npm test (vitest)' {
                Set-ScopedEnv @{ UNIT_JUNIT_FILE = $unitXml }
                try { Invoke-Native -Exe $npm -Arguments @('test') -What 'npm test' | Out-Host } finally { Restore-ScopedEnv }
            }
            Import-JUnitResults $unitXml 'Web-Unit'
            $global:SiKit.CurrentSuite = 'Web-Baseline'
            Test-Case 'so test unit thuc chay dat baseline' {
                Assert-WebBaseline 'unit' $unitXml (Read-WebBaseline $baselineFile).MinUnitTests
            }
            $global:SiKit.CurrentSuite = 'Web-Static'
        }
        Test-Case 'npm run build' { Invoke-Native -Exe $npm -Arguments @('run', 'build') -What 'npm run build' | Out-Host }
        if (Test-StepFailed 'npm run build') { throw 'Build web that bai: khong chay E2E.' }

        # ---- 3. E2E voi Backend that
        Assert-NotTimedOut
        $global:SiKit.CurrentSuite = 'Web-E2E'
        $ownerUser = 'e2e-owner-' + $global:SiCtx.Short
        $ownerPassword = New-TestPassword
        Test-Case 'container PostgreSQL dung mot lan san sang' { $S.Db = Start-E2eDatabase -RunId $runId -Image $PgImage -OpsRoot $opsRoot }
        if (-not $S.Db) { throw 'Khong khoi dong duoc database thu nghiem.' }
        Test-Case 'Backend khoi dong tu jar tren cong rieng va health UP' {
            $S.Bk = Start-E2eBackend -Jar $S.Jar -Db $S.Db -OwnerUser $ownerUser -OwnerPw $ownerPassword -LogDir $reportDir -HealthTimeoutSec $HealthTimeoutSeconds
        }
        if (-not $S.Bk) { throw 'Backend thu nghiem khong khoi dong duoc.' }

        $e2eVars = @{
            E2E_DISPOSABLE     = '1'
            E2E_BACKEND_URL    = $global:SiCtx.BaseUrl
            E2E_OWNER_USERNAME = $ownerUser
            E2E_OWNER_PASSWORD = $ownerPassword
            E2E_WEB_PORT       = [string](Get-FreeTcpPort)
            E2E_JUNIT_FILE     = $e2eXml
        }
        if ($BrowserChannel) { $e2eVars['E2E_BROWSER_CHANNEL'] = $BrowserChannel }
        if ($specMode) {
            $global:SiKit.CurrentSuite = 'Web-Spec'
            $specLabel = 'npm run test:e2e -- ' + $S.Spec.Relative
            Test-Case $specLabel {
                Set-ScopedEnv $e2eVars
                try { Invoke-Native -Exe $npm -Arguments @('run', 'test:e2e', '--', $S.Spec.Relative) -What $specLabel | Out-Host } finally { Restore-ScopedEnv }
            }
            Import-JUnitResults $e2eXml 'Web-Spec'
            Test-Case 'ket qua spec: co test, dung file, khong FAIL, khong SKIP' {
                Assert-WebSpecResult (Get-WebSpecResult $e2eXml $S.Spec.Name)
            }
            try { $specResult = Get-WebSpecResult $e2eXml $S.Spec.Name } catch { }
        } else {
            Test-Case 'npm run test:e2e (Playwright)' {
                Set-ScopedEnv $e2eVars
                try { Invoke-Native -Exe $npm -Arguments @('run', 'test:e2e') -What 'npm run test:e2e' | Out-Host } finally { Restore-ScopedEnv }
            }
            Import-JUnitResults $e2eXml 'Web-E2E'
            $global:SiKit.CurrentSuite = 'Web-Baseline'
            Test-Case 'so test E2E thuc chay dat baseline' {
                Assert-WebBaseline 'E2E' $e2eXml (Read-WebBaseline $baselineFile).MinE2eTests
            }
        }
    } finally {
        Pop-Location
    }
} catch {
    $fatal = $true
    Add-Result -Suite 'Run' -Name 'dieu phoi lan chay' -Status 'FAIL' -Message $_.Exception.Message
} finally {
    # ---- 4. don dep: chi tai nguyen cua lan chay nay
    $global:SiKit.CurrentSuite = 'Cleanup'
    $backend = $global:SiCtx.BackendRef
    $database = $global:SiCtx.DbRef
    if ($backend) {
        Test-Case 'Backend do lan chay nay da dung va cong da giai phong' {
            Assert-True (Stop-E2eBackend $backend) 'Khong dung duoc tien trinh Backend hoac cong con mo.'
        }
        try { Save-BackendLog $backend $reportDir } catch { }
    }
    if ($database -and $database.Created) {
        Test-Case 'container PostgreSQL cua lan chay nay da bi xoa' {
            Assert-True (Remove-E2eDatabase $database.Name) ('Khong xoa duoc container ' + $database.Name + '. Xoa tay: docker rm -f -v ' + $database.Name)
        }
    }
    try { Restore-ScopedEnv } catch { }
}

$sum = Write-RunSummary
$info = @{ mode = 'Test-Web'; skipInstall = [bool]$SkipInstall; e2eOnly = [bool]$E2eOnly; postgresImage = $PgImage; commit = $commitInfo.Commit; commitDirty = [bool]$commitInfo.Dirty }
if ($specMode) {
    $specName = [string]$Spec
    if ($S.Spec) { $specName = $S.Spec.Name }
    $info['mode'] = 'Test-Web -Spec'
    $info['partial'] = $true
    $info['partialNote'] = 'PARTIAL: khong dung de nghiem thu, nang baseline hay thay Test-Web day du (docs/36 muc 8).'
    $info['spec'] = $specName
    $info['specTestsRun'] = 0
    $info['specPassed'] = 0
    $info['specFailed'] = 0
    $info['specSkipped'] = 0
    if ($specResult) {
        $info['specTestsRun'] = $specResult.Executed
        $info['specPassed'] = $specResult.Passed
        $info['specFailed'] = $specResult.Failed
        $info['specSkipped'] = $specResult.Skipped
    }
    $dirtyText = ''
    if ($commitInfo.Dirty) { $dirtyText = ' (co thay doi chua commit)' }
    Write-Host ''
    Write-Host '=== KET QUA RIENG - PARTIAL (khong dung de nghiem thu) ===' -ForegroundColor Yellow
    Write-Host ('Spec: {0}   Commit: {1}{2}' -f $specName, $commitInfo.Commit, $dirtyText)
    Write-Host ('Test da chay: {0}   PASS {1}   FAIL {2}   SKIP {3}' -f $info['specTestsRun'], $info['specPassed'], $info['specFailed'], $info['specSkipped'])
}
try { Write-Reports $info }
catch { Write-Host ('Khong ghi duoc bao cao: ' + (Hide-Secrets $_.Exception.Message)) -ForegroundColor Red }

if (($sum.failed -gt 0) -or ($sum.skipped -gt 0) -or ($sum.total -eq 0) -or $fatal) {
    if ($specMode) {
        Write-Host ('KET QUA: PARTIAL FAIL ({0} that bai, {1} bo qua) - ma thoat 1' -f $sum.failed, $sum.skipped) -ForegroundColor Red
    } else {
        Write-Host ('KET QUA: FAIL ({0} that bai, {1} bo qua) - ma thoat 1' -f $sum.failed, $sum.skipped) -ForegroundColor Red
    }
    exit 1
}
if ($specMode) {
    Write-Host ('KET QUA: PARTIAL PASS ({0} muc, chi spec {1}) - ma thoat 0. KHONG dung de nghiem thu; chay Test-Web.ps1 day du.' -f $sum.passed, $info['spec']) -ForegroundColor Yellow
    exit 0
}
Write-Host ('KET QUA: PASS ({0} muc) - ma thoat 0' -f $sum.passed) -ForegroundColor Green
exit 0
