#requires -Version 5.1
<#
 TU KIEM che do -Spec cua Test-Web.ps1: .\ops\tests\WebSpec.SelfTest.ps1
 Khong can Docker, Java hay Node (cac ca goi Test-Web.ps1 deu dung lai truoc khi dung Docker). Khoang mot phut.
 Ten file khong phai *.Tests.ps1 nen Test-All.ps1 khong nap.
 Ma thoat 0 khi moi ca dung; 1 khi co ca sai.
#>
$ErrorActionPreference = 'Stop'
$opsRoot = Split-Path -Parent $PSScriptRoot
$repoRoot = Split-Path -Parent $opsRoot
$realWebDir = Join-Path $repoRoot 'admin-web'
. (Join-Path $PSScriptRoot 'WebBaseline.ps1')
. (Join-Path $PSScriptRoot 'WebSpec.ps1')

$work = Join-Path ([IO.Path]::GetTempPath()) ('si-webspec-' + [Guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $work | Out-Null
$script:bad = 0

function Check {
    param([string]$Name, [bool]$ShouldPass, [scriptblock]$Body)
    $passed = $true
    try { & $Body | Out-Null } catch { $passed = $false }
    if ($passed -eq $ShouldPass) { Write-Host ('PASS  ' + $Name) -ForegroundColor Green }
    else { $script:bad++; Write-Host ('FAIL  ' + $Name) -ForegroundColor Red }
}

# Ca dung neu goi Body nem loi co chua Expect (kiem dung ly do that bai, khong chi la that bai).
function CheckFails {
    param([string]$Name, [string]$Expect, [scriptblock]$Body)
    $message = $null
    try { & $Body | Out-Null } catch { $message = [string]$_.Exception.Message }
    if (($null -ne $message) -and $message.Contains($Expect)) { Write-Host ('PASS  ' + $Name) -ForegroundColor Green }
    else { $script:bad++; Write-Host ('FAIL  ' + $Name + ' (loi nhan duoc: ' + $message + ')') -ForegroundColor Red }
}

function New-SpecJUnit {
    param([string]$Name, [string]$Spec, [int]$Ok, [int]$Failed = 0, [int]$Skipped = 0, [string]$Other = '')
    $xml = '<testsuites><testsuite name="' + $Spec + '">'
    for ($i = 0; $i -lt $Ok; $i++) { $xml += ('<testcase classname="{0}" name="ok{1}"/>' -f $Spec, $i) }
    for ($i = 0; $i -lt $Failed; $i++) { $xml += ('<testcase classname="{0}" name="bad{1}"><failure message="x"/></testcase>' -f $Spec, $i) }
    for ($i = 0; $i -lt $Skipped; $i++) { $xml += ('<testcase classname="{0}" name="skip{1}"><skipped/></testcase>' -f $Spec, $i) }
    if ($Other) { $xml += ('<testcase classname="{0}" name="other"/>' -f $Other) }
    $xml += '</testsuite></testsuites>'
    $path = Join-Path $work $Name
    Set-Content -LiteralPath $path -Value $xml -Encoding UTF8
    return $path
}

# Chay Test-Web.ps1 trong tien trinh con, tra ve ma thoat va noi dung in ra.
function Invoke-TestWeb {
    param([string[]]$Arguments)
    $exe = (Get-Process -Id $PID).Path
    $reportRoot = Join-Path $work ('reports-' + [Guid]::NewGuid().ToString('N'))
    $all = @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', (Join-Path $opsRoot 'Test-Web.ps1')) + $Arguments + @('-ReportRoot', $reportRoot)
    $saved = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    try { $text = (& $exe @all 2>&1 | Out-String) } finally { $ErrorActionPreference = $saved }
    $code = $LASTEXITCODE
    $json = $null
    $file = Get-ChildItem -LiteralPath $reportRoot -Filter 'test-report.json' -Recurse -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($file) { $json = Get-Content -Raw -LiteralPath $file.FullName -Encoding UTF8 | ConvertFrom-Json }
    return [pscustomobject]@{ Code = $code; Text = $text; Report = $json }
}

try {
    foreach ($file in @('Test-Web.ps1', 'tests\WebSpec.ps1', 'tests\WebSpec.SelfTest.ps1')) {
        Check ('cu phap ' + $file) $true {
            $tokens = $null
            $errors = $null
            [void][System.Management.Automation.Language.Parser]::ParseFile((Join-Path $opsRoot $file), [ref]$tokens, [ref]$errors)
            if ($errors.Count -gt 0) { throw ($errors[0].Message) }
        }
    }

    # ---- 1. Resolve-WebSpec tren thu muc gia
    $fakeWeb = Join-Path $work 'web'
    $fakeE2e = Join-Path $fakeWeb 'e2e'
    New-Item -ItemType Directory -Path $fakeE2e | Out-Null
    Set-Content -LiteralPath (Join-Path $fakeE2e 'ok.spec.ts') -Value "import { test } from '@playwright/test';`ntest('a', async () => {});" -Encoding UTF8
    Set-Content -LiteralPath (Join-Path $fakeE2e 'empty.spec.ts') -Value "// khong co test nao`nexport const x = 1;" -Encoding UTF8
    Set-Content -LiteralPath (Join-Path $fakeE2e 'notes.txt') -Value 'x' -Encoding UTF8
    New-Item -ItemType Directory -Path (Join-Path $fakeE2e 'dir.spec.ts') | Out-Null

    Check 'spec hop le: ten file' $true {
        $r = Resolve-WebSpec $fakeWeb 'ok.spec.ts'
        if ($r.Name -ne 'ok.spec.ts') { throw 'sai ten' }
        if ($r.Relative -ne 'e2e/ok.spec.ts') { throw 'sai duong dan tuong doi' }
    }
    Check 'spec hop le: kem tien to e2e/ hoac e2e\' $true {
        if ((Resolve-WebSpec $fakeWeb 'e2e/ok.spec.ts').Name -ne 'ok.spec.ts') { throw 'e2e/' }
        if ((Resolve-WebSpec $fakeWeb 'e2e\ok.spec.ts').Name -ne 'ok.spec.ts') { throw 'e2e\' }
    }
    CheckFails 'spec khong ton tai: bi tu choi' 'Khong thay file spec' { Resolve-WebSpec $fakeWeb 'nope.spec.ts' }
    CheckFails 'spec rong: bi tu choi' '-Spec dang de trong' { Resolve-WebSpec $fakeWeb '   ' }
    CheckFails 'duong dan len thu muc cha: bi tu choi' 'chi nhan ten file' { Resolve-WebSpec $fakeWeb '..\ok.spec.ts' }
    CheckFails 'thu muc con: bi tu choi' 'chi nhan ten file' { Resolve-WebSpec $fakeWeb 'support/backend.spec.ts' }
    CheckFails 'ky tu la (khoang trang, dau cham phay): bi tu choi' 'chi nhan ten file' { Resolve-WebSpec $fakeWeb 'ok.spec.ts; calc' }
    CheckFails 'khong phai *.spec.ts: bi tu choi' 'phai la file *.spec.ts' { Resolve-WebSpec $fakeWeb 'notes.txt' }
    CheckFails 'ten trung ten thu muc: bi tu choi' 'Khong thay file spec' { Resolve-WebSpec $fakeWeb 'dir.spec.ts' }
    CheckFails 'file khong co test nao: bi tu choi' 'khong co test nao' { Resolve-WebSpec $fakeWeb 'empty.spec.ts' }

    # ---- 2. moi file spec that cua du an deu hop le
    $real = @(Get-ChildItem -LiteralPath (Join-Path $realWebDir 'e2e') -Filter '*.spec.ts' -File)
    Check 'du an co file spec E2E' $true { if ($real.Count -eq 0) { throw 'khong thay spec nao' } }
    foreach ($item in $real) {
        # Khong dat ten bien la $name: PowerShell khong phan biet hoa thuong nen se trung tham so -Name cua Check.
        $realSpecFile = $item.Name
        Check ('spec that hop le: ' + $realSpecFile) $true { [void](Resolve-WebSpec $realWebDir $realSpecFile) }
    }

    # ---- 3. dem va danh gia ket qua tu junit gia
    $spec = 'ok.spec.ts'
    $good = New-SpecJUnit 'good.xml' $spec 5
    $withFail = New-SpecJUnit 'fail.xml' $spec 4 1
    $withSkip = New-SpecJUnit 'skip.xml' $spec 4 0 1
    $none = New-SpecJUnit 'none.xml' $spec 0
    $foreign = New-SpecJUnit 'foreign.xml' $spec 3 0 0 'khac.spec.ts'

    Check 'thanh cong: dem dung (chay 5, PASS 5, FAIL 0, SKIP 0)' $true {
        $r = Get-WebSpecResult $good $spec
        if (($r.Executed -ne 5) -or ($r.Passed -ne 5) -or ($r.Failed -ne 0) -or ($r.Skipped -ne 0)) { throw 'dem sai' }
        Assert-WebSpecResult $r
    }
    Check 'co test that bai: dem dung (chay 5, PASS 4, FAIL 1) va bi phat hien' $true {
        $r = Get-WebSpecResult $withFail $spec
        if (($r.Executed -ne 5) -or ($r.Passed -ne 4) -or ($r.Failed -ne 1)) { throw 'dem sai' }
    }
    CheckFails 'co test that bai: Assert nem loi' 'FAIL 1' { Assert-WebSpecResult (Get-WebSpecResult $withFail $spec) }
    CheckFails 'co test bi bo qua: Assert nem loi' 'SKIP 1' { Assert-WebSpecResult (Get-WebSpecResult $withSkip $spec) }
    CheckFails 'khong co test nao (khong tim thay test): khong duoc PASS' 'Khong chay duoc test nao' { Assert-WebSpecResult (Get-WebSpecResult $none $spec) }
    CheckFails 'co test ngoai spec da chon: Assert nem loi' 'khong thuoc spec' { Assert-WebSpecResult (Get-WebSpecResult $foreign $spec) }
    CheckFails 'khong co file junit: bi phat hien' 'Khong co file junit' { Get-WebSpecResult (Join-Path $work 'khong-co.xml') $spec }

    # ---- 4. commit
    Check 'lay duoc commit hien tai' $true {
        $c = Get-GitCommitInfo $repoRoot
        if ($c.Commit -eq 'unknown') { throw 'khong doc duoc commit (can git)' }
        Write-Host ('      commit {0}, co thay doi chua commit: {1}' -f $c.Commit, $c.Dirty)
    }
    Check 'thu muc khong phai repo git: commit = unknown, khong nem loi' $true {
        if ((Get-GitCommitInfo $work).Commit -ne 'unknown') { throw 'phai la unknown' }
    }

    # ---- 5. Test-Web.ps1 -Spec trong tien trinh con: that bai phai co ma thoat 1 va bao cao PARTIAL
    Check 'Test-Web -Spec spec khong ton tai: ma thoat 1, bao cao PARTIAL, khong chay day du' $true {
        $r = Invoke-TestWeb @('-Spec', 'khong-ton-tai.spec.ts')
        if ($r.Code -ne 1) { throw ('ma thoat ' + $r.Code) }
        if (-not $r.Text.Contains('Khong thay file spec')) { throw 'thieu thong bao loi' }
        if (-not $r.Text.Contains('PARTIAL FAIL')) { throw 'thieu dong PARTIAL FAIL' }
        if ($r.Text.Contains('npm ci') -or $r.Text.Contains('Docker dang chay')) { throw 'khong duoc chay tiep sau khi spec sai' }
        if ($null -eq $r.Report) { throw 'khong co bao cao' }
        if ($r.Report.info.partial -ne $true) { throw 'bao cao thieu partial' }
        if ($r.Report.info.spec -ne 'khong-ton-tai.spec.ts') { throw 'bao cao thieu ten spec' }
        if ($r.Report.info.specTestsRun -ne 0) { throw 'so test da chay phai la 0' }
        if ([string]::IsNullOrEmpty([string]$r.Report.info.commit)) { throw 'bao cao thieu commit' }
        if ($r.Report.info.commit -eq 'unknown') { throw 'bao cao ghi commit unknown trong repo git' }
        if ($r.Report.info.commit -ne (Get-GitCommitInfo $repoRoot).Commit) { throw 'commit trong bao cao khac commit hien tai' }
        if ($r.Report.summary.failed -lt 1) { throw 'bao cao phai co muc FAIL' }
    }
    Check 'Test-Web -Spec ket hop -E2eOnly: ma thoat 1' $true {
        $r = Invoke-TestWeb @('-Spec', 'roles.spec.ts', '-E2eOnly')
        if ($r.Code -ne 1) { throw ('ma thoat ' + $r.Code) }
        if (-not $r.Text.Contains('khong ket hop voi -E2eOnly')) { throw 'thieu thong bao' }
    }
    Check 'Test-Web -Spec chi co khoang trang: ma thoat 1, khong am tham chay day du' $true {
        $r = Invoke-TestWeb @('-Spec', ' ')
        if ($r.Code -ne 1) { throw ('ma thoat ' + $r.Code) }
        if (-not $r.Text.Contains('-Spec dang de trong')) { throw 'thieu thong bao' }
        if ($r.Text.Contains('Docker dang chay')) { throw 'da chuyen sang chay day du' }
    }
    Check 'Test-Web -Spec duong dan len thu muc cha: ma thoat 1' $true {
        $r = Invoke-TestWeb @('-Spec', '..\package.json')
        if ($r.Code -ne 1) { throw ('ma thoat ' + $r.Code) }
    }
} finally {
    Remove-Item -LiteralPath $work -Recurse -Force -ErrorAction SilentlyContinue
}

if ($script:bad -gt 0) {
    Write-Host ('KET QUA: FAIL ({0} ca sai)' -f $script:bad) -ForegroundColor Red
    exit 1
}
Write-Host 'KET QUA: PASS' -ForegroundColor Green
exit 0
