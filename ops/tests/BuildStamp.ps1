#requires -Version 5.1
<#
 BuildStamp: gan ket qua build + test voi ma nguon hien tai, de -SkipBuild khong bao PASS dua tren du lieu cu.
 CHI dot-source. Can Common.ps1 (Get-RepoRoot) da duoc nap. Chi dung ky tu ASCII.

 Dau (stamp) ghi vao backend/build/si-build-stamp.json: hash ma nguon (backend/src + 3 file Gradle), SHA-256 cua jar,
 hash cua cac file ket qua JUnit. Kiem tra theo NOI DUNG (khong theo gio sua file) nen van dung khi jar va ket qua
 duoc chuyen giua cac may hoac job.
#>

function Get-BackendDir { return (Join-Path (Get-RepoRoot) 'backend') }

function Get-HashOfLines {
    param([string[]]$Lines)
    $arr = [string[]]@($Lines)
    [Array]::Sort($arr, [StringComparer]::Ordinal)
    $bytes = [Text.Encoding]::UTF8.GetBytes(($arr -join "`n"))
    $sha = [System.Security.Cryptography.SHA256]::Create()
    $hash = [BitConverter]::ToString($sha.ComputeHash($bytes)).Replace('-', '').ToLowerInvariant()
    $sha.Dispose()
    return $hash
}

function Get-FileSha256 {
    param([string]$Path)
    return (Get-FileHash -Algorithm SHA256 -LiteralPath $Path).Hash.ToLowerInvariant()
}

function Get-SourceHash {
    $backend = Get-BackendDir
    $files = New-Object System.Collections.ArrayList
    foreach ($n in @('build.gradle.kts', 'settings.gradle.kts', 'gradle.properties')) {
        $p = Join-Path $backend $n
        if (Test-Path -LiteralPath $p) { [void]$files.Add((Get-Item -LiteralPath $p)) }
    }
    $src = Join-Path $backend 'src'
    foreach ($f in (Get-ChildItem -LiteralPath $src -Recurse -File)) { [void]$files.Add($f) }
    $lines = New-Object System.Collections.ArrayList
    foreach ($f in $files) {
        $rel = $f.FullName.Substring($backend.Length).TrimStart('\', '/').Replace('\', '/')
        [void]$lines.Add($rel + ':' + (Get-FileSha256 $f.FullName))
    }
    return (Get-HashOfLines ([string[]]$lines.ToArray()))
}

function Get-BootJar {
    $dir = Join-Path (Join-Path (Get-BackendDir) 'build') 'libs'
    if (-not (Test-Path -LiteralPath $dir)) { return $null }
    $jars = @(Get-ChildItem -LiteralPath $dir -Filter '*.jar' | Where-Object { $_.Name -notmatch '-plain\.jar$' })
    if ($jars.Count -eq 0) { return $null }
    return ($jars | Sort-Object -Property LastWriteTime -Descending | Select-Object -First 1).FullName
}

function Get-UnitXmlFiles {
    $dir = Join-Path (Join-Path (Join-Path (Get-BackendDir) 'build') 'test-results') 'test'
    if (-not (Test-Path -LiteralPath $dir)) { return @() }
    return @(Get-ChildItem -LiteralPath $dir -Filter 'TEST-*.xml' | Sort-Object -Property Name)
}

function Get-UnitXmlHash {
    $lines = @()
    foreach ($f in (Get-UnitXmlFiles)) { $lines += ($f.Name + ':' + (Get-FileSha256 $f.FullName)) }
    return (Get-HashOfLines $lines)
}

# Doc ket qua JUnit cua Gradle. Tra ve Cases (Class, Name, Seconds, Status, Message) va cac tong.
function Read-UnitResults {
    $cases = New-Object System.Collections.ArrayList
    $classes = New-Object System.Collections.ArrayList
    foreach ($f in (Get-UnitXmlFiles)) {
        [xml]$doc = Get-Content -Raw -LiteralPath $f.FullName -Encoding UTF8
        $suite = $doc.testsuite
        if ($null -eq $suite) { continue }
        [void]$classes.Add([string]$suite.name)
        foreach ($tc in $suite.SelectNodes('testcase')) {
            $status = 'PASS'
            $msg = ''
            $fail = $tc.SelectSingleNode('failure')
            $err = $tc.SelectSingleNode('error')
            $skip = $tc.SelectSingleNode('skipped')
            if ($fail) { $status = 'FAIL'; $msg = [string]$fail.GetAttribute('message') }
            elseif ($err) { $status = 'FAIL'; $msg = [string]$err.GetAttribute('message') }
            elseif ($skip) { $status = 'SKIP'; $msg = 'bi bo qua' }
            $secs = 0.0
            [void][double]::TryParse([string]$tc.GetAttribute('time'), [Globalization.NumberStyles]::Float, [Globalization.CultureInfo]::InvariantCulture, [ref]$secs)
            [void]$cases.Add([pscustomobject]@{ Class = [string]$tc.GetAttribute('classname'); Name = [string]$tc.GetAttribute('name'); Seconds = $secs; Status = $status; Message = $msg })
        }
    }
    $all = @($cases.ToArray())
    return [pscustomobject]@{
        Cases   = $all
        Classes = @($classes.ToArray())
        Total   = $all.Count
        Failed  = @($all | Where-Object { $_.Status -eq 'FAIL' }).Count
        Skipped = @($all | Where-Object { $_.Status -eq 'SKIP' }).Count
    }
}

function Get-BuildStampPath { return (Join-Path (Join-Path (Get-BackendDir) 'build') 'si-build-stamp.json') }

function Write-BuildStamp {
    $jar = Get-BootJar
    if (-not $jar) { throw 'Khong thay jar (backend/build/libs/*.jar). Build chua thanh cong.' }
    if ((Get-UnitXmlFiles).Count -eq 0) { throw 'Khong thay ket qua test (backend/build/test-results/test/TEST-*.xml).' }
    $stamp = [ordered]@{
        createdAt   = (Get-Date).ToString('o')
        sourceHash  = (Get-SourceHash)
        jarName     = [IO.Path]::GetFileName($jar)
        jarSha256   = (Get-FileSha256 $jar)
        unitXmlHash = (Get-UnitXmlHash)
    }
    $json = $stamp | ConvertTo-Json
    [IO.File]::WriteAllText((Get-BuildStampPath), $json, (New-Object System.Text.UTF8Encoding($false)))
    return $stamp
}

# Kiem tra stamp con hop le voi ma nguon, jar va ket qua test hien co. Ok = $false kem Message neu du lieu cu hoac thieu.
function Test-BuildStamp {
    $path = Get-BuildStampPath
    if (-not (Test-Path -LiteralPath $path)) {
        return [pscustomobject]@{ Ok = $false; Message = 'Khong co backend/build/si-build-stamp.json: chua co build + test hop le. Chay ops\Test-All.ps1 (khong -SkipBuild).'; Jar = $null }
    }
    $stamp = Get-Content -Raw -LiteralPath $path | ConvertFrom-Json
    $jar = Get-BootJar
    if (-not $jar) { return [pscustomobject]@{ Ok = $false; Message = 'Khong thay jar trong backend/build/libs.'; Jar = $null } }
    if ((Get-FileSha256 $jar) -ne [string]$stamp.jarSha256) { return [pscustomobject]@{ Ok = $false; Message = 'Jar khac voi jar luc build (du lieu cu). Build lai.'; Jar = $jar } }
    if ((Get-UnitXmlHash) -ne [string]$stamp.unitXmlHash) { return [pscustomobject]@{ Ok = $false; Message = 'Ket qua test khac voi luc build (du lieu cu hoac bi sua). Build lai.'; Jar = $jar } }
    if ((Get-SourceHash) -ne [string]$stamp.sourceHash) { return [pscustomobject]@{ Ok = $false; Message = 'Ma nguon backend da thay doi sau lan build cuoi: jar va ket qua test la du lieu cu. Build lai (bo -SkipBuild).'; Jar = $jar } }
    return [pscustomobject]@{ Ok = $true; Message = 'Build stamp khop ma nguon, jar va ket qua test.'; Jar = $jar; CreatedAt = [string]$stamp.createdAt }
}
