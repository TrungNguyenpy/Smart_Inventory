#requires -Version 5.1
# Use a separate PowerShell process. Demo only, no changes to .env.local.
param([ValidatePattern('^smartinv_demo(_[a-z0-9]{1,24})?$')][string]$Database = 'smartinv_demo')
$ErrorActionPreference = 'Stop'
. "$PSScriptRoot\Common.ps1"
Import-EnvLocal
Assert-Command docker
$source = Get-RequiredEnv 'SI_DB_URL'
if ($source -notmatch '^jdbc:postgresql://(localhost|127\.0\.0\.1):([0-9]{1,5})/smartinv_(dev|ui)$') {
    throw 'Expected local smartinv_dev or smartinv_ui JDBC URL in .env.local. Refusing to start a demo against another server.'
}
$port = $Matches[2]
$container = Get-RequiredEnv 'SI_PG_CONTAINER'
# Verify that the source JDBC port is actually mapped to this local PostgreSQL container.
$mapping = @(& docker port $container 5432/tcp)
if ($LASTEXITCODE -ne 0 -or -not ($mapping -match (':' + [regex]::Escape($port) + '$'))) {
    throw 'Local PostgreSQL container/port does not match .env.local.'
}
$client = New-Object System.Net.Sockets.TcpClient
try { $client.Connect('127.0.0.1', 8082); $busy = $true } catch [System.Net.Sockets.SocketException] { $busy = $false } finally { $client.Dispose() }
if ($busy) { throw 'Port 8082 already in use. Stop the existing process first.' }
# Do not allow launching against an externally supplied Spring configuration.
foreach ($name in @('SPRING_APPLICATION_JSON','SPRING_CONFIG_LOCATION','SPRING_CONFIG_ADDITIONAL_LOCATION','SPRING_PROFILES_ACTIVE','SPRING_DATASOURCE_URL','SPRING_FLYWAY_URL')) {
    if ([Environment]::GetEnvironmentVariable($name,'Process')) { throw "Unexpected Spring override: $name" }
}
& "$PSScriptRoot\Verify-MigrationHashes.ps1"
if ($LASTEXITCODE -ne 0) { throw 'Migration hash mismatch.' }
$env:SI_DB_NAME = $Database
$env:SI_DB_URL = "jdbc:postgresql://127.0.0.1:${port}/$Database"
$env:SERVER_PORT = '8082'
$env:SERVER_ADDRESS = '127.0.0.1'
$env:SI_BOOTSTRAP_OWNER_USERNAME = 'demo_owner'
$env:SI_BOOTSTRAP_OWNER_FULL_NAME = 'Demo Owner'
$secret = Read-Host 'Demo OWNER password (12-72 UTF8 bytes; existing DB keeps original password)' -AsSecureString
$ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secret)
try { $env:SI_BOOTSTRAP_OWNER_PASSWORD = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr) }
finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr); $secret.Dispose() }
try {
    $length = [Text.Encoding]::UTF8.GetByteCount($env:SI_BOOTSTRAP_OWNER_PASSWORD)
    if ($length -lt 12 -or $length -gt 72) { throw 'Invalid demo OWNER password length.' }
    $bytes = New-Object byte[] 32
    $rng = [Security.Cryptography.RandomNumberGenerator]::Create()
    try { $rng.GetBytes($bytes) } finally { $rng.Dispose() }
    $env:SI_JWT_SECRET = [Convert]::ToBase64String($bytes)
    Write-Host "Demo DB: $Database; Backend: 127.0.0.1:8082. No reset/drop."
    & "$PSScriptRoot\Initialize-DevDatabase.ps1" -FromProcessEnv
    Push-Location (Join-Path (Get-RepoRoot) 'backend')
    try { Invoke-Native -Exe '.\gradlew.bat' -Arguments @('bootRun','--no-daemon') -What 'Demo Backend' } finally { Pop-Location }
} finally {
    Remove-Item Env:SI_BOOTSTRAP_OWNER_PASSWORD -ErrorAction SilentlyContinue
}
