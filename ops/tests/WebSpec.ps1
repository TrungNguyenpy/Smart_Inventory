# Che do -Spec cua Test-Web.ps1 (docs/36 muc 8). CHI dot-source, can WebBaseline.ps1 (Get-JUnitCounts). Chi dung ky tu ASCII.
# Ket qua cua che do nay luon la PARTIAL: khong dung de nghiem thu, khong dung de nang baseline, khong thay Test-Web day du.

# Kiem tra gia tri -Spec va tra ve file spec. Chi nhan ten file .spec.ts nam truc tiep trong admin-web\e2e
# (co the viet kem tien to e2e/ hoac e2e\), khong nhan duong dan khac, khong nhan ky tu la. Nem loi khi khong hop le.
function Resolve-WebSpec {
    param([string]$WebDir, [string]$Spec)
    $text = ([string]$Spec).Trim()
    if ($text.Length -eq 0) { throw '-Spec dang de trong. Truyen ten file, vi du: -Spec documents.spec.ts' }
    $text = $text.Replace('\', '/')
    if ($text.StartsWith('e2e/', [StringComparison]::OrdinalIgnoreCase)) { $text = $text.Substring(4) }
    if ($text -notmatch '^[A-Za-z0-9][A-Za-z0-9._-]*$') {
        throw ('-Spec chi nhan ten file trong admin-web\e2e (chu, so, dau cham, gach noi, gach duoi), khong nhan duong dan con: ' + $Spec)
    }
    if (-not $text.EndsWith('.spec.ts', [StringComparison]::OrdinalIgnoreCase)) {
        throw ('-Spec phai la file *.spec.ts: ' + $Spec)
    }
    $path = Join-Path (Join-Path $WebDir 'e2e') $text
    if (-not (Test-Path -LiteralPath $path -PathType Leaf)) {
        throw ('Khong thay file spec: admin-web\e2e\' + $text)
    }
    $content = Get-Content -Raw -LiteralPath $path -Encoding UTF8
    if ($content -notmatch '(?m)^\s*test\s*\(') {
        throw ('File spec khong co test nao (khong co lenh test(...) o dau dong): ' + $text)
    }
    return [pscustomobject]@{ Name = $text; Relative = ('e2e/' + $text); Path = $path }
}

# Dem ket qua rieng cua mot spec tu file junit cua Playwright. Foreign = so test khong thuoc dung file spec.
function Get-WebSpecResult {
    param([string]$JUnitPath, [string]$SpecName)
    $counts = Get-JUnitCounts $JUnitPath
    [xml]$doc = Get-Content -Raw -LiteralPath $JUnitPath -Encoding UTF8
    $foreign = 0
    foreach ($case in @($doc.SelectNodes('//testcase'))) {
        if (([string]$case.GetAttribute('classname')) -ne $SpecName) { $foreign++ }
    }
    return [pscustomobject]@{
        Spec     = $SpecName
        Total    = $counts.Total
        Executed = $counts.Executed
        Passed   = ($counts.Executed - $counts.Failed)
        Failed   = $counts.Failed
        Skipped  = $counts.Skipped
        Foreign  = $foreign
    }
}

# Nem loi khi: khong chay duoc test nao, co test ngoai spec da chon, co FAIL, hoac co SKIP.
function Assert-WebSpecResult {
    param($Result)
    $text = 'Spec {0}: da chay {1}, PASS {2}, FAIL {3}, SKIP {4}' -f $Result.Spec, $Result.Executed, $Result.Passed, $Result.Failed, $Result.Skipped
    Write-Host ('       ' + $text)
    if ($Result.Total -eq 0) { throw ('Khong chay duoc test nao. ' + $text) }
    if ($Result.Foreign -gt 0) { throw ('Co {0} test khong thuoc spec da chon. {1}' -f $Result.Foreign, $text) }
    if (($Result.Failed -gt 0) -or ($Result.Skipped -gt 0)) { throw $text }
}

# Commit hien tai de ghi vao bao cao. Dirty = cay lam viec co thay doi chua commit.
function Get-GitCommitInfo {
    param([string]$RepoRoot)
    $info = [pscustomobject]@{ Commit = 'unknown'; Dirty = $false }
    try {
        # Khong dua qua Select-Object: cat pipeline som lam mat ma thoat cua git.
        $out = @(& git -C $RepoRoot rev-parse --short HEAD 2>$null)
        $code = $LASTEXITCODE
        if (($code -eq 0) -and ($out.Count -gt 0) -and ([string]$out[0]).Trim()) {
            $info.Commit = ([string]$out[0]).Trim()
            $changes = @(& git -C $RepoRoot status --porcelain 2>$null)
            $info.Dirty = ($changes.Count -gt 0)
        }
    } catch { }
    return $info
}
