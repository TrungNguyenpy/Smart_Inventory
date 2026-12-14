#requires -Version 5.1
<#
 TestKit: ham dung chung cho Test-All.ps1 / Test-Api.ps1 va cac suite trong ops/tests/*.Tests.ps1.
 CHI dot-source (. TestKit.ps1). Windows PowerShell 5.1 (cung chay duoc tren PowerShell 7). Chi dung ky tu ASCII.

 Trang thai dung chung (bien global):
   $global:SiKit : ket qua, danh sach bi mat can che, suite da dang ky, thu muc bao cao
   $global:SiCtx : ngu canh lan chay (BaseUrl, OwnerToken, Container, DbName, ...)

 Quy tac bi mat: mat khau, JWT, secret KHONG BAO GIO nam trong tham so dong lenh. Moi gia tri nhay cam
 duoc dang ky bang Add-Secret; moi thong bao loi, log va bao cao di qua Hide-Secrets.

 Luu y cho nguoi viet suite: Test-Case chay khoi lenh trong scope con cua Test-Case, nen dung cac ten bien
 TcTitle, TcBody, NeedsDb, tcSw, tcStatus, tcMsg ... la KHONG duoc (se che bien cua suite). Muon chia se du lieu
 giua cac Test-Case, dung mot hashtable ($S = @{}) roi gan $S.truong = gia tri.
#>

# ---------------------------------------------------------------- trang thai va bao cao

function Initialize-TestRun {
    param([Parameter(Mandatory = $true)][string]$RunId, [Parameter(Mandatory = $true)][string]$ReportDir)
    $global:SiKit = @{
        RunId       = $RunId
        ReportDir   = $ReportDir
        Results     = New-Object System.Collections.ArrayList
        Secrets     = New-Object System.Collections.ArrayList
        Suites      = @{}
        Started     = Get-Date
        Deadline    = $null
        CurrentSuite = ''
    }
    if (-not (Test-Path -LiteralPath $ReportDir)) { New-Item -ItemType Directory -Path $ReportDir -Force | Out-Null }
}

function Add-Secret {
    param([string]$Value)
    if ([string]::IsNullOrEmpty($Value) -or $Value.Length -lt 6) { return }
    if (-not $global:SiKit.Secrets.Contains($Value)) { [void]$global:SiKit.Secrets.Add($Value) }
}

function Hide-Secrets {
    param([string]$Text)
    if ($null -eq $Text) { return '' }
    $t = $Text
    if ($global:SiKit) {
        $sorted = @($global:SiKit.Secrets | Sort-Object -Property Length -Descending)
        foreach ($s in $sorted) { $t = $t.Replace([string]$s, '***') }
    }
    $t = [regex]::Replace($t, 'eyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]*', '[jwt]')
    return $t
}

function Set-RunDeadline {
    param([int]$Minutes)
    $global:SiKit.Deadline = (Get-Date).AddMinutes($Minutes)
}

function Assert-NotTimedOut {
    if ($global:SiKit.Deadline -and (Get-Date) -gt $global:SiKit.Deadline) { throw 'Qua tong thoi gian cho phep cua lan chay (timeout).' }
}

function Add-Result {
    param(
        [string]$Suite, [string]$Name, [string]$Status, [int]$DurationMs = 0, [string]$Message = '', [switch]$Quiet
    )
    $row = [ordered]@{
        suite      = $Suite
        name       = $Name
        status     = $Status
        durationMs = $DurationMs
        message    = (Hide-Secrets $Message)
    }
    [void]$global:SiKit.Results.Add($row)
    if ($Quiet -and $Status -eq 'PASS') { return }
    $color = 'Green'
    if ($Status -eq 'FAIL') { $color = 'Red' } elseif ($Status -eq 'SKIP') { $color = 'Yellow' }
    Write-Host ('[{0}] {1} / {2} ({3} ms)' -f $Status, $Suite, $Name, $DurationMs) -ForegroundColor $color
    if ($Status -ne 'PASS' -and $row.message) { Write-Host ('       ' + $row.message) -ForegroundColor $color }
}

function Register-Suite {
    param([string]$Name, [string]$Kind, [int]$Order, [string]$Description, [scriptblock]$Body)
    $global:SiKit.Suites[$Name] = @{ Name = $Name; Kind = $Kind; Order = $Order; Description = $Description; Body = $Body }
}

# Nap moi file *.Tests.ps1 (moi file chi goi Register-Suite, khong dinh nghia ham).
function Import-TestSuites {
    param([Parameter(Mandatory = $true)][string]$Directory)
    $files = Get-ChildItem -LiteralPath $Directory -Filter '*.Tests.ps1' | Sort-Object -Property Name
    foreach ($f in $files) { . $f.FullName }
}

function Invoke-Suite {
    param([Parameter(Mandatory = $true)]$SuiteDef)
    Assert-NotTimedOut
    $global:SiKit.CurrentSuite = $SuiteDef.Name
    Write-Host ''
    Write-Host ('=== Suite {0}: {1}' -f $SuiteDef.Name, $SuiteDef.Description) -ForegroundColor Cyan
    $sw = [Diagnostics.Stopwatch]::StartNew()
    try {
        & $SuiteDef.Body
    } catch {
        Add-Result -Suite $SuiteDef.Name -Name 'khoi tao suite' -Status 'FAIL' -DurationMs ([int]$sw.ElapsedMilliseconds) -Message $_.Exception.Message
    }
}

function Test-Case {
    param(
        [Parameter(Mandatory = $true, Position = 0)][string]$TcTitle,
        [Parameter(Mandatory = $true, Position = 1)][scriptblock]$TcBody,
        [switch]$NeedsDb
    )
    $tcSw = [Diagnostics.Stopwatch]::StartNew()
    $tcStatus = 'PASS'
    $tcMsg = ''
    if ($NeedsDb -and -not $global:SiCtx.Container) {
        $tcStatus = 'SKIP'
        $tcMsg = 'Khong co ket noi database (chay voi -SkipDbChecks hoac thieu -Container).'
    } else {
        $ErrorActionPreference = 'Stop'
        try {
            & $TcBody | Out-Null
        } catch {
            $tcStatus = 'FAIL'
            $tcMsg = $_.Exception.Message
        }
    }
    Add-Result -Suite $global:SiKit.CurrentSuite -Name $TcTitle -Status $tcStatus -DurationMs ([int]$tcSw.ElapsedMilliseconds) -Message $tcMsg
}

# ---------------------------------------------------------------- assert

function Assert-True {
    param($Condition, [string]$Message = 'dieu kien sai')
    if (-not $Condition) { throw $Message }
}

function Assert-Equal {
    param($Expected, $Actual, [string]$What = 'gia tri')
    if (("$Expected") -cne ("$Actual")) { throw ("{0}: mong doi '{1}', thuc te '{2}'" -f $What, $Expected, $Actual) }
}

function Assert-NotEmpty {
    param($Value, [string]$What = 'gia tri')
    if ($null -eq $Value -or ("$Value").Length -eq 0) { throw ("{0}: khong duoc rong" -f $What) }
}

function Assert-Status {
    param($Resp, [int[]]$Expected, [string]$What = 'yeu cau')
    if ($Expected -notcontains $Resp.Status) {
        $code = ''
        if ($Resp.Body -and $Resp.Body.code) { $code = " (code=$($Resp.Body.code))" }
        throw ("{0}: HTTP {1}{2}, mong doi {3}" -f $What, $Resp.Status, $code, ($Expected -join ' hoac '))
    }
}

# Kiem tra loi RFC 9457: trang thai, application/problem+json, code, requestId, khong lo ngoai le noi bo.
function Assert-Problem {
    param($Resp, [int]$Status, [string]$Code, [string]$What = 'yeu cau')
    Assert-Status $Resp @($Status) $What
    Assert-True ($Resp.ContentType -match 'application/problem\+json') ("{0}: Content-Type phai la application/problem+json, thuc te '{1}'" -f $What, $Resp.ContentType)
    Assert-True ($null -ne $Resp.Body) ("{0}: body loi khong doc duoc" -f $What)
    if ($Code) { Assert-Equal $Code $Resp.Body.code ("{0}: code" -f $What) }
    Assert-NotEmpty $Resp.Body.requestId ("{0}: requestId" -f $What)
    Assert-Equal $Status $Resp.Body.status ("{0}: status trong body" -f $What)
    Assert-True ($Resp.Raw -notmatch 'Exception|\bat com\.|\bat org\.|org\.springframework|java\.lang') ("{0}: body loi lo thong tin noi bo" -f $What)
}

function Assert-FieldError {
    param($Resp, [string]$Field)
    $errs = @($Resp.Body.errors)
    $hit = @($errs | Where-Object { $_.field -ceq $Field })
    Assert-True ($hit.Count -ge 1) ("khong co loi cho truong '{0}' (cac truong loi: {1})" -f $Field, ((@($errs | ForEach-Object { $_.field })) -join ','))
}

# ---------------------------------------------------------------- sinh du lieu

function New-RandomText {
    param([int]$Length = 20, [string]$Alphabet = 'abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789')
    $rng = New-Object System.Security.Cryptography.RNGCryptoServiceProvider
    $bytes = New-Object byte[] $Length
    $rng.GetBytes($bytes)
    $rng.Dispose()
    $sb = New-Object System.Text.StringBuilder
    foreach ($b in $bytes) { [void]$sb.Append($Alphabet[[int]$b % $Alphabet.Length]) }
    return $sb.ToString()
}

function New-TestPassword {
    $pw = 'Pw' + (New-RandomText 18)
    Add-Secret $pw
    return $pw
}

function New-UniqueName {
    param([string]$Prefix = 'x')
    $global:SiCtx.Seq = [int]$global:SiCtx.Seq + 1
    return ('{0}-{1}-{2}' -f $Prefix.ToLowerInvariant(), $global:SiCtx.Short, $global:SiCtx.Seq)
}

# Chuoi co dau xay tu ma ky tu (file script chi chua ASCII).
function Get-ViText {
    param([string]$Kind)
    if ($Kind -eq 'kho-chinh') { return 'Kho ch' + [char]0x00ED + 'nh' }
    if ($Kind -eq 'sua-tuoi') { return 'S' + [char]0x1EEF + 'a t' + [char]0x01B0 + [char]0x01A1 + 'i' }
    if ($Kind -eq 'nguyen') { return 'Nguy' + [char]0x1EC5 + 'n V' + [char]0x0103 + 'n A' }
    throw "Kind khong hop le: $Kind"
}

function ConvertFrom-Base64Url {
    param([string]$Text)
    $t = $Text.Replace('-', '+').Replace('_', '/')
    $mod = $t.Length % 4
    if ($mod -eq 2) { $t += '==' } elseif ($mod -eq 3) { $t += '=' }
    return [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($t))
}

function ConvertTo-Base64Url {
    param([string]$Text)
    return [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($Text)).TrimEnd('=').Replace('+', '-').Replace('/', '_')
}

# ---------------------------------------------------------------- tien trinh native

function ConvertTo-ArgString {
    param([string[]]$Arguments)
    $parts = @()
    foreach ($a in $Arguments) {
        if ($null -eq $a) { $a = '' }
        if ($a.Length -eq 0 -or $a -match '[\s"]') { $parts += ('"' + $a.Replace('\', '\\').Replace('"', '\"') + '"') } else { $parts += $a }
    }
    return ($parts -join ' ')
}

# Chay lenh native, doc stdout/stderr khong deadlock, co timeout. stdin ghi tho (UTF-8, khong BOM).
# Khong dung de truyen bi mat qua Arguments; bi mat chi di qua StdIn hoac bien moi truong.
function Invoke-Proc {
    param([string]$Exe, [string[]]$Arguments = @(), [string]$StdIn, [int]$TimeoutSec = 120)
    $psi = New-Object System.Diagnostics.ProcessStartInfo
    $psi.FileName = $Exe
    $psi.Arguments = (ConvertTo-ArgString $Arguments)
    $psi.UseShellExecute = $false
    $psi.RedirectStandardOutput = $true
    $psi.RedirectStandardError = $true
    $psi.StandardOutputEncoding = [Text.Encoding]::UTF8
    $psi.StandardErrorEncoding = [Text.Encoding]::UTF8
    $psi.CreateNoWindow = $true
    $hasIn = (-not [string]::IsNullOrEmpty($StdIn))
    $psi.RedirectStandardInput = $hasIn
    $p = New-Object System.Diagnostics.Process
    $p.StartInfo = $psi
    try { [void]$p.Start() } catch { throw ("Khong chay duoc '{0}': {1}" -f $Exe, $_.Exception.Message) }
    $outTask = $p.StandardOutput.ReadToEndAsync()
    $errTask = $p.StandardError.ReadToEndAsync()
    if ($hasIn) {
        $bytes = (New-Object System.Text.UTF8Encoding($false)).GetBytes($StdIn)
        try {
            $p.StandardInput.BaseStream.Write($bytes, 0, $bytes.Length)
            $p.StandardInput.BaseStream.Flush()
            $p.StandardInput.Close()
        } catch { }
    }
    if (-not $p.WaitForExit($TimeoutSec * 1000)) {
        try { $p.Kill() } catch { }
        throw ("Qua thoi gian ({0} giay): {1}" -f $TimeoutSec, $Exe)
    }
    $p.WaitForExit()
    [void]$outTask.Wait()
    [void]$errTask.Wait()
    return [pscustomobject]@{ ExitCode = $p.ExitCode; Out = $outTask.Result; Err = $errTask.Result }
}

# ---------------------------------------------------------------- HTTP

function Initialize-Http {
    if ($global:SiHttp) { return }
    Add-Type -AssemblyName System.Net.Http
    [System.Net.ServicePointManager]::DefaultConnectionLimit = 32
    $handler = New-Object System.Net.Http.HttpClientHandler
    $handler.AllowAutoRedirect = $false
    $client = New-Object System.Net.Http.HttpClient -ArgumentList $handler
    $client.Timeout = [TimeSpan]::FromSeconds(30)
    $global:SiHttp = $client
}

function New-ApiRequest {
    param([string]$Method, [string]$Path, [string]$Token, $Body, [string]$RawBody, [string]$ContentType, [hashtable]$Headers)
    Initialize-Http
    $uri = $global:SiCtx.BaseUrl + $Path
    $m = New-Object System.Net.Http.HttpMethod -ArgumentList $Method
    $req = New-Object System.Net.Http.HttpRequestMessage -ArgumentList @($m, $uri)
    if (-not [string]::IsNullOrEmpty($RawBody)) {
        $req.Content = New-Object System.Net.Http.StringContent -ArgumentList @($RawBody, [Text.Encoding]::UTF8, $ContentType)
    } elseif ($null -ne $Body) {
        $json = ConvertTo-Json -InputObject $Body -Depth 6 -Compress
        $req.Content = New-Object System.Net.Http.StringContent -ArgumentList @($json, [Text.Encoding]::UTF8, 'application/json')
    } elseif ($Method -in @('POST', 'PUT', 'PATCH')) {
        $req.Content = New-Object System.Net.Http.StringContent -ArgumentList @('', [Text.Encoding]::UTF8, 'application/json')
    }
    if (-not [string]::IsNullOrEmpty($Token)) { [void]$req.Headers.TryAddWithoutValidation('Authorization', ('Bearer ' + $Token)) }
    if ($Headers) { foreach ($k in $Headers.Keys) { [void]$req.Headers.TryAddWithoutValidation([string]$k, [string]$Headers[$k]) } }
    return $req
}

function ConvertTo-ApiResult {
    param($HttpResponse)
    $bytes = $HttpResponse.Content.ReadAsByteArrayAsync().GetAwaiter().GetResult()
    $raw = ''
    if ($bytes -and $bytes.Length -gt 0) { $raw = [Text.Encoding]::UTF8.GetString($bytes) }
    $headers = @{}
    foreach ($h in $HttpResponse.Headers) { $headers[$h.Key.ToLowerInvariant()] = ($h.Value -join ',') }
    foreach ($h in $HttpResponse.Content.Headers) { $headers[$h.Key.ToLowerInvariant()] = ($h.Value -join ',') }
    $ct = ''
    if ($HttpResponse.Content.Headers.ContentType) { $ct = $HttpResponse.Content.Headers.ContentType.ToString() }
    $parsed = $null
    if ($raw.Length -gt 0 -and $ct -match 'json') {
        try { $parsed = ($raw | ConvertFrom-Json) } catch { $parsed = $null }
    }
    return [pscustomobject]@{ Status = [int]$HttpResponse.StatusCode; Body = $parsed; Raw = $raw; Headers = $headers; ContentType = $ct }
}

function Invoke-Api {
    param(
        [Parameter(Position = 0)][string]$Method,
        [Parameter(Position = 1)][string]$Path,
        [string]$Token,
        $Body,
        [string]$RawBody,
        [string]$ContentType = 'application/json',
        [hashtable]$Headers
    )
    $req = New-ApiRequest -Method $Method -Path $Path -Token $Token -Body $Body -RawBody $RawBody -ContentType $ContentType -Headers $Headers
    try {
        $resp = $global:SiHttp.SendAsync($req).GetAwaiter().GetResult()
    } catch {
        $shown = $Path
        $q = $shown.IndexOf('?')
        if ($q -ge 0) { $shown = $shown.Substring(0, $q) }
        throw ('Khong goi duoc {0} {1}: {2}' -f $Method, $shown, (Hide-Secrets $_.Exception.Message))
    }
    return (ConvertTo-ApiResult $resp)
}

# Gui nhieu yeu cau gan nhu dong thoi (de kiem tra tranh chap). Calls: mang hashtable @{Method;Path;Token;Body}.
# Upload multipart (import CSV): truong 'file' kem cac truong chu.
function Invoke-Upload {
    param([string]$Path, [string]$Csv, [string]$Token, [hashtable]$Fields = @{}, [byte[]]$Bytes = $null)
    $req = New-ApiRequest -Method 'POST' -Path $Path -Token $Token -Body $null -RawBody '' -ContentType 'application/json' -Headers $null
    $content = New-Object System.Net.Http.MultipartFormDataContent
    foreach ($k in $Fields.Keys) { $content.Add((New-Object System.Net.Http.StringContent -ArgumentList @([string]$Fields[$k])), [string]$k) }
    # -Bytes: gui dung tung byte cua file that (BOM, CRLF, bang ma) thay vi ma hoa lai chuoi $Csv
    if ($null -eq $Bytes) { $Bytes = [Text.Encoding]::UTF8.GetBytes($Csv) }
    $part = New-Object System.Net.Http.ByteArrayContent -ArgumentList (, $Bytes)
    $part.Headers.ContentType = [System.Net.Http.Headers.MediaTypeHeaderValue]::Parse('text/csv')
    $content.Add($part, 'file', 'import.csv')
    $req.Content = $content
    try {
        $resp = $global:SiHttp.SendAsync($req).GetAwaiter().GetResult()
    } catch {
        throw ('Khong goi duoc POST {0}: {1}' -f $Path, (Hide-Secrets $_.Exception.Message))
    }
    return (ConvertTo-ApiResult $resp)
}

function Invoke-ApiParallel {
    param([object[]]$Calls)
    $tasks = New-Object System.Collections.ArrayList
    foreach ($c in $Calls) {
        $req = New-ApiRequest -Method $c.Method -Path $c.Path -Token $c.Token -Body $c.Body -RawBody '' -ContentType 'application/json' -Headers $null
        [void]$tasks.Add($global:SiHttp.SendAsync($req))
    }
    try {
        [void][System.Threading.Tasks.Task]::WaitAll([System.Threading.Tasks.Task[]]$tasks.ToArray())
    } catch {
        throw ('Yeu cau song song that bai: ' + (Hide-Secrets $_.Exception.Message))
    }
    $out = @()
    foreach ($t in $tasks) { $out += (ConvertTo-ApiResult $t.Result) }
    return $out
}

# ---------------------------------------------------------------- nguoi dung, token

function Get-OwnerToken { return $global:SiCtx.OwnerToken }

function Get-UserToken {
    param($User)
    $r = Invoke-Api POST '/api/auth/login' -Body @{ username = $User.Username; password = $User.Password }
    Assert-Status $r @(200) 'dang nhap'
    Add-Secret $r.Body.accessToken
    return [string]$r.Body.accessToken
}

# Tao nguoi dung qua API bang OWNER (hoac Token chi dinh). Tra ve @{Id; Username; Password; Role}.
function New-TestUser {
    param([string]$Role = 'STAFF', [string]$Prefix = 'u', [string]$Token = '')
    if (-not $Token) { $Token = Get-OwnerToken }
    $pw = New-TestPassword
    $un = New-UniqueName $Prefix
    $r = Invoke-Api POST '/api/users' -Token $Token -Body @{ username = $un; fullName = ('Test ' + $un); role = $Role; password = $pw }
    Assert-Status $r @(201) 'tao nguoi dung'
    return @{ Id = [long]$r.Body.id; Username = $un; Password = $pw; Role = $Role }
}

# Tai khoan MANAGER / STAFF dung chung trong mot lan chay (tao mot lan). Tra ve @{Id; Username; Password; Role; Token}.
function Get-Actor {
    param([ValidateSet('MANAGER', 'STAFF')][string]$Role)
    if (-not $global:SiCtx.Actors) { $global:SiCtx.Actors = @{} }
    if (-not $global:SiCtx.Actors.ContainsKey($Role)) {
        $u = New-TestUser -Role $Role -Prefix ('act-' + $Role.ToLowerInvariant())
        $u.Token = Get-UserToken $u
        $global:SiCtx.Actors[$Role] = $u
    }
    return $global:SiCtx.Actors[$Role]
}

function New-TestSupplier {
    param([string]$Token = '', [string]$Prefix = 'ncc', [int]$LeadTimeDays = 3)
    if (-not $Token) { $Token = Get-OwnerToken }
    $nm = New-UniqueName $Prefix
    $r = Invoke-Api POST '/api/suppliers' -Token $Token -Body @{ name = $nm; leadTimeDays = $LeadTimeDays }
    Assert-Status $r @(201) 'tao NCC'
    return @{ Id = [long]$r.Body.id; Name = $nm }
}

function New-TestSku {
    param([hashtable]$Overrides = @{}, [string]$Token = '')
    if (-not $Token) { $Token = Get-OwnerToken }
    $payload = @{ code = (New-UniqueName 'sku').ToUpperInvariant(); name = 'Test SKU'; baseUnit = 'ml'; trackExpiry = $false }
    foreach ($k in $Overrides.Keys) { $payload[$k] = $Overrides[$k] }
    $r = Invoke-Api POST '/api/skus' -Token $Token -Body $payload
    Assert-Status $r @(201) 'tao SKU'
    return @{ Id = [long]$r.Body.id; Code = [string]$r.Body.code; Detail = $r.Body }
}

# ---------------------------------------------------------------- database cua moi truong thu nghiem

# Chay SQL bang psql trong container thu nghiem (superuser qua socket, khong can mat khau). AsApp: SET ROLE smartinv_app truoc.
function Invoke-DbQuery {
    param([string]$Sql, [switch]$AsApp)
    $ctx = $global:SiCtx
    if (-not $ctx.Container) { throw 'Khong co container database de truy van.' }
    $full = $Sql
    if ($AsApp) { $full = "SET ROLE smartinv_app;`n" + $Sql }
    return (Invoke-Proc -Exe 'docker' -Arguments @('exec', '-i', $ctx.Container, 'psql', '-U', 'postgres', '-d', $ctx.DbName, '-X', '-q', '-A', '-t', '-v', 'ON_ERROR_STOP=1') -StdIn $full -TimeoutSec 60)
}

function Get-DbScalar {
    param([string]$Sql)
    $r = Invoke-DbQuery $Sql
    if ($r.ExitCode -ne 0) { throw ('Truy van database that bai: ' + (Hide-Secrets $r.Err)) }
    $lines = @($r.Out -split "`r?`n" | Where-Object { $_ -ne '' })
    if ($lines.Count -eq 0) { return '' }
    return [string]$lines[0]
}

function Get-AuditCount {
    param([string]$Action = '', [string]$Entity = '', $EntityId = $null, $ActorId = $null)
    $w = @('true')
    if ($Action) { $w += ("action = '" + $Action.Replace("'", "''") + "'") }
    if ($Entity) { $w += ("entity_type = '" + $Entity.Replace("'", "''") + "'") }
    if ($null -ne $EntityId) { $w += ('entity_id = ' + [long]$EntityId) }
    if ($null -ne $ActorId) { $w += ('actor_id = ' + [long]$ActorId) }
    return [int](Get-DbScalar ('SELECT count(*) FROM audit_log WHERE ' + ($w -join ' AND ')))
}

# ---------------------------------------------------------------- bao cao

function Get-RunSummary {
    $all = @($global:SiKit.Results)
    $by = [ordered]@{}
    foreach ($r in $all) {
        if (-not $by.Contains($r.suite)) { $by[$r.suite] = [ordered]@{ total = 0; passed = 0; failed = 0; skipped = 0 } }
        $by[$r.suite].total++
        if ($r.status -eq 'PASS') { $by[$r.suite].passed++ } elseif ($r.status -eq 'FAIL') { $by[$r.suite].failed++ } else { $by[$r.suite].skipped++ }
    }
    return [ordered]@{
        total   = $all.Count
        passed  = @($all | Where-Object { $_.status -eq 'PASS' }).Count
        failed  = @($all | Where-Object { $_.status -eq 'FAIL' }).Count
        skipped = @($all | Where-Object { $_.status -eq 'SKIP' }).Count
        bySuite = $by
    }
}

function Write-RunSummary {
    $s = Get-RunSummary
    Write-Host ''
    Write-Host '=== TONG KET ===' -ForegroundColor Cyan
    foreach ($k in $s.bySuite.Keys) {
        $v = $s.bySuite[$k]
        Write-Host ('{0,-12} tong {1,4}  PASS {2,4}  FAIL {3,3}  SKIP {4,3}' -f $k, $v.total, $v.passed, $v.failed, $v.skipped)
    }
    Write-Host ('{0,-12} tong {1,4}  PASS {2,4}  FAIL {3,3}  SKIP {4,3}' -f 'TAT CA', $s.total, $s.passed, $s.failed, $s.skipped) -ForegroundColor Cyan
    return $s
}

function Write-Reports {
    param([hashtable]$Extra = @{})
    $kit = $global:SiKit
    $finished = Get-Date
    $summary = Get-RunSummary
    $report = [ordered]@{
        runId      = $kit.RunId
        startedAt  = $kit.Started.ToString('o')
        finishedAt = $finished.ToString('o')
        durationSec = [int]($finished - $kit.Started).TotalSeconds
        host       = [ordered]@{ powershell = $PSVersionTable.PSVersion.ToString(); os = [string][Environment]::OSVersion.VersionString }
        info       = $Extra
        summary    = $summary
        results    = @($kit.Results)
    }
    $json = $report | ConvertTo-Json -Depth 8
    $utf8 = New-Object System.Text.UTF8Encoding($false)
    [IO.File]::WriteAllText((Join-Path $kit.ReportDir 'test-report.json'), (Hide-Secrets $json), $utf8)

    $sb = New-Object System.Text.StringBuilder
    [void]$sb.AppendLine('<?xml version="1.0" encoding="UTF-8"?>')
    [void]$sb.AppendLine(('<testsuites name="smart-inventory-{0}" tests="{1}" failures="{2}" skipped="{3}">' -f $kit.RunId, $summary.total, $summary.failed, $summary.skipped))
    foreach ($suiteName in $summary.bySuite.Keys) {
        $rows = @($kit.Results | Where-Object { $_.suite -eq $suiteName })
        $ms = 0
        foreach ($r in $rows) { $ms += [int]$r.durationMs }
        $sv = $summary.bySuite[$suiteName]
        [void]$sb.AppendLine(('  <testsuite name="{0}" tests="{1}" failures="{2}" skipped="{3}" time="{4}">' -f ([Security.SecurityElement]::Escape($suiteName)), $sv.total, $sv.failed, $sv.skipped, ($ms / 1000.0).ToString('0.###', [Globalization.CultureInfo]::InvariantCulture)))
        foreach ($r in $rows) {
            $t = ([int]$r.durationMs / 1000.0).ToString('0.###', [Globalization.CultureInfo]::InvariantCulture)
            $nm = [Security.SecurityElement]::Escape([string]$r.name)
            $cn = [Security.SecurityElement]::Escape([string]$suiteName)
            $msg = [Security.SecurityElement]::Escape([string]$r.message)
            if ($r.status -eq 'PASS') { [void]$sb.AppendLine(('    <testcase classname="{0}" name="{1}" time="{2}"/>' -f $cn, $nm, $t)) }
            elseif ($r.status -eq 'SKIP') { [void]$sb.AppendLine(('    <testcase classname="{0}" name="{1}" time="{2}"><skipped message="{3}"/></testcase>' -f $cn, $nm, $t, $msg)) }
            else { [void]$sb.AppendLine(('    <testcase classname="{0}" name="{1}" time="{2}"><failure message="{3}"/></testcase>' -f $cn, $nm, $t, $msg)) }
        }
        [void]$sb.AppendLine('  </testsuite>')
    }
    [void]$sb.AppendLine('</testsuites>')
    [IO.File]::WriteAllText((Join-Path $kit.ReportDir 'junit.xml'), (Hide-Secrets $sb.ToString()), $utf8)
    Write-Host ('Bao cao: ' + (Join-Path $kit.ReportDir 'test-report.json'))
    Write-Host ('Bao cao: ' + (Join-Path $kit.ReportDir 'junit.xml'))
}
