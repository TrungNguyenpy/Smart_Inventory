#requires -Version 5.1
<#
 Kiem tra V1/V2/V3/V4 chua bi sua: so hash blob Git (git hash-object) va SHA-256 cua V2, V3, V4 voi gia tri da khoa.
 Chay truoc va sau khi ap dung .gitattributes / tich hop. Thoat 1 neu khac.
#>
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'Common.ps1')
Assert-Command git
$root = Get-RepoRoot
$dir = Join-Path $root 'backend/src/main/resources/db/migration'
$locked = @{
    'V1__init.sql'               = 'a86ffa03609b45e5a71440424e30c97ee38fc534'
    'V2__fix_approval_rules.sql' = '10150924f917100f107022daafa7743c64ca266e'
    'V3__app_role_and_grants.sql' = '7b464b3a8e8ee97f0228614b964a44a7bf6d4651'
    'V4__expected_orders_idempotency.sql' = 'e91508715ea20a53c86057c37601cb718744d527'
}
$v2Sha256 = '997b841d4d527b9029823299a0e0fbcb951a16ffd3ece8ea0fb3b08de0420edf'
$v3Sha256 = 'bdc95680fbc71c1d8d8f2047442bffbce9c5411d78af15f13d4a9e7aa30cb1ba'
$v4Sha256 = '1e902bf41676400c119e1b8126e0cd4ba8b7c055e805c043340abf9a751a587f'
$bad = 0
foreach ($name in $locked.Keys) {
    $path = Join-Path $dir $name
    $actual = (& git hash-object -- $path)
    if ($LASTEXITCODE -ne 0) { throw "git hash-object that bai cho $name" }
    if ($actual.Trim() -eq $locked[$name]) { Write-Host "OK    $name git blob $actual" }
    else { Write-Host "SAI   $name git blob $actual (can $($locked[$name]))"; $bad++ }
}
$sha = (Get-FileHash -Algorithm SHA256 -Path (Join-Path $dir 'V2__fix_approval_rules.sql')).Hash.ToLowerInvariant()
if ($sha -eq $v2Sha256) { Write-Host "OK    V2 sha256 $sha" } else { Write-Host "SAI   V2 sha256 $sha (can $v2Sha256)"; $bad++ }
$sha3 = (Get-FileHash -Algorithm SHA256 -Path (Join-Path $dir 'V3__app_role_and_grants.sql')).Hash.ToLowerInvariant()
if ($sha3 -eq $v3Sha256) { Write-Host "OK    V3 sha256 $sha3" } else { Write-Host "SAI   V3 sha256 $sha3 (can $v3Sha256)"; $bad++ }
$sha4 = (Get-FileHash -Algorithm SHA256 -Path (Join-Path $dir 'V4__expected_orders_idempotency.sql')).Hash.ToLowerInvariant()
if ($sha4 -eq $v4Sha256) { Write-Host "OK    V4 sha256 $sha4" } else { Write-Host "SAI   V4 sha256 $sha4 (can $v4Sha256)"; $bad++ }
if ($bad -gt 0) { Write-Host "Co $bad kiem tra that bai. Khong chay Flyway cho den khi V1/V2/V3/V4 khop."; exit 1 }
Write-Host 'V1/V2/V3/V4 khop hash da khoa.'
