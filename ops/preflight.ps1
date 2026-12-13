#requires -Version 5.1
<#
 Kiem tra truoc khi build (CHI DOC: khong sua cau hinh he thong, khong ghi du lieu, khong khoi dong/dung container).
 Windows PowerShell 5.1. Thoat voi ma 1 neu co muc FAIL; WARN khong lam that bai.
 Khong in gia tri bien nhay cam (chi bao co/khong).
#>
$ErrorActionPreference = 'Continue'
$script:fail = 0; $script:warn = 0
function Ok($m)   { Write-Host "[ OK ] $m" }
function Bad($m)  { Write-Host "[FAIL] $m"; $script:fail++ }
function Warn($m) { Write-Host "[WARN] $m"; $script:warn++ }

# Chay lenh native, tra ve dong dau cua stdout; stderr cua java -version duoc doc qua cmd /c.
function Run-First($cmdline) {
    try { $o = cmd /c "$cmdline 2>&1"; if ($LASTEXITCODE -ne 0) { return $null }; return ($o | Select-Object -First 1) } catch { return $null }
}

$root = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
Write-Host "Repo: $root"

# --- Java / Javac / JAVA_HOME ---
$jv = Run-First 'java -version'
$jcv = Run-First 'javac -version'
$jh = $env:JAVA_HOME
if (-not $jv) { Bad 'Khong chay duoc java (khong co trong PATH).' } else { Ok "java: $jv" }
if (-not $jcv) { Bad 'Khong chay duoc javac (can JDK, khong phai JRE).' } else { Ok "javac: $jcv" }
if ([string]::IsNullOrEmpty($jh)) { Bad 'JAVA_HOME chua dat.' }
elseif (-not (Test-Path (Join-Path $jh 'bin\javac.exe'))) { Bad 'JAVA_HOME tro toi thu muc khong co bin\javac.exe.' }
else {
    Ok "JAVA_HOME: $jh"
    $homeVer = Run-First ('"' + (Join-Path $jh 'bin\javac.exe') + '" -version')
    if ($homeVer) {
        if ($jcv -and ($homeVer -ne $jcv)) { Bad "Phien ban javac trong PATH ($jcv) khac javac cua JAVA_HOME ($homeVer)." }
        else { Ok 'javac trong PATH khop JAVA_HOME.' }
    }
}
if ($jcv -and ($jcv -notmatch '^javac 21\.')) { Bad "Can JDK 21, dang la: $jcv" }
elseif ($jcv) { Ok 'JDK la ban 21.x.' }

# --- Git ---
$gv = Run-First 'git --version'
if ($gv) { Ok $gv } else { Bad 'Khong chay duoc git.' }
if ($gv) {
    $br = Run-First "git -C `"$root`" rev-parse --abbrev-ref HEAD"
    if ($br) { Ok "Nhanh git hien tai: $br" } else { Warn 'Khong doc duoc nhanh git (co phai repo khong?).' }
}

# --- Docker / Compose ---
$dv = Run-First 'docker --version'
if ($dv) { Ok $dv } else { Bad 'Khong chay duoc docker.' }
$dc = Run-First 'docker compose version'
if ($dc) { Ok "docker compose: $dc" } else { Bad 'Khong chay duoc docker compose.' }
$daemon = Run-First 'docker info --format "{{.ServerVersion}}"'
if ($daemon) { Ok "Docker daemon dang chay (server $daemon)." } else { Bad 'Docker daemon khong phan hoi (Docker Desktop da chay chua?). Testcontainers can Docker.' }

# --- Container smart-inv-pg + cong 5434 ---
$envFile = Join-Path $root '.env.local'
$container = 'smart-inv-pg'
if (Test-Path $envFile) {
    foreach ($l in Get-Content $envFile) { if ($l -match '^\s*SI_PG_CONTAINER\s*=\s*(.+?)\s*$') { $container = $Matches[1].Trim('"') } }
}
if ($daemon) {
    $st = Run-First "docker inspect -f `"{{.State.Status}}`" $container"
    if (-not $st) { Bad "Khong thay container '$container'." }
    elseif ($st -ne 'running') { Bad "Container '$container' o trang thai '$st' (can running)." }
    else { Ok "Container '$container' dang running." }
}
try {
    $listener = Get-NetTCPConnection -LocalPort 5434 -State Listen -ErrorAction Stop
    Ok 'Cong 5434 dang duoc lang nghe.'
} catch {
    Bad 'Khong co tien trinh nao lang nghe cong 5434.'
}

# --- File can thiet de build ---
$need = @(
    'backend\build.gradle.kts', 'backend\settings.gradle.kts', 'backend\gradle.properties', 'backend\src\main\resources\application.yml',
    'backend\src\main\resources\db\migration\V1__init_schema.sql', 'ops\Verify-MigrationHashes.ps1', '.env.local.example'
)
foreach ($f in $need) {
    $matches2 = @()
    if ($f -like '*V1__*') { $matches2 = @(Get-ChildItem -Path (Join-Path $root 'backend\src\main\resources\db\migration') -Filter 'V1__*.sql' -ErrorAction SilentlyContinue) }
    if ($f -like '*V1__*') {
        if ($matches2.Count -ge 1) { Ok 'Co migration V1.' } else { Bad 'Thieu migration V1.' }
        continue
    }
    if (Test-Path (Join-Path $root $f)) { Ok "Co $f" } else { Bad "Thieu $f" }
}
foreach ($v in 'V2', 'V3', 'V4') {
    $m = @(Get-ChildItem -Path (Join-Path $root 'backend\src\main\resources\db\migration') -Filter "$v`__*.sql" -ErrorAction SilentlyContinue)
    if ($m.Count -eq 1) { Ok "Co migration $v ($($m[0].Name))." } else { Bad "Can dung 1 file migration $v, dang co $($m.Count)." }
}
if (Test-Path $envFile) {
    Ok 'Co .env.local.'
    $keys = @('SI_DB_URL', 'SI_DB_FLYWAY_USER', 'SI_DB_FLYWAY_PASSWORD', 'SI_DB_APP_USER', 'SI_DB_APP_PASSWORD')
    $present = @{}
    foreach ($l in Get-Content $envFile) { if ($l -match '^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$') { if ($Matches[2].Length -gt 0) { $present[$Matches[1]] = $true } } }
    foreach ($k in $keys) { if ($present[$k]) { Ok "$k da co gia tri (khong in)." } else { Bad "$k thieu hoac rong trong .env.local." } }
} else { Warn '.env.local chua co (can truoc Initialize-DevDatabase.ps1 va khi chay backend).' }

# .env.local khong duoc bi git theo doi
if ($gv) {
    $tracked = Run-First "git -C `"$root`" ls-files --error-unmatch .env.local"
    if ($tracked) { Bad '.env.local dang bi git theo doi. Chay: git rm --cached .env.local' } else { Ok '.env.local khong bi git theo doi.' }
}

# --- Gradle Wrapper (neu da sinh) ---
$wrapDir = Join-Path $root 'backend\gradle\wrapper'
if (Test-Path (Join-Path $wrapDir 'gradle-wrapper.properties')) {
    $p = Get-Content -Raw (Join-Path $wrapDir 'gradle-wrapper.properties')
    if (Test-Path (Join-Path $wrapDir 'gradle-wrapper.jar')) { Ok 'Co gradle-wrapper.jar.' } else { Bad 'Thieu gradle-wrapper.jar.' }
    if (Test-Path (Join-Path $root 'backend\gradlew.bat')) { Ok 'Co gradlew.bat.' } else { Bad 'Thieu gradlew.bat.' }
    if ($p -match 'distributionUrl=.*gradle-([0-9.]+)-bin\.zip') { Ok "Wrapper tro toi Gradle $($Matches[1])." } else { Warn 'Khong doc duoc distributionUrl.' }
    if ($p -match 'distributionSha256Sum=[0-9a-f]{64}') { Ok 'Wrapper co distributionSha256Sum.' } else { Bad 'Wrapper khong co distributionSha256Sum.' }
} else { Warn 'Gradle Wrapper chua sinh (chay ops\New-GradleWrapper.ps1).' }

# --- Kotlin / Boot / Gradle khop gradle.properties ---
$gp = Join-Path $root 'backend\gradle.properties'
if (Test-Path $gp) {
    $txt = Get-Content -Raw $gp
    if ($txt -match 'kotlinVersion=(\S+)') { Ok "kotlinVersion=$($Matches[1])" }
    if ($txt -match 'springBootVersion=(\S+)') { Ok "springBootVersion=$($Matches[1])" }
}

Write-Host ''
Write-Host "Ket qua: $script:fail FAIL, $script:warn WARN."
if ($script:fail -gt 0) { exit 1 }
exit 0
