# Ham dung chung cho cac script trong ops/. Windows PowerShell 5.1. Chi dung ky tu ASCII de tranh loi ma hoa.
# Dot-source: . "$PSScriptRoot\Common.ps1"

function Get-RepoRoot {
    return (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
}

# Chay lenh native, dung ngay khi ma thoat khac 0. Khong dung 2>&1 (PowerShell 5.1 bien stderr thanh loi dung chuong trinh).
function Invoke-Native {
    param([Parameter(Mandatory = $true)][string]$Exe, [string[]]$Arguments = @(), [string]$What = $Exe)
    $saved = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    try {
        & $Exe @Arguments
        $code = $LASTEXITCODE
    } finally {
        $ErrorActionPreference = $saved
    }
    if ($code -ne 0) { throw "Lenh that bai (ma thoat $code): $What" }
}

# Nap .env.local vao bien moi truong cua tien trinh hien tai. Khong in gia tri ra man hinh.
function Import-EnvLocal {
    param([string]$Path = (Join-Path (Get-RepoRoot) '.env.local'))
    if (-not (Test-Path $Path)) {
        throw "Khong thay $Path. Sao chep .env.local.example thanh .env.local roi dien gia tri (file nay khong duoc commit)."
    }
    foreach ($line in Get-Content -Path $Path -Encoding UTF8) {
        $t = $line.Trim()
        if ($t.Length -eq 0 -or $t.StartsWith('#')) { continue }
        $i = $t.IndexOf('=')
        if ($i -lt 1) { throw "Dong khong hop le trong .env.local (can KEY=VALUE)." }
        $name = $t.Substring(0, $i).Trim()
        $value = $t.Substring($i + 1).Trim()
        if ($value.Length -ge 2 -and $value.StartsWith('"') -and $value.EndsWith('"')) { $value = $value.Substring(1, $value.Length - 2) }
        [Environment]::SetEnvironmentVariable($name, $value, 'Process')
    }
}

function Get-RequiredEnv {
    param([Parameter(Mandatory = $true)][string]$Name)
    $v = [Environment]::GetEnvironmentVariable($Name, 'Process')
    if ([string]::IsNullOrWhiteSpace($v)) { throw "Thieu bien moi truong $Name (xem .env.local.example)." }
    return $v
}

function Assert-Command {
    param([Parameter(Mandatory = $true)][string]$Name)
    if (-not (Get-Command $Name -ErrorAction SilentlyContinue)) { throw "Khong tim thay lenh '$Name' trong PATH." }
}
