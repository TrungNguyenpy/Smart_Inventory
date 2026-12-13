#requires -Version 5.1
<#
 Build sach va chay TOAN BO test (unit + integration Testcontainers). Can Docker Desktop dang chay.
 Test khong dung .env.local va khong dung database development (moi lan chay dung container PostgreSQL 16 dung mot lan).
#>
$ErrorActionPreference = 'Stop'
. "$PSScriptRoot\Common.ps1"
Assert-Command docker
Invoke-Native -Exe 'docker' -Arguments @('info', '--format', '{{.ServerVersion}}') -What 'docker info (Docker chua chay?)'
& "$PSScriptRoot\Verify-MigrationHashes.ps1"
if ($LASTEXITCODE -ne 0) { throw 'V1/V2/V3/V4 khong khop hash truoc khi test.' }
$backend = Join-Path (Get-RepoRoot) 'backend'
if (-not (Test-Path (Join-Path $backend 'gradlew.bat'))) { throw 'Chua co gradlew.bat. Chay ops\New-GradleWrapper.ps1 truoc.' }
Push-Location $backend
try {
    Invoke-Native -Exe '.\gradlew.bat' -Arguments @('clean', 'build') -What 'gradlew clean build'
} finally { Pop-Location }
& "$PSScriptRoot\Verify-MigrationHashes.ps1"
if ($LASTEXITCODE -ne 0) { throw 'V1/V2/V3/V4 khong khop hash sau khi test.' }
Write-Host 'Bao cao test: backend\build\reports\tests\test\index.html'
