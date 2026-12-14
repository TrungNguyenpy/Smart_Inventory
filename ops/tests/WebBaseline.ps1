# Muc toi thieu so test Admin Web (docs/36 muc 4). CHI dot-source. Chi dung ky tu ASCII.
# Baseline nam trong ops\web-test-baseline.json. Script chi DOC file nay, khong bao gio tu ghi hay tu ha.

function Read-WebBaseline {
    param([string]$Path)
    if (-not (Test-Path -LiteralPath $Path)) { throw ('Khong co file baseline: ' + $Path) }
    $data = Get-Content -Raw -LiteralPath $Path -Encoding UTF8 | ConvertFrom-Json
    foreach ($name in @('minUnitTests', 'minE2eTests')) {
        $value = 0
        if (-not [int]::TryParse([string]$data.$name, [ref]$value) -or $value -le 0) {
            throw ('Baseline khong hop le: ' + $name + ' phai la so nguyen duong.')
        }
    }
    return [pscustomobject]@{ MinUnitTests = [int]$data.minUnitTests; MinE2eTests = [int]$data.minE2eTests }
}

# Dem test trong file junit (vitest, Playwright). Executed = so test thuc su chay (khong tinh bi bo qua).
function Get-JUnitCounts {
    param([string]$Path)
    if (-not (Test-Path -LiteralPath $Path)) { throw ('Khong co file junit: ' + $Path) }
    [xml]$doc = Get-Content -Raw -LiteralPath $Path -Encoding UTF8
    $cases = @($doc.SelectNodes('//testcase'))
    $failed = 0
    $skipped = 0
    foreach ($case in $cases) {
        if (($null -ne $case.SelectSingleNode('failure')) -or ($null -ne $case.SelectSingleNode('error'))) { $failed++ }
        elseif ($null -ne $case.SelectSingleNode('skipped')) { $skipped++ }
    }
    return [pscustomobject]@{ Total = $cases.Count; Executed = ($cases.Count - $skipped); Failed = $failed; Skipped = $skipped }
}

# Nem loi khi thieu test, co FAIL hoac co SKIP.
function Assert-WebBaseline {
    param([string]$Label, [string]$JUnitPath, [int]$Minimum)
    $counts = Get-JUnitCounts $JUnitPath
    $text = '{0}: thuc chay {1}, toi thieu {2}, FAIL {3}, SKIP {4}' -f $Label, $counts.Executed, $Minimum, $counts.Failed, $counts.Skipped
    Write-Host ('       ' + $text)
    if (($counts.Executed -lt $Minimum) -or ($counts.Failed -gt 0) -or ($counts.Skipped -gt 0)) { throw $text }
}
