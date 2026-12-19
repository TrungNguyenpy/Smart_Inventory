#requires -Version 5.1
param([switch]$Apply)
$ErrorActionPreference = 'Stop'
. "$PSScriptRoot\Common.ps1"
Assert-Command node
$script = Join-Path $PSScriptRoot 'demo\seed.mjs'
if (-not $Apply) {
    Invoke-Native -Exe 'node' -Arguments @($script,'--plan') -What 'Demo dry run'
    return
}
$confirm = Read-Host 'Confirm fresh isolated demo Backend at 127.0.0.1:8082. Type SEED-DEMO'
if ($confirm -cne 'SEED-DEMO') { throw 'Cancelled. No writes.' }
try {
    foreach ($role in @('OWNER','MANAGER','STAFF')) {
        $secret = Read-Host "Password for demo_$($role.ToLowerInvariant()) (distinct, 12-72 UTF8 bytes)" -AsSecureString
        $ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secret)
        try { [Environment]::SetEnvironmentVariable("SI_DEMO_${role}_PASSWORD",[Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr),'Process') }
        finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr); $secret.Dispose() }
    }
    Invoke-Native -Exe 'node' -Arguments @($script,'--seed-fresh-demo') -What 'Demo seed'
} finally {
    foreach ($role in @('OWNER','MANAGER','STAFF')) { [Environment]::SetEnvironmentVariable("SI_DEMO_${role}_PASSWORD",$null,'Process') }
}
