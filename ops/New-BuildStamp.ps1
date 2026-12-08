#requires -Version 5.1
<#
 Ghi dau xac nhan build (backend\build\si-build-stamp.json) SAU KHI Gradle build + test thanh cong, de
 ops\Test-All.ps1 -SkipBuild biet jar va ket qua test khop ma nguon hien tai (khong dung du lieu cu).
 Test-All.ps1 (khong -SkipBuild) tu ghi dau nay; script nay danh cho CI hoac khi ban tu chay gradlew build.
#>
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'Common.ps1')
. (Join-Path (Join-Path $PSScriptRoot 'tests') 'BuildStamp.ps1')
$s = Write-BuildStamp
Write-Host ('Da ghi {0}' -f (Get-BuildStampPath))
Write-Host ('  jar: {0}  sha256: {1}' -f $s.jarName, $s.jarSha256)
