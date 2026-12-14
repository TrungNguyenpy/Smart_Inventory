#requires -Version 5.1
<#
 TU KIEM co che baseline Admin Web: .\ops\tests\WebBaseline.SelfTest.ps1
 Khong can Docker, Java hay Node. Vai giay. Ten file khong phai *.Tests.ps1 nen Test-All.ps1 khong nap.
 Ma thoat 0 khi moi ca dung; 1 khi co ca sai.
#>
$ErrorActionPreference = 'Stop'
$opsRoot = Split-Path -Parent $PSScriptRoot
. (Join-Path $PSScriptRoot 'WebBaseline.ps1')

$work = Join-Path ([IO.Path]::GetTempPath()) ('si-baseline-' + [Guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $work | Out-Null
$script:bad = 0

function Check {
    param([string]$Name, [bool]$ShouldPass, [scriptblock]$Body)
    $passed = $true
    try { & $Body | Out-Null } catch { $passed = $false }
    if ($passed -eq $ShouldPass) { Write-Host ('PASS  ' + $Name) -ForegroundColor Green }
    else { $script:bad++; Write-Host ('FAIL  ' + $Name) -ForegroundColor Red }
}

function New-JUnit {
    param([string]$Name, [int]$Ok, [int]$Failed = 0, [int]$Skipped = 0)
    $xml = '<testsuites><testsuite name="s">'
    for ($i = 0; $i -lt $Ok; $i++) { $xml += ('<testcase classname="c" name="ok{0}"/>' -f $i) }
    for ($i = 0; $i -lt $Failed; $i++) { $xml += ('<testcase classname="c" name="bad{0}"><failure message="x"/></testcase>' -f $i) }
    for ($i = 0; $i -lt $Skipped; $i++) { $xml += ('<testcase classname="c" name="skip{0}"><skipped/></testcase>' -f $i) }
    $xml += '</testsuite></testsuites>'
    $path = Join-Path $work $Name
    Set-Content -LiteralPath $path -Value $xml -Encoding UTF8
    return $path
}

try {
    foreach ($file in @('Test-Web.ps1', 'tests\WebBaseline.ps1')) {
        Check ('cu phap ' + $file) $true {
            $tokens = $null
            $errors = $null
            [void][System.Management.Automation.Language.Parser]::ParseFile((Join-Path $opsRoot $file), [ref]$tokens, [ref]$errors)
            if ($errors.Count -gt 0) { throw ($errors[0].Message) }
        }
    }

    Check 'doc duoc baseline cua du an' $true {
        $b = Read-WebBaseline (Join-Path $opsRoot 'web-test-baseline.json')
        Write-Host ('      unit >= {0}, E2E >= {1}' -f $b.MinUnitTests, $b.MinE2eTests)
    }

    $enough = New-JUnit 'enough.xml' 5
    $more = New-JUnit 'more.xml' 6
    $missing = New-JUnit 'missing.xml' 4
    $skipped = New-JUnit 'skipped.xml' 5 0 1
    $failed = New-JUnit 'failed.xml' 5 1 0
    $empty = New-JUnit 'empty.xml' 0

    Check 'du so test: qua' $true { Assert-WebBaseline 'x' $enough 5 }
    Check 'nhieu hon muc toi thieu: qua' $true { Assert-WebBaseline 'x' $more 5 }
    Check 'thieu 1 test: bi phat hien' $false { Assert-WebBaseline 'x' $missing 5 }
    Check 'co SKIP du da du so: bi phat hien' $false { Assert-WebBaseline 'x' $skipped 5 }
    Check 'co FAIL: bi phat hien' $false { Assert-WebBaseline 'x' $failed 5 }
    Check 'bao cao rong: bi phat hien' $false { Assert-WebBaseline 'x' $empty 5 }
    Check 'khong co file junit: bi phat hien' $false { Assert-WebBaseline 'x' (Join-Path $work 'none.xml') 5 }
    Check 'khong co file baseline: bi phat hien' $false { Read-WebBaseline (Join-Path $work 'none.json') }
    Check 'baseline bang 0: bi phat hien' $false {
        $path = Join-Path $work 'zero.json'
        Set-Content -LiteralPath $path -Value '{"minUnitTests":0,"minE2eTests":25}' -Encoding UTF8
        Read-WebBaseline $path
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
