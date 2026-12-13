#requires -Version 5.1
<# Nap .env.local vao tien trinh hien tai (khong in gia tri) va chay ung dung Spring Boot bang Gradle Wrapper. #>
$ErrorActionPreference = 'Stop'
. "$PSScriptRoot\Common.ps1"
& "$PSScriptRoot\Verify-MigrationHashes.ps1"
if ($LASTEXITCODE -ne 0) { throw 'V1/V2/V3/V4 khong khop hash, dung lai.' }
Import-EnvLocal
foreach ($n in @('SI_DB_URL', 'SI_DB_FLYWAY_USER', 'SI_DB_FLYWAY_PASSWORD', 'SI_DB_APP_USER', 'SI_DB_APP_PASSWORD', 'SI_JWT_SECRET')) { [void](Get-RequiredEnv $n) }
$backend = Join-Path (Get-RepoRoot) 'backend'
if (-not (Test-Path (Join-Path $backend 'gradlew.bat'))) { throw 'Chua co gradlew.bat. Chay ops\New-GradleWrapper.ps1 truoc.' }
Push-Location $backend
try { Invoke-Native -Exe '.\gradlew.bat' -Arguments @('bootRun') -What 'gradlew bootRun' } finally { Pop-Location }
