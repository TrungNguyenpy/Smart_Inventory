# Suite Performance (3.3.4): smoke hieu nang cac endpoint doc cua 3.3 tren du lieu duoc nap QUA API (dung trigger, so cai, idempotency).
# Khong phai tai trong: quy mo nho, chi chan hoi quy ro rang (nguong 3 giay moi lan goi). Chi dung ky tu ASCII (PowerShell 5.1).
Register-Suite -Name 'Performance' -Kind 'Api' -Order 88 -Description 'Smoke hieu nang: nap du lieu qua API, warm-up, do, nguong 3 giay' -Body {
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

    Test-Case 'ghi so do va moi truong chay (perf-smoke.json trong thu muc bao cao)' {
        $pg = Get-DbScalar 'SELECT version()'
        $env = [ordered]@{
            note        = 'Smoke hieu nang quy mo nho, khong phai tai trong; so do phu thuoc may chay.'
            thresholdMs = $S.ThresholdMs
            warmup      = '3 lan moi endpoint, sau do do 7 lan'
            scale       = [ordered]@{ skus = $Scale.Skus; receiptDocs = $Scale.ReceiptDocs; issueDocs = $Scale.IssueDocs; wasteDocs = $Scale.WasteDocs; documentsTotal = $S.Docs; movementsTotal = $S.Movements; lotsTotal = $S.LotCount }
            environment = [ordered]@{ os = [string][Environment]::OSVersion.VersionString; powershell = $PSVersionTable.PSVersion.ToString(); logicalCpus = [Environment]::ProcessorCount; postgres = $pg }
            results     = $S.Report
        }
        $dir = $global:SiKit.ReportDir
        $json = $env | ConvertTo-Json -Depth 6
        [IO.File]::WriteAllText((Join-Path $dir 'perf-smoke.json'), $json, (New-Object System.Text.UTF8Encoding($false)))
        Write-Host ('       Ghi: ' + (Join-Path $dir 'perf-smoke.json'))
        Assert-True ($null -ne $S.Report) 'chua co so do'
    }
}
