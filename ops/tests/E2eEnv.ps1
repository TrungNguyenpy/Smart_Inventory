#requires -Version 5.1
<#
 E2eEnv: vong doi moi truong thu nghiem dung mot lan (container PostgreSQL + Backend). CHI dot-source.
 Can TestKit.ps1 va Common.ps1 da duoc nap. Chi dung ky tu ASCII.

 Cach ly:
  - Container rieng cho moi lan chay: ten smartinv-e2e-<runId>, nhan smartinv-e2e-run=<runId>, cong ngau nhien tren 127.0.0.1.
  - Bi mat (mat khau superuser) di qua file --env-file tam (xoa ngay sau khi docker run), khong qua tham so dong lenh.
  - Backend chay bang java -jar tren cong ngau nhien (khong bao gio 8081, 8080, 5434); cau hinh qua bien moi truong
    chi ton tai trong luc khoi dong tien trinh con (sau do duoc khoi phuc ve gia tri cu).
  - Chi don dep tai nguyen cua CHINH lan chay nay (theo ten/PID da luu), khong quet va xoa cua lan chay khac.
#>

function Get-FreeTcpPort {
    $reserved = @(80, 5432, 5434, 8080, 8081)
    for ($i = 0; $i -lt 20; $i++) {
        $l = New-Object System.Net.Sockets.TcpListener -ArgumentList @([System.Net.IPAddress]::Loopback, 0)
        $l.Start()
        $port = $l.LocalEndpoint.Port
        $l.Stop()
        if ($reserved -notcontains $port) { return $port }
    }
    throw 'Khong tim duoc cong TCP trong.'
}

function Test-PortOpen {
    param([int]$Port)
    $c = New-Object System.Net.Sockets.TcpClient
    try {
        $iar = $c.BeginConnect('127.0.0.1', $Port, $null, $null)
        if (-not $iar.AsyncWaitHandle.WaitOne(1000)) { return $false }
        $c.EndConnect($iar)
        return $true
    } catch { return $false } finally { $c.Close() }
}

function Set-ScopedEnv {
    param([hashtable]$Vars)
    if (-not $global:SiEnvSaved) { $global:SiEnvSaved = @{} }
    foreach ($k in $Vars.Keys) {
        if (-not $global:SiEnvSaved.ContainsKey($k)) { $global:SiEnvSaved[$k] = [Environment]::GetEnvironmentVariable($k, 'Process') }
        [Environment]::SetEnvironmentVariable($k, [string]$Vars[$k], 'Process')
    }
}

function Restore-ScopedEnv {
    if (-not $global:SiEnvSaved) { return }
    foreach ($k in @($global:SiEnvSaved.Keys)) { [Environment]::SetEnvironmentVariable($k, $global:SiEnvSaved[$k], 'Process') }
    $global:SiEnvSaved = @{}
}

function Get-JavaMajor {
    param([string]$JavaExe)
    $r = Invoke-Proc -Exe $JavaExe -Arguments @('-version') -TimeoutSec 30
    $text = $r.Err + $r.Out
    if ($text -match 'version "(\d+)') { return [int]$Matches[1] }
    return 0
}

function Resolve-JavaExe {
    $exeName = 'java'
    if ($env:OS -eq 'Windows_NT') { $exeName = 'java.exe' }
    $candidates = New-Object System.Collections.ArrayList
    if ($env:JAVA_HOME) { [void]$candidates.Add((Join-Path (Join-Path $env:JAVA_HOME 'bin') $exeName)) }
    $cmd = Get-Command java -ErrorAction SilentlyContinue
    if ($cmd) { [void]$candidates.Add($cmd.Definition) }
    foreach ($c in $candidates) {
        if (Test-Path -LiteralPath $c) {
            if ((Get-JavaMajor $c) -ge 21) { return $c }
        }
    }
    throw 'Khong tim thay Java 21 (JAVA_HOME\bin hoac PATH). Backend can JDK/JRE 21.'
}

function Assert-DockerReady {
    $r = Invoke-Proc -Exe 'docker' -Arguments @('info', '--format', '{{.ServerVersion}}') -TimeoutSec 60
    if ($r.ExitCode -ne 0) { throw 'Docker daemon khong phan hoi (Docker Desktop da chay chua?).' }
    return $r.Out.Trim()
}

# ---------------------------------------------------------------- container PostgreSQL

function Start-E2eDatabase {
    param([string]$RunId, [string]$Image, [string]$OpsRoot)
    $name = 'smartinv-e2e-' + $RunId
    $pgPort = Get-FreeTcpPort
    $adminPw = New-RandomText 32
    Add-Secret $adminPw
    $envFile = Join-Path ([IO.Path]::GetTempPath()) ('si-e2e-' + $RunId + '.env')
    $db = @{ Name = $name; PgPort = $pgPort; DbName = 'smartinv_e2e'; Created = $false }
    $global:SiCtx.DbRef = $db
    try {
        [IO.File]::WriteAllText($envFile, ('POSTGRES_PASSWORD=' + $adminPw + "`n"), (New-Object System.Text.UTF8Encoding($false)))
        $runArgs = @('run', '-d', '--name', $name, '--label', 'smartinv-e2e=1', '--label', ('smartinv-e2e-run=' + $RunId), '--label', ('smartinv-e2e-pid=' + $PID),
            '--env-file', $envFile, '-p', ('127.0.0.1:{0}:5432' -f $pgPort), '--tmpfs', '/var/lib/postgresql/data:rw,size=1g', $Image)
        $r = Invoke-Proc -Exe 'docker' -Arguments $runArgs -TimeoutSec 300
        if ($r.ExitCode -ne 0) { throw ('docker run that bai: ' + (Hide-Secrets $r.Err)) }
        $db.Created = $true
    } finally {
        Remove-Item -LiteralPath $envFile -Force -ErrorAction SilentlyContinue
    }

    $ready = $false
    $limit = (Get-Date).AddSeconds(90)
    while ((Get-Date) -lt $limit) {
        Assert-NotTimedOut
        $p = Invoke-Proc -Exe 'docker' -Arguments @('exec', $name, 'pg_isready', '-h', '127.0.0.1', '-U', 'postgres') -TimeoutSec 20
        if ($p.ExitCode -eq 0) { $ready = $true; break }
        Start-Sleep -Milliseconds 1000
    }
    if (-not $ready) { throw 'PostgreSQL trong container khong san sang sau 90 giay.' }

    $db.OwnerPw = New-RandomText 28
    $db.AppPw = New-RandomText 28
    Add-Secret $db.OwnerPw
    Add-Secret $db.AppPw
    Set-ScopedEnv @{
        SI_PG_CONTAINER        = $name
        SI_PG_ADMIN_USER       = 'postgres'
        SI_DB_NAME             = $db.DbName
        SI_DB_FLYWAY_USER      = 'smartinv_owner'
        SI_DB_FLYWAY_PASSWORD  = $db.OwnerPw
        SI_DB_APP_USER         = 'smartinv_app'
        SI_DB_APP_PASSWORD     = $db.AppPw
    }
    try {
        & (Join-Path $OpsRoot 'Initialize-DevDatabase.ps1') -FromProcessEnv 6>$null | Out-Null
    } finally {
        Restore-ScopedEnv
    }
    $db.JdbcUrl = ('jdbc:postgresql://127.0.0.1:{0}/{1}' -f $pgPort, $db.DbName)
    return $db
}

function Remove-E2eDatabase {
    param([string]$Name)
    if (-not $Name) { return $true }
    $r = Invoke-Proc -Exe 'docker' -Arguments @('rm', '-f', '-v', $Name) -TimeoutSec 120
    $chk = Invoke-Proc -Exe 'docker' -Arguments @('inspect', '-f', '{{.Name}}', $Name) -TimeoutSec 30
    return ($chk.ExitCode -ne 0)
}

# Chi dung khi nguoi dung chu dong yeu cau (-CleanupStale): xoa container e2e CO NHAN nhung PID chu da khong con chay.
function Remove-StaleE2eContainers {
    param([string]$OwnName)
    $r = Invoke-Proc -Exe 'docker' -Arguments @('ps', '-a', '--filter', 'label=smartinv-e2e=1', '--format', '{{.Names}}|{{.Label "smartinv-e2e-pid"}}') -TimeoutSec 60
    $removed = @()
    foreach ($line in ($r.Out -split "`r?`n")) {
        if (-not $line) { continue }
        $parts = $line.Split('|')
        $n = $parts[0]
        if ($n -eq $OwnName) { continue }
        $ownerPid = 0
        if ($parts.Count -gt 1) { [void][int]::TryParse($parts[1], [ref]$ownerPid) }
        $alive = $false
        if ($ownerPid -gt 0) { if (Get-Process -Id $ownerPid -ErrorAction SilentlyContinue) { $alive = $true } }
        if (-not $alive) {
            [void](Invoke-Proc -Exe 'docker' -Arguments @('rm', '-f', '-v', $n) -TimeoutSec 120)
            $removed += $n
        }
    }
    return $removed
}

function Get-OtherE2eContainerCount {
    param([string]$OwnName)
    $r = Invoke-Proc -Exe 'docker' -Arguments @('ps', '-a', '--filter', 'label=smartinv-e2e=1', '--format', '{{.Names}}') -TimeoutSec 60
    return @($r.Out -split "`r?`n" | Where-Object { $_ -and $_ -ne $OwnName }).Count
}

# ---------------------------------------------------------------- Backend

function Start-E2eBackend {
    param([string]$Jar, $Db, [string]$OwnerUser, [string]$OwnerPw, [string]$LogDir, [int]$HealthTimeoutSec)
    $port = Get-FreeTcpPort
    $jwtBytes = New-Object byte[] 48
    $rng = New-Object System.Security.Cryptography.RNGCryptoServiceProvider
    $rng.GetBytes($jwtBytes)
    $rng.Dispose()
    $jwt = [Convert]::ToBase64String($jwtBytes)
    Add-Secret $jwt
    $bk = @{ Port = $port; Proc = $null; OutRaw = (Join-Path $LogDir 'backend.stdout.raw'); ErrRaw = (Join-Path $LogDir 'backend.stderr.raw') }
    $global:SiCtx.BackendRef = $bk
    $global:SiCtx.BaseUrl = ('http://127.0.0.1:{0}' -f $port)

    $java = Resolve-JavaExe
    Set-ScopedEnv @{
        SI_DB_URL                                         = $Db.JdbcUrl
        SI_DB_FLYWAY_USER                                 = 'smartinv_owner'
        SI_DB_FLYWAY_PASSWORD                             = $Db.OwnerPw
        SI_DB_APP_USER                                    = 'smartinv_app'
        SI_DB_APP_PASSWORD                                = $Db.AppPw
        SI_JWT_SECRET                                     = $jwt
        SI_BOOTSTRAP_OWNER_USERNAME                       = $OwnerUser
        SI_BOOTSTRAP_OWNER_PASSWORD                       = $OwnerPw
        SI_BOOTSTRAP_OWNER_FULL_NAME                      = 'E2E Owner'
        SERVER_PORT                                       = [string]$port
        SERVER_ADDRESS                                    = '127.0.0.1'
        SMARTINVENTORY_SECURITY_LOGINTHROTTLE_IPMAXFAILURES = '10000'
    }
    try {
        $sp = @{
            FilePath               = $java
            ArgumentList           = @('-Xmx512m', '-jar', ('"' + $Jar + '"'))
            PassThru               = $true
            RedirectStandardOutput = $bk.OutRaw
            RedirectStandardError  = $bk.ErrRaw
            WorkingDirectory       = (Get-RepoRoot)
        }
        if ($env:OS -eq 'Windows_NT') { $sp.WindowStyle = 'Hidden' }
        $bk.Proc = Start-Process @sp
    } finally {
        Restore-ScopedEnv
    }

    $limit = (Get-Date).AddSeconds($HealthTimeoutSec)
    $up = $false
    while ((Get-Date) -lt $limit) {
        Assert-NotTimedOut
        if ($bk.Proc.HasExited) { break }
        try {
            $h = Invoke-Api GET '/actuator/health'
            if ($h.Status -eq 200 -and $h.Body -and $h.Body.status -eq 'UP') { $up = $true; break }
        } catch { }
        Start-Sleep -Milliseconds 1000
    }
    if (-not $up) {
        $tail = Get-BackendLogTail $bk 25
        if ($bk.Proc.HasExited) { throw ('Backend thoat som (ma {0}). Log cuoi:{1}{2}' -f $bk.Proc.ExitCode, [Environment]::NewLine, $tail) }
        throw ('Backend khong len UP sau {0} giay. Log cuoi:{1}{2}' -f $HealthTimeoutSec, [Environment]::NewLine, $tail)
    }
    return $bk
}

function Get-BackendLogTail {
    param($Bk, [int]$Lines)
    $text = ''
    foreach ($f in @($Bk.OutRaw, $Bk.ErrRaw)) {
        if (Test-Path -LiteralPath $f) {
            $tail = @(Get-Content -LiteralPath $f -Tail $Lines -ErrorAction SilentlyContinue)
            $text += (($tail -join [Environment]::NewLine) + [Environment]::NewLine)
        }
    }
    return (Hide-Secrets $text)
}

# Dung dung tien trinh Backend do lan chay nay khoi dong. Tra ve $true neu tien trinh da ket thuc va cong da dong.
function Stop-E2eBackend {
    param($Bk)
    if (-not $Bk -or -not $Bk.Proc) { return $true }
    if (-not $Bk.Proc.HasExited) {
        try { $Bk.Proc.Kill() } catch { }
        [void]$Bk.Proc.WaitForExit(20000)
    }
    $stopped = $Bk.Proc.HasExited
    if ($stopped) { Start-Sleep -Milliseconds 300 }
    return ($stopped -and -not (Test-PortOpen $Bk.Port))
}

# Luu log Backend sau khi che bi mat, roi xoa file tho.
function Save-BackendLog {
    param($Bk, [string]$LogDir)
    if (-not $Bk) { return }
    $sb = New-Object System.Text.StringBuilder
    foreach ($f in @($Bk.OutRaw, $Bk.ErrRaw)) {
        if (Test-Path -LiteralPath $f) {
            try { [void]$sb.AppendLine((Hide-Secrets (Get-Content -Raw -LiteralPath $f -ErrorAction SilentlyContinue))) } catch { }
            Remove-Item -LiteralPath $f -Force -ErrorAction SilentlyContinue
        }
    }
    [IO.File]::WriteAllText((Join-Path $LogDir 'backend.log'), $sb.ToString(), (New-Object System.Text.UTF8Encoding($false)))
}
