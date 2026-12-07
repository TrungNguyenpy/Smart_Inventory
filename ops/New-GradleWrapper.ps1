#requires -Version 5.1
<#
 Cai Gradle 9.7.0 mot lan (giai nen vao thu muc cong cu, KHONG sua PATH) va sinh Gradle Wrapper cho backend/.
 - Tai gradle-9.7.0-bin.zip, kiem tra SHA-256 ban phan phoi (lay tu services.gradle.org/versions/9) truoc khi giai nen.
 - Sinh wrapper trong thu muc tam roi chep vao backend/ (khong phai nap build.gradle.kts, khong can mang Maven).
 - SHA-256 cua gradle-wrapper.jar: CHUA XAC MINH tu nguon chinh thuc. Script luon IN gia tri; neu truyen -ExpectedWrapperJarSha256
   (lay tu https://gradle.org/release-checksums/ muc 9.7.0) thi se so khop va dung neu khac.
 Chay lai an toan: neu da co ban Gradle dung hash thi dung lai.
#>
param(
    [string]$ToolsDir = (Join-Path $env:USERPROFILE 'tools'),
    [string]$ExpectedWrapperJarSha256 = ''
)
$ErrorActionPreference = 'Stop'
. "$PSScriptRoot\Common.ps1"

$version = '9.7.0'
$distUrl = "https://services.gradle.org/distributions/gradle-$version-bin.zip"
$distSha = '84fbba45c7f4c64abc77460e1c00f541e9f960e3c7ed2538f1ede19eacd873ae'
$jarSha = $ExpectedWrapperJarSha256.Trim().ToLowerInvariant()

$root = Get-RepoRoot
$backend = Join-Path $root 'backend'
if (-not (Test-Path $backend)) { throw "Khong thay thu muc backend: $backend" }
if ([string]::IsNullOrEmpty($env:JAVA_HOME) -or -not (Test-Path $env:JAVA_HOME)) { throw 'JAVA_HOME chua dat hoac sai. Can JDK 21.' }

[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$ProgressPreference = 'SilentlyContinue'
New-Item -ItemType Directory -Force -Path $ToolsDir | Out-Null
$zip = Join-Path $ToolsDir "gradle-$version-bin.zip"
$home9 = Join-Path $ToolsDir "gradle-$version"

if (-not (Test-Path (Join-Path $home9 'bin\gradle.bat'))) {
    if (-not (Test-Path $zip)) {
        Write-Host "Tai $distUrl"
        Invoke-WebRequest -Uri $distUrl -OutFile $zip -UseBasicParsing
    }
    $actual = (Get-FileHash -Algorithm SHA256 -Path $zip).Hash.ToLowerInvariant()
    if ($actual -ne $distSha) {
        throw "SHA-256 cua $zip la $actual, khac gia tri mong doi $distSha. Xoa file zip va dung lai, khong giai nen."
    }
    Write-Host 'SHA-256 ban phan phoi Gradle khop.'
    Expand-Archive -Path $zip -DestinationPath $ToolsDir -Force
}
if (-not (Test-Path (Join-Path $home9 'bin\gradle.bat'))) { throw "Khong thay gradle.bat sau khi giai nen trong $home9" }

$tmp = Join-Path ([IO.Path]::GetTempPath()) ("si-wrapper-" + [Guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $tmp | Out-Null
try {
    Push-Location $tmp
    Set-Content -Path (Join-Path $tmp 'settings.gradle.kts') -Value 'rootProject.name = "wrapper-temp"' -Encoding Ascii
    Invoke-Native -Exe (Join-Path $home9 'bin\gradle.bat') -Arguments @(
        'wrapper', '--gradle-version', $version, '--distribution-type', 'bin',
        '--gradle-distribution-sha256-sum', $distSha, '--no-daemon') -What 'gradle wrapper'
} finally {
    Pop-Location
}

$genJar = Join-Path $tmp 'gradle\wrapper\gradle-wrapper.jar'
$actualJar = (Get-FileHash -Algorithm SHA256 -Path $genJar).Hash.ToLowerInvariant()
Write-Host "SHA-256 gradle-wrapper.jar sinh ra: $actualJar"
if ($jarSha.Length -gt 0) {
    if ($actualJar -ne $jarSha) { throw "SHA-256 gradle-wrapper.jar la $actualJar, khac gia tri mong doi $jarSha. Khong chep vao backend/." }
    Write-Host 'SHA-256 gradle-wrapper.jar khop gia tri ban cung cap.'
} else {
    Write-Host 'CHUA doi chieu duoc SHA-256 wrapper jar (khong truyen -ExpectedWrapperJarSha256). Hay doi chieu thu cong voi https://gradle.org/release-checksums/ truoc khi commit.'
}
$props = Get-Content -Raw -Path (Join-Path $tmp 'gradle\wrapper\gradle-wrapper.properties')
if ($props -notmatch 'distributionSha256Sum=' + $distSha) { throw 'gradle-wrapper.properties khong co distributionSha256Sum dung.' }

New-Item -ItemType Directory -Force -Path (Join-Path $backend 'gradle\wrapper') | Out-Null
Copy-Item -Force (Join-Path $tmp 'gradlew') $backend
Copy-Item -Force (Join-Path $tmp 'gradlew.bat') $backend
Copy-Item -Force $genJar (Join-Path $backend 'gradle\wrapper\gradle-wrapper.jar')
Copy-Item -Force (Join-Path $tmp 'gradle\wrapper\gradle-wrapper.properties') (Join-Path $backend 'gradle\wrapper\gradle-wrapper.properties')
Remove-Item -Recurse -Force $tmp
Write-Host 'Da sinh: backend\gradlew, gradlew.bat, gradle\wrapper\gradle-wrapper.jar, gradle-wrapper.properties'
Write-Host 'Tiep theo: cd backend; .\gradlew.bat --version  (can hien Gradle 9.7.0 va JVM 21)'
