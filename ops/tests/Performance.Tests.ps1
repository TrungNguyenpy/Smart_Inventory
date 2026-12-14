# Suite Performance (3.3.4): smoke hieu nang cac endpoint doc cua 3.3 tren du lieu duoc nap QUA API (dung trigger, so cai, idempotency).
# Khong phai tai trong: quy mo nho, chi chan hoi quy ro rang (nguong 3 giay moi lan goi). Chi dung ky tu ASCII (PowerShell 5.1).
Register-Suite -Name 'Performance' -Kind 'Api' -Order 88 -Description 'Smoke hieu nang: nap du lieu qua API, warm-up, do; doc/tao < 3 giay, duyet kiem ke < 10 giay' -Body {
    $ctx = $global:SiCtx
    $S = @{ Skus = @(); ThresholdMs = 3000; Lots = @{} }
    $Scale = @{ Skus = 60; ReceiptDocs = 6; IssueDocs = 400; WasteDocs = 100; Batch = 20 }

    function Get-VnDate { param([int]$Days = 0) return [DateTime]::UtcNow.AddHours(7).AddDays($Days).ToString('yyyy-MM-dd') }

    Test-Case 'nap du lieu smoke qua API: SKU, phieu nhap, xuat, huy (khong tat constraint/trigger)' {
        $tokM = (Get-Actor 'MANAGER').Token
        $tokS = (Get-Actor 'STAFF').Token
        for ($i = 0; $i -lt $Scale.Skus; $i++) {
            $sk = New-TestSku @{ trackExpiry = $true }
            $base = [long](Get-DbScalar ("SELECT id FROM sku_units WHERE sku_id = " + $sk.Id + " AND factor = 1"))
            $S.Skus += , @{ Id = $sk.Id; Code = $sk.Code; Base = $base }
        }
        for ($d = 0; $d -lt $Scale.ReceiptDocs; $d++) {
            $lines = @()
            foreach ($sk in $S.Skus) { $lines += @{ skuId = $sk.Id; unitId = $sk.Base; enteredQty = 100000; lotCode = ('P' + $d); expiryDate = (Get-VnDate (30 + $d * 10)) } }
            $r = Invoke-Api POST '/api/receipts' -Token $tokM -Body @{ requestId = [guid]::NewGuid().ToString(); lines = $lines }
            Assert-Status $r @(201) ('nhap smoke ' + $d)
        }
        $rows = Get-DbScalar ("SELECT count(*) FROM lots WHERE sku_id IN (" + (($S.Skus | ForEach-Object { $_.Id }) -join ',') + ")")
        Assert-Equal ($Scale.Skus * $Scale.ReceiptDocs) $rows 'so lo da nap'
        $out = Invoke-DbQuery ("SELECT sku_id, id FROM lots WHERE lot_code = 'P0' AND sku_id IN (" + (($S.Skus | ForEach-Object { $_.Id }) -join ',') + ")")
        foreach ($ln in @($out.Out -split "`r?`n" | Where-Object { $_ -ne '' })) { $p = $ln.Split('|'); $S.Lots[[long]$p[0]] = [long]$p[1] }
        $rnd = New-Object System.Random 334
        $sent = 0
        while ($sent -lt ($Scale.IssueDocs + $Scale.WasteDocs)) {
            $calls = @()
            for ($j = 0; $j -lt $Scale.Batch; $j++) {
                $sk = $S.Skus[$rnd.Next(0, $S.Skus.Count)]
                if (($sent + $j) % 5 -eq 4) {
                    $calls += @{ Method = 'POST'; Path = '/api/wastes'; Token = $tokS; Body = @{ requestId = [guid]::NewGuid().ToString(); reason = 'smoke'; lines = @(@{ skuId = $sk.Id; unitId = $sk.Base; enteredQty = 1; lotId = $S.Lots[[long]$sk.Id] }) } }
                } else {
                    $calls += @{ Method = 'POST'; Path = '/api/issues'; Token = $tokS; Body = @{ requestId = [guid]::NewGuid().ToString(); lines = @(@{ skuId = $sk.Id; unitId = $sk.Base; enteredQty = 1 }) } }
                }
            }
            $res = Invoke-ApiParallel -Calls $calls
            foreach ($x in $res) { Assert-Status $x @(201) 'phieu smoke' }
            $sent += $Scale.Batch
        }
        $S.Docs = [long](Get-DbScalar 'SELECT count(*) FROM documents')
        $S.Movements = [long](Get-DbScalar 'SELECT count(*) FROM stock_movements')
        $S.LotCount = [long](Get-DbScalar 'SELECT count(*) FROM lots')
        Assert-True ($S.Docs -ge ($Scale.ReceiptDocs + $Scale.IssueDocs + $Scale.WasteDocs)) 'so phieu sau khi nap'
    } -NeedsDb

    Test-Case 'do thoi gian: warm-up roi do (nguong 3 giay moi lan goi), ghi so do vao bao cao' {
        $tok = (Get-Actor 'STAFF').Token
        $sku = $S.Skus[0]
        $paths = [ordered]@{
            'documents (size=100)'            = '/api/documents?size=100'
            'documents type=ISSUE page 2'     = '/api/documents?type=ISSUE&size=100&page=2'
            'documents skuId'                 = ('/api/documents?skuId=' + $sku.Id)
            'inventory/stock (size=100)'      = '/api/inventory/stock?size=100'
            'inventory/stock q'               = '/api/inventory/stock?q=SKU&size=100'
            'inventory/lots (size=100)'       = '/api/inventory/lots?size=100'
            'inventory/lots skuId'            = ('/api/inventory/lots?skuId=' + $sku.Id)
            'inventory/movements skuId'       = ('/api/inventory/movements?skuId=' + $sku.Id + '&size=100')
        }
        $report = [ordered]@{}
        foreach ($name in $paths.Keys) {
            for ($w = 0; $w -lt 3; $w++) { [void](Invoke-Api GET $paths[$name] -Token $tok) }
            $times = @()
            for ($m = 0; $m -lt 7; $m++) {
                $sw = [Diagnostics.Stopwatch]::StartNew()
                $r = Invoke-Api GET $paths[$name] -Token $tok
                $sw.Stop()
                Assert-Status $r @(200) $name
                $times += [int]$sw.ElapsedMilliseconds
            }
            $sorted = @($times | Sort-Object)
            $report[$name] = [ordered]@{ minMs = $sorted[0]; medianMs = $sorted[3]; maxMs = $sorted[6] }
            Write-Host ('       {0,-30} min {1,4} ms  median {2,4} ms  max {3,4} ms' -f $name, $sorted[0], $sorted[3], $sorted[6])
        }
        $S.Report = $report
        $over = @($report.Keys | Where-Object { $report[$_].maxMs -ge $S.ThresholdMs })
        Assert-True ($over.Count -eq 0) ('vuot nguong ' + $S.ThresholdMs + ' ms: ' + ($over -join ', '))
    }

    # ---------------------------------------------------------------- 3.4.4: hieu nang kiem ke (360 va 2000 dong), du lieu nap QUA API

    $Th = @{ ReadCreateMs = 3000; ApproveMs = 10000 }
    $Deep = @{ IssueDocs = 1500 }

    function Get-Stats {
        param([int[]]$Times)
        $s = @($Times | Sort-Object)
        return [ordered]@{ runs = $s.Count; minMs = $s[0]; medianMs = $s[[int][Math]::Floor($s.Count / 2)]; maxMs = $s[$s.Count - 1] }
    }

    function Get-StLines {
        param([string]$Tok, [long]$Id)
        $out = @()
        $page = 0
        while ($page -lt 100) {
            $r = Invoke-Api GET ('/api/stocktakes/' + $Id + '?size=100&page=' + $page) -Token $Tok
            Assert-Status $r @(200) 'doc dong kiem ke'
            $items = @($r.Body.lines.items)
            foreach ($i in $items) { $out += @{ LotId = [long]$i.lot.id; SkuId = [long]$i.sku.id; Cur = [long]$i.currentQty } }
            if ($items.Count -lt 100) { break }
            $page++
        }
        return , $out
    }

    # Dem moi dong theo quy tac i%3: 0 = dem thieu 1 (dieu chinh am), 1 = dem du 1 (duong), 2 = dung (khong chenh lech). Gui song song theo lo $Scale.Batch.
    function Send-StCounts {
        param([string]$Tok, [long]$Id, $Lines)
        $adj = @{ Neg = 0; Pos = 0; Zero = 0 }
        $calls = @()
        $i = 0
        foreach ($ln in $Lines) {
            $mode = $i % 3
            $q = $ln.Cur
            if ($mode -eq 0) { $q = $ln.Cur - 1; $adj.Neg++ } elseif ($mode -eq 1) { $q = $ln.Cur + 1; $adj.Pos++ } else { $adj.Zero++ }
            $calls += @{ Method = 'POST'; Path = ('/api/stocktakes/' + $Id + '/counts'); Token = $Tok; Body = @{ requestId = [guid]::NewGuid().ToString(); lotId = $ln.LotId; unitId = $S.BaseBySku[[long]$ln.SkuId]; enteredQty = $q } }
            $i++
        }
        for ($o = 0; $o -lt $calls.Count; $o += $Scale.Batch) {
            $last = [Math]::Min($o + $Scale.Batch, $calls.Count) - 1
            $chunk = @($calls[$o..$last])
            $res = Invoke-ApiParallel -Calls $chunk
            for ($k = 0; $k -lt $res.Count; $k++) {
                if ($res[$k].Status -ne 201) {
                    $again = Invoke-Api POST $chunk[$k].Path -Token $chunk[$k].Token -Body $chunk[$k].Body
                    Assert-True (@(200, 201) -contains $again.Status) ('dem dong: HTTP ' + $again.Status)
                }
            }
        }
        return $adj
    }

    # Tao dot that (201) de do. Warm-up = mot lan tao + huy cung pham vi; sau do do $Runs lan tao (huy tat ca tru lan cuoi). Moi lan tao la mot nghiep vu that tren SKU hop le.
    function Measure-Create {
        param([long[]]$SkuIds, [int]$Runs)
        $own = Get-OwnerToken
        $tok = (Get-Actor 'MANAGER').Token
        $w = Invoke-Api POST '/api/stocktakes' -Token $tok -Body @{ requestId = [guid]::NewGuid().ToString(); reason = 'warm-up kiem ke'; skuIds = @($SkuIds) }
        Assert-Status $w @(201) 'warm-up tao dot'
        Assert-Status (Invoke-Api POST ('/api/documents/' + $w.Body.id + '/cancel') -Token $own -Body @{ reason = 'huy warm-up' }) @(200) 'huy warm-up'
        $times = @()
        $id = [long]0
        for ($m = 0; $m -lt $Runs; $m++) {
            $sw = [Diagnostics.Stopwatch]::StartNew()
            $r = Invoke-Api POST '/api/stocktakes' -Token $tok -Body @{ requestId = [guid]::NewGuid().ToString(); reason = 'kiem ke do hieu nang'; skuIds = @($SkuIds) }
            $sw.Stop()
            Assert-Status $r @(201) 'tao dot do'
            Assert-True (-not $r.Headers.ContainsKey('idempotent-replayed')) 'tao dot do khong duoc la replay'
            $times += [int]$sw.ElapsedMilliseconds
            if ($m -lt ($Runs - 1)) { Assert-Status (Invoke-Api POST ('/api/documents/' + $r.Body.id + '/cancel') -Token $own -Body @{ reason = 'huy lan do' }) @(200) 'huy lan do' } else { $id = [long]$r.Body.id }
        }
        return @{ Id = $id; Times = $times }
    }

    function Measure-Reads {
        param([string]$Tok, $Paths)
        $report = [ordered]@{}
        foreach ($name in $Paths.Keys) {
            for ($w = 0; $w -lt 3; $w++) { [void](Invoke-Api GET $Paths[$name] -Token $Tok) }
            $times = @()
            for ($m = 0; $m -lt 7; $m++) {
                $sw = [Diagnostics.Stopwatch]::StartNew()
                $r = Invoke-Api GET $Paths[$name] -Token $Tok
                $sw.Stop()
                Assert-Status $r @(200) $name
                $times += [int]$sw.ElapsedMilliseconds
            }
            $st = Get-Stats $times
            $report[$name] = $st
            Write-Host ('       {0,-34} min {1,4} ms  median {2,4} ms  max {3,4} ms' -f $name, $st.minMs, $st.medianMs, $st.maxMs)
        }
        $over = @($report.Keys | Where-Object { $report[$_].maxMs -ge $Th.ReadCreateMs })
        Assert-True ($over.Count -eq 0) ('vuot nguong ' + $Th.ReadCreateMs + ' ms: ' + ($over -join ', '))
        return $report
    }

    # Duyet that (khong replay, dot DRAFT): do thoi gian, kiem so dieu chinh am/duong va so bien dong.
    function Measure-Approve {
        param([long]$Id, $Adj, [string]$What)
        $own = Get-OwnerToken
        Assert-Equal 'DRAFT' (Get-DbScalar ('SELECT status FROM documents WHERE id = ' + $Id)) ($What + ': truoc duyet')
        Assert-Equal 0 (Get-DbScalar ('SELECT count(*) FROM stock_movements WHERE document_id = ' + $Id)) ($What + ': truoc duyet chua co bien dong')
        $sw = [Diagnostics.Stopwatch]::StartNew()
        $r = Invoke-Api POST ('/api/stocktakes/' + $Id + '/approve') -Token $own -Body @{ requestId = [guid]::NewGuid().ToString(); reason = 'duyet do hieu nang' }
        $sw.Stop()
        Assert-Status $r @(200) ($What + ': duyet')
        Assert-True (-not $r.Headers.ContainsKey('idempotent-replayed')) ($What + ': duyet khong duoc la replay')
        $ms = [int]$sw.ElapsedMilliseconds
        $list = @($r.Body.adjustments)
        $neg = @($list | Where-Object { [long]$_.delta -lt 0 }).Count
        $pos = @($list | Where-Object { [long]$_.delta -gt 0 }).Count
        Assert-Equal ($Adj.Neg + $Adj.Pos) $list.Count ($What + ': so dieu chinh')
        Assert-Equal $Adj.Neg $neg ($What + ': so dieu chinh am')
        Assert-Equal $Adj.Pos $pos ($What + ': so dieu chinh duong')
        Assert-True ($list.Count -ge 100) ($What + ': can >= 100 dong dieu chinh')
        Assert-Equal 'POSTED' (Get-DbScalar ('SELECT status FROM documents WHERE id = ' + $Id)) ($What + ': sau duyet')
        Assert-Equal $list.Count (Get-DbScalar ('SELECT count(*) FROM stock_movements WHERE document_id = ' + $Id)) ($What + ': so bien dong')
        Assert-True ($ms -lt $Th.ApproveMs) ($What + ': duyet ' + $ms + ' ms vuot nguong ' + $Th.ApproveMs + ' ms')
        Write-Host ('       {0}: duyet {1} dong dieu chinh ({2} am, {3} duong) trong {4} ms' -f $What, $list.Count, $neg, $pos, $ms)
        return @{ Ms = $ms; Adjusted = $list.Count; Negative = $neg; Positive = $pos; Movements = $list.Count }
    }

    function Get-StDataset {
        return [ordered]@{
            documents = [long](Get-DbScalar 'SELECT count(*) FROM documents')
            movements = [long](Get-DbScalar 'SELECT count(*) FROM stock_movements')
            lots = [long](Get-DbScalar 'SELECT count(*) FROM lots')
            countHistoryRows = [long](Get-DbScalar 'SELECT count(*) FROM stocktake_count_history')
            auditRows = [long](Get-DbScalar 'SELECT count(*) FROM audit_log')
        }
    }

    Test-Case 'nap lich su sau (3.4.4): them 1500 phieu ISSUE qua API de lich su lo day truoc khi kiem ke' {
        $tokS = (Get-Actor 'STAFF').Token
        $S.BaseBySku = @{}
        foreach ($sk in $S.Skus) { $S.BaseBySku[[long]$sk.Id] = [long]$sk.Base }
        $rnd = New-Object System.Random 3441
        $before = [long](Get-DbScalar 'SELECT count(*) FROM stock_movements')
        $sent = 0
        while ($sent -lt $Deep.IssueDocs) {
            $calls = @()
            for ($j = 0; $j -lt $Scale.Batch; $j++) {
                $sk = $S.Skus[$rnd.Next(0, $S.Skus.Count)]
                $calls += @{ Method = 'POST'; Path = '/api/issues'; Token = $tokS; Body = @{ requestId = [guid]::NewGuid().ToString(); lines = @(@{ skuId = $sk.Id; unitId = $sk.Base; enteredQty = 1 }) } }
            }
            foreach ($x in (Invoke-ApiParallel -Calls $calls)) { Assert-Status $x @(201) 'phieu xuat lich su sau' }
            $sent += $Scale.Batch
        }
        $after = [long](Get-DbScalar 'SELECT count(*) FROM stock_movements')
        Assert-True (($after - $before) -ge $Deep.IssueDocs) 'so bien dong them'
        $S.DeepIssueDocs = $sent
        $S.PerLotMaxHistory = [long](Get-DbScalar 'SELECT max(c) FROM (SELECT count(*) c FROM stock_movements GROUP BY lot_id) x')
        Write-Host ('       Them ' + $sent + ' phieu ISSUE; lo co nhieu bien dong nhat: ' + $S.PerLotMaxHistory)
    } -NeedsDb

    Test-Case 'kiem ke 360 dong (60 SKU x 6 lo): do tao (warm-up + 3 lan), dem het dong, do doc chi tiet/lich su' {
        $skuIds = @($S.Skus | ForEach-Object { [long]$_.Id })
        $tokS = (Get-Actor 'STAFF').Token
        $c = Measure-Create $skuIds 3
        $over = @($c.Times | Where-Object { $_ -ge $Th.ReadCreateMs })
        Assert-True ($over.Count -eq 0) ('tao 360 dong vuot nguong ' + $Th.ReadCreateMs + ' ms: ' + ($c.Times -join ', '))
        $S.St360Id = $c.Id
        $lines = Get-StLines $tokS $c.Id
        Assert-Equal 360 $lines.Count 'so dong dot 360'
        Assert-Equal 360 (Get-DbScalar ('SELECT count(*) FROM stocktake_lines WHERE document_id = ' + $c.Id)) 'so dong trong DB'
        $S.St360Adj = Send-StCounts $tokS $c.Id $lines
        Assert-Equal 360 (Get-DbScalar ('SELECT count(*) FROM stocktake_count_history WHERE document_id = ' + $c.Id)) 'lich su dem 360'
        $paths = [ordered]@{
            'stocktake 360 view page 0'        = ('/api/stocktakes/' + $c.Id + '?size=100')
            'stocktake 360 view page 3'        = ('/api/stocktakes/' + $c.Id + '?size=100&page=3')
            'stocktake 360 hasVariance'        = ('/api/stocktakes/' + $c.Id + '?size=100&hasVariance=true')
            'stocktake 360 counts (size=100)'  = ('/api/stocktakes/' + $c.Id + '/counts?size=100')
            'stocktake 360 counts by lot'      = ('/api/stocktakes/' + $c.Id + '/counts?lotId=' + $lines[0].LotId)
        }
        $S.St360Reads = Measure-Reads $tokS $paths
        $S.St360CreateTimes = $c.Times
    } -NeedsDb

    Test-Case 'duyet kiem ke 360 dong tren du lieu lich su sau (nguong 10 giay): warm-up duyet, roi duyet that, >= 100 dieu chinh gom dieu chinh am' {
        $own = Get-OwnerToken
        # Warm-up duyet: mot dot nho (1 SKU moi), dem lech, duyet that truoc khi do.
        $w = New-TestSku @{ trackExpiry = $true }
        $wb = [long](Get-DbScalar ('SELECT id FROM sku_units WHERE sku_id = ' + $w.Id + ' AND factor = 1'))
        Assert-Status (Invoke-Api POST '/api/receipts' -Token (Get-Actor 'MANAGER').Token -Body @{ requestId = [guid]::NewGuid().ToString(); lines = @(@{ skuId = $w.Id; unitId = $wb; enteredQty = 1000; lotCode = 'W'; expiryDate = (Get-VnDate 60) }) }) @(201) 'nhap warm-up'
        $wl = [long](Get-DbScalar ('SELECT id FROM lots WHERE sku_id = ' + $w.Id))
        $ws = Invoke-Api POST '/api/stocktakes' -Token (Get-Actor 'MANAGER').Token -Body @{ requestId = [guid]::NewGuid().ToString(); reason = 'warm-up duyet'; skuIds = @($w.Id) }
        Assert-Status $ws @(201) 'tao dot warm-up'
        Assert-Status (Invoke-Api POST ('/api/stocktakes/' + $ws.Body.id + '/counts') -Token (Get-Actor 'STAFF').Token -Body @{ requestId = [guid]::NewGuid().ToString(); lotId = $wl; unitId = $wb; enteredQty = 999 }) @(201) 'dem warm-up'
        Assert-Status (Invoke-Api POST ('/api/stocktakes/' + $ws.Body.id + '/approve') -Token $own -Body @{ requestId = [guid]::NewGuid().ToString(); reason = 'duyet warm-up' }) @(200) 'duyet warm-up'

        $S.St360Approve = Measure-Approve $S.St360Id $S.St360Adj 'kiem ke 360 dong'
        Assert-True ($S.St360Approve.Negative -gt 0) 'phai co dieu chinh am'
    } -NeedsDb

    Test-Case 'kiem ke 2000 dong (200 SKU x 10 lo, toi da): nap qua API, do tao, dem het dong, do doc, duyet (nguong 10 giay)' {
        $tokS = (Get-Actor 'STAFF').Token
        $tokM = (Get-Actor 'MANAGER').Token
        $big = @()
        for ($i = 0; $i -lt 200; $i++) { $sk = New-TestSku @{ trackExpiry = $true }; $big += , @{ Id = [long]$sk.Id } }
        $ids = ($big | ForEach-Object { $_.Id }) -join ','
        $out = Invoke-DbQuery ('SELECT sku_id, id FROM sku_units WHERE factor = 1 AND sku_id IN (' + $ids + ')')
        foreach ($ln in @($out.Out -split "`r?`n" | Where-Object { $_ -ne '' })) { $p = $ln.Split('|'); $S.BaseBySku[[long]$p[0]] = [long]$p[1] }
        for ($l = 0; $l -lt 10; $l++) {
            $lines = @()
            foreach ($sk in $big) { $lines += @{ skuId = $sk.Id; unitId = $S.BaseBySku[[long]$sk.Id]; enteredQty = 50000; lotCode = ('M' + $l); expiryDate = (Get-VnDate (40 + $l * 7)) } }
            Assert-Status (Invoke-Api POST '/api/receipts' -Token $tokM -Body @{ requestId = [guid]::NewGuid().ToString(); lines = $lines }) @(201) ('nhap lo M' + $l)
        }
        Assert-Equal 2000 (Get-DbScalar ('SELECT count(*) FROM lots WHERE sku_id IN (' + $ids + ')')) 'so lo 2000'
        $skuIds = @($big | ForEach-Object { [long]$_.Id })
        $c = Measure-Create $skuIds 3
        $over = @($c.Times | Where-Object { $_ -ge $Th.ReadCreateMs })
        Assert-True ($over.Count -eq 0) ('tao 2000 dong vuot nguong ' + $Th.ReadCreateMs + ' ms: ' + ($c.Times -join ', '))
        $lines2 = Get-StLines $tokS $c.Id
        Assert-Equal 2000 $lines2.Count 'so dong dot 2000'
        $adj = Send-StCounts $tokS $c.Id $lines2
        Assert-Equal 2000 (Get-DbScalar ('SELECT count(*) FROM stocktake_count_history WHERE document_id = ' + $c.Id)) 'lich su dem 2000'
        $paths = [ordered]@{
            'stocktake 2000 view page 0'       = ('/api/stocktakes/' + $c.Id + '?size=100')
            'stocktake 2000 view page 19'      = ('/api/stocktakes/' + $c.Id + '?size=100&page=19')
            'stocktake 2000 hasVariance'       = ('/api/stocktakes/' + $c.Id + '?size=100&hasVariance=true')
            'stocktake 2000 counts (size=100)' = ('/api/stocktakes/' + $c.Id + '/counts?size=100')
        }
        $S.St2000Reads = Measure-Reads $tokS $paths
        $S.St2000Create = $c.Times
        $S.St2000Adj = $adj
        $S.St2000Approve = Measure-Approve $c.Id $adj 'kiem ke 2000 dong'
        $S.Dataset = Get-StDataset
    } -NeedsDb

    # ---------------------------------------------------------------- 3.5.5a: cac API doc cua 3.5 va import 500 SKU

    Test-Case '3.5: canh bao, goi y nhap, don da dat, nhat ky - doc < 3 giay tren du lieu da nap' {
        $tok = (Get-Actor 'MANAGER').Token
        $paths = [ordered]@{
            'alerts (size=100)'                = '/api/alerts?size=100'
            'replenishment (size=100)'         = '/api/replenishment/suggestions?size=100'
            'replenishment detail'             = ('/api/replenishment/suggestions/' + $S.Skus[0].Id)
            'expected-orders (size=100)'       = '/api/expected-orders?size=100'
            'audit-logs (size=100)'            = '/api/audit-logs?size=100'
            'audit-logs action=POST'           = '/api/audit-logs?action=POST&size=100'
        }
        $S.Reads35Dataset = @{ skus = [long](Get-DbScalar 'SELECT count(*) FROM skus'); auditRows = [long](Get-DbScalar 'SELECT count(*) FROM audit_log') }
        $S.Reads35 = Measure-Reads $tok $paths
    } -NeedsDb

    Test-Case '3.5: import 500 SKU qua API - xem truoc < 3 giay, ghi < 30 giay' {
        $tok = (Get-Actor 'MANAGER').Token
        $p = (New-UniqueName 'im5').ToUpperInvariant()
        $sb = New-Object System.Text.StringBuilder
        [void]$sb.Append("code,name,category,baseUnit,trackExpiry,minStock,unit1Code,unit1Factor`n")
        for ($i = 1; $i -le 500; $i++) { [void]$sb.Append("$p-$i,SKU import $i,perf,ml,false,100,thung,12000`n") }
        $csv = $sb.ToString()
        Assert-Status (Invoke-Upload '/api/imports/skus/preview' $csv $tok) @(200) 'warm-up xem truoc'
        $sw = [Diagnostics.Stopwatch]::StartNew()
        $pre = Invoke-Upload '/api/imports/skus/preview' $csv $tok
        $sw.Stop()
        $previewMs = [int]$sw.ElapsedMilliseconds
        Assert-Status $pre @(200) 'xem truoc'
        Assert-True ($pre.Body.valid -eq $true) 'file hop le'
        $sw = [Diagnostics.Stopwatch]::StartNew()
        $r = Invoke-Upload '/api/imports/skus' $csv $tok
        $sw.Stop()
        $commitMs = [int]$sw.ElapsedMilliseconds
        Assert-Status $r @(201) 'ghi'
        Assert-Equal 500 $r.Body.created 'so SKU tao'
        $S.Import500 = @{ previewMs = $previewMs; commitMs = $commitMs }
        Write-Host ('       import 500 SKU: xem truoc ' + $previewMs + ' ms, ghi ' + $commitMs + ' ms')
        Assert-True ($previewMs -lt 3000) ('xem truoc mat ' + $previewMs + ' ms')
        Assert-True ($commitMs -lt 30000) ('ghi mat ' + $commitMs + ' ms')
    } -NeedsDb

    Test-Case 'ghi so do va moi truong chay (perf-smoke.json trong thu muc bao cao)' {
        $pg = Get-DbScalar 'SELECT version()'
        $env = [ordered]@{
            note        = 'Smoke hieu nang quy mo nho, khong phai tai trong; so do phu thuoc may chay.'
            thresholdMs = $S.ThresholdMs
            thresholds  = [ordered]@{ readAndCreateMs = $Th.ReadCreateMs; approveMs = $Th.ApproveMs; note = 'Khong ha nguong de PASS' }
            warmup      = '3 lan moi endpoint, sau do do 7 lan'
            scale       = [ordered]@{ skus = $Scale.Skus; receiptDocs = $Scale.ReceiptDocs; issueDocs = $Scale.IssueDocs; wasteDocs = $Scale.WasteDocs; documentsTotal = $S.Docs; movementsTotal = $S.Movements; lotsTotal = $S.LotCount }
            environment = [ordered]@{ os = [string][Environment]::OSVersion.VersionString; powershell = $PSVersionTable.PSVersion.ToString(); logicalCpus = [Environment]::ProcessorCount; postgres = $pg }
            results     = $S.Report
            phase35     = [ordered]@{ dataset = $S.Reads35Dataset; reads = $S.Reads35; import500Skus = $S.Import500 }
            stocktakes  = [ordered]@{
                method = 'Tao: 1 lan tao+huy lam warm-up roi do 3 lan tao that (huy cac lan truoc). Doc: warm-up 3 lan, do 7 lan. Duyet: warm-up bang mot dot nho da duyet, sau do duyet that MOT lan moi dot (khong replay); duyet khong lap lai duoc vi dot POSTED.'
                dataset = $S.Dataset
                deepHistory = [ordered]@{ extraIssueDocsViaApi = $S.DeepIssueDocs; maxMovementsPerLot = $S.PerLotMaxHistory }
                lines360 = [ordered]@{
                    lines = 360; skus = 60; lotsPerSku = 6; movementsPosted = $S.St360Approve.Movements
                    adjustedLines = $S.St360Approve.Adjusted; negativeAdjustmentLines = $S.St360Approve.Negative; positiveAdjustmentLines = $S.St360Approve.Positive
                    createWarmup = 1; createMeasurements = $S.St360CreateTimes.Count; create = (Get-Stats $S.St360CreateTimes)
                    approveWarmup = 1; approveMeasurements = 1; approveMs = $S.St360Approve.Ms; reads = $S.St360Reads
                }
                lines2000 = [ordered]@{
                    lines = 2000; skus = 200; lotsPerSku = 10; movementsPosted = $S.St2000Approve.Movements
                    adjustedLines = $S.St2000Approve.Adjusted; negativeAdjustmentLines = $S.St2000Approve.Negative; positiveAdjustmentLines = $S.St2000Approve.Positive
                    createWarmup = 1; createMeasurements = $S.St2000Create.Count; create = (Get-Stats $S.St2000Create)
                    approveWarmup = 1; approveMeasurements = 1; approveMs = $S.St2000Approve.Ms; reads = $S.St2000Reads
                }
            }
        }
        $dir = $global:SiKit.ReportDir
        $json = $env | ConvertTo-Json -Depth 6
        [IO.File]::WriteAllText((Join-Path $dir 'perf-smoke.json'), $json, (New-Object System.Text.UTF8Encoding($false)))
        Write-Host ('       Ghi: ' + (Join-Path $dir 'perf-smoke.json'))
        Assert-True ($null -ne $S.Report) 'chua co so do'
        Assert-True (($null -ne $S.St360Approve) -and ($null -ne $S.St2000Approve)) 'chua co so do kiem ke'
    }
}
