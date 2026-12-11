# Suite Integration (3.3.4): nghiem thu xuyen suot OPENING/RECEIPT/ISSUE/WASTE, danh sach phieu, tra cuu kho. Chi dung ky tu ASCII (PowerShell 5.1).
# Khong them nghiep vu. Bat bien toan cuc duoc kiem o suite Invariants (chay sau cac suite ghi kho).
Register-Suite -Name 'Integration' -Kind 'Api' -Order 86 -Description 'Nghiem thu 3.3: vong doi phieu, vai tro, hop dong loi, idempotency cheo, tranh chap hon hop' -Body {
    $ctx = $global:SiCtx

    function Get-VnDate {
        param([int]$Days = 0)
        return [DateTime]::UtcNow.AddHours(7).AddDays($Days).ToString('yyyy-MM-dd')
    }
    function New-XSku {
        $sk = New-TestSku @{ trackExpiry = $true }
        $base = [long](Get-DbScalar ("SELECT id FROM sku_units WHERE sku_id = " + $sk.Id + " AND factor = 1"))
        return @{ Id = $sk.Id; Code = $sk.Code; Base = $base }
    }
    function New-XLine {
        param($Sku, [long]$Qty, [string]$Lot = '', $Lotid = $null, $Exp = 60)
        $l = @{ skuId = $Sku.Id; unitId = $Sku.Base; enteredQty = $Qty }
        if ($Lot) { $l.lotCode = $Lot; $l.expiryDate = (Get-VnDate $Exp) }
        if ($null -ne $Lotid) { $l.lotId = [long]$Lotid }
        return $l
    }
    function Send-X {
        param([string]$Type, $Sku, [string]$Rid, [string]$Role = 'MANAGER', [string]$LotCode = '', $LotId = $null, [long]$Qty = 1)
        $b = @{ requestId = $Rid }
        switch ($Type) {
            'OPENING' { $b.lines = @(New-XLine $Sku $Qty $LotCode); $p = '/api/openings' }
            'RECEIPT' { $b.lines = @(New-XLine $Sku $Qty $LotCode); $p = '/api/receipts' }
            'ISSUE'   { $b.lines = @(New-XLine $Sku $Qty); $p = '/api/issues' }
            'WASTE'   { $b.lines = @(New-XLine $Sku $Qty '' $LotId); $b.reason = 'do vo'; $p = '/api/wastes' }
        }
        return (Invoke-Api POST $p -Token (Get-Actor $Role).Token -Body $b)
    }
    function Get-LotIdX { param($Sku, [string]$Code) return [long](Get-DbScalar ("SELECT id FROM lots WHERE sku_id = " + $Sku.Id + " AND lot_code = '" + $Code + "'")) }
    function Get-BalX { param($Sku) return [long](Get-DbScalar ("SELECT coalesce(sum(quantity),0) FROM stock_balances WHERE sku_id = " + $Sku.Id)) }
    function Get-Rd {
        param([string]$Path, [string]$Role = 'STAFF')
        $tok = if ($Role -eq 'OWNER') { Get-OwnerToken } else { (Get-Actor $Role).Token }
        $r = Invoke-Api GET $Path -Token $tok
        Assert-Status $r @(200) $Path
        return $r
    }

    Test-Case 'vong doi: OPENING -> RECEIPT -> ISSUE -> WASTE khop giua phieu, tra cuu kho va so cai' {
        $s = New-XSku
        Assert-Status (Send-X 'OPENING' $s ([guid]::NewGuid().ToString()) 'MANAGER' 'OP' $null 1000) @(201) 'opening'
        Assert-Status (Send-X 'RECEIPT' $s ([guid]::NewGuid().ToString()) 'MANAGER' 'RC' $null 500) @(201) 'receipt'
        Assert-Status (Send-X 'ISSUE' $s ([guid]::NewGuid().ToString()) 'STAFF' '' $null 300) @(201) 'issue'
        $op = Get-LotIdX $s 'OP'
        Assert-Status (Send-X 'WASTE' $s ([guid]::NewGuid().ToString()) 'STAFF' '' $op 100) @(201) 'waste'
        Assert-Equal 1100 (Get-BalX $s) 'ton theo so du'
        Assert-Equal 1100 (Get-DbScalar ("SELECT coalesce(sum(qty_delta),0) FROM stock_movements WHERE sku_id = " + $s.Id)) 'ton theo so cai'
        $st = Get-Rd ('/api/inventory/stock?hasStock=false&q=' + $s.Code)
        Assert-Equal 1 $st.Body.totalItems 'so SKU'
        Assert-Equal 1100 $st.Body.items[0].quantity 'quantity /stock'
        Assert-Equal 2 (Get-Rd ('/api/inventory/lots?skuId=' + $s.Id)).Body.totalItems 'so lo'
        Assert-Equal 4 (Get-Rd ('/api/inventory/movements?skuId=' + $s.Id)).Body.totalItems 'so bien dong'
        Assert-Equal 4 (Get-Rd ('/api/documents?skuId=' + $s.Id)).Body.totalItems 'so phieu'
        foreach ($t in @('OPENING', 'RECEIPT', 'ISSUE', 'WASTE')) {
            Assert-Equal 1 (Get-Rd ('/api/documents?skuId=' + $s.Id + '&type=' + $t)).Body.totalItems ('so phieu ' + $t)
        }
        Assert-Equal 600 (Get-DbScalar ("SELECT quantity FROM stock_balances WHERE lot_id = " + $op)) 'lo OP: FEFO xuat 300 truoc, huy 100'
    }

    Test-Case 'audit: moi phieu ghi so co dung mot audit POST; FEFO_OVERRIDE la audit bo sung; replay khong them audit' {
        $s = New-XSku
        Assert-Status (Send-X 'RECEIPT' $s ([guid]::NewGuid().ToString()) 'MANAGER' 'OLD' $null 100) @(201) 'nhap OLD'
        $b = @{ requestId = [guid]::NewGuid().ToString(); lines = @(@{ skuId = $s.Id; unitId = $s.Base; enteredQty = 100; lotCode = 'NEW'; expiryDate = (Get-VnDate 200) }) }
        Assert-Status (Invoke-Api POST '/api/receipts' -Token (Get-Actor 'MANAGER').Token -Body $b) @(201) 'nhap NEW'
        $new = Get-LotIdX $s 'NEW'
        $rid = [guid]::NewGuid().ToString()
        $body = @{ requestId = $rid; lines = @(@{ skuId = $s.Id; unitId = $s.Base; enteredQty = 10; lotId = $new; fefoOverrideReason = 'khach yeu cau lo moi' }) }
        $r1 = Invoke-Api POST '/api/issues' -Token (Get-Actor 'MANAGER').Token -Body $body
        Assert-Status $r1 @(201) 'xuat lo moi'
        $id = [long]$r1.Body.id
        Assert-Equal 1 (Get-AuditCount -Action 'POST' -Entity 'document' -EntityId $id) 'audit POST'
        Assert-Equal 1 (Get-AuditCount -Action 'FEFO_OVERRIDE' -Entity 'document' -EntityId $id) 'audit FEFO_OVERRIDE'
        $r2 = Invoke-Api POST '/api/issues' -Token (Get-Actor 'MANAGER').Token -Body $body
        Assert-Status $r2 @(200) 'replay'
        Assert-Equal 'true' $r2.Headers['idempotent-replayed'] 'header replay'
        Assert-Equal 1 (Get-AuditCount -Action 'POST' -Entity 'document' -EntityId $id) 'audit POST sau replay'
        Assert-Equal 1 (Get-AuditCount -Action 'FEFO_OVERRIDE' -Entity 'document' -EntityId $id) 'audit FEFO sau replay'
        $w = Send-X 'WASTE' $s ([guid]::NewGuid().ToString()) 'STAFF' '' $new 5
        Assert-Status $w @(201) 'huy'
        Assert-Equal 1 (Get-AuditCount -Action 'POST' -Entity 'document' -EntityId ([long]$w.Body.id)) 'audit POST huy'
        Assert-Equal 0 (Get-AuditCount -Action 'FEFO_OVERRIDE' -Entity 'document' -EntityId ([long]$w.Body.id)) 'huy khong co FEFO_OVERRIDE'
    }

    Test-Case 'vai tro va hop dong loi RFC 9457: errors[] chi co o loi validation' {
        $s = New-XSku
        Assert-Status (Send-X 'RECEIPT' $s ([guid]::NewGuid().ToString()) 'MANAGER' 'A' $null 10) @(201) 'nhap'
        foreach ($role in @('OWNER', 'MANAGER', 'STAFF')) {
            foreach ($p in @('/api/documents', '/api/inventory/stock', ('/api/inventory/lots?skuId=' + $s.Id), ('/api/inventory/movements?skuId=' + $s.Id))) {
                Assert-Status (Get-Rd $p $role) @(200) ($role + ' ' + $p)
            }
        }
        Assert-Problem (Invoke-Api GET '/api/documents') 401 'UNAUTHENTICATED' '401 doc'
        Assert-Problem (Invoke-Api POST '/api/issues' -Body @{}) 401 'UNAUTHENTICATED' '401 ghi'
        $r403 = Send-X 'OPENING' $s ([guid]::NewGuid().ToString()) 'STAFF' 'O2' $null 1
        Assert-Problem $r403 403 'FORBIDDEN' 'STAFF khong duoc OPENING'
        Assert-True ($r403.Body.PSObject.Properties.Name -notcontains 'errors') '403 khong co errors'
        Assert-Problem (Invoke-Api GET '/api/khong-ton-tai' -Token (Get-Actor 'MANAGER').Token) 404 'NOT_FOUND' '404'
        Assert-Problem (Invoke-Api DELETE '/api/receipts' -Token (Get-Actor 'MANAGER').Token) 405 'METHOD_NOT_ALLOWED' '405'
        $v = Invoke-Api GET '/api/documents?page=-1' -Token (Get-Actor 'MANAGER').Token
        Assert-Problem $v 422 'VALIDATION_FAILED' '422 list'
        Assert-True (@($v.Body.errors).Count -ge 1) '422 co errors[]'
        $v2 = Invoke-Api POST '/api/receipts' -Token (Get-Actor 'MANAGER').Token -Body @{ requestId = [guid]::NewGuid().ToString(); lines = @() }
        Assert-Problem $v2 422 'VALIDATION_FAILED' '422 ghi'
        Assert-True (@($v2.Body.errors).Count -ge 1) '422 ghi co errors[]'
        $c = Send-X 'ISSUE' $s ([guid]::NewGuid().ToString()) 'STAFF' '' $null 99999
        Assert-Problem $c 409 'INSUFFICIENT_STOCK' '409 thieu ton'
        Assert-True ($c.Body.PSObject.Properties.Name -notcontains 'errors') '409 khong co errors'
        Assert-True ($c.Raw -notmatch 'Exception|org\.springframework|SELECT ') 'khong lo chi tiet he thong'
        $rid = [guid]::NewGuid().ToString()
        Assert-Status (Send-X 'ISSUE' $s $rid 'STAFF' '' $null 1) @(201) 'xuat 1'
        $i = Send-X 'ISSUE' $s $rid 'STAFF' '' $null 2
        Assert-Problem $i 409 'IDEMPOTENCY_CONFLICT' '409 idempotency'
        Assert-True ($i.Body.PSObject.Properties.Name -notcontains 'errors') '409 idempotency khong co errors'
    }

    Test-Case 'idempotency cheo OPENING/RECEIPT/ISSUE/WASTE: dung requestId khac loai -> 409; replay khong tao them gi' {
        $s = New-XSku
        Assert-Status (Send-X 'RECEIPT' $s ([guid]::NewGuid().ToString()) 'MANAGER' 'STOCK' $null 1000) @(201) 'nhap'
        $stock = Get-LotIdX $s 'STOCK'
        $types = @('OPENING', 'RECEIPT', 'ISSUE', 'WASTE')
        $rids = @{}
        $ids = @{}
        $n = 0
        foreach ($t in $types) {
            $n++
            $rids[$t] = [guid]::NewGuid().ToString()
            $r = Send-X $t $s $rids[$t] 'MANAGER' ('L' + $t + $n) $stock 5
            Assert-Status $r @(201) ('tao ' + $t)
            $ids[$t] = [long]$r.Body.id
        }
        $docs0 = Get-DbScalar 'SELECT count(*) FROM documents'
        $mov0 = Get-DbScalar 'SELECT count(*) FROM stock_movements'
        $aud0 = Get-DbScalar 'SELECT count(*) FROM audit_log'
        foreach ($owner in $types) {
            foreach ($other in $types) {
                if ($owner -eq $other) { continue }
                $r = Send-X $other $s $rids[$owner] 'MANAGER' ('X' + $owner + $other) $stock 5
                Assert-Problem $r 409 'IDEMPOTENCY_CONFLICT' ($owner + ' -> ' + $other)
            }
        }
        foreach ($t in $types) {
            $r = Send-X $t $s $rids[$t] 'MANAGER' ('L' + $t + ($types.IndexOf($t) + 1)) $stock 5
            Assert-Status $r @(200) ('replay ' + $t)
            Assert-Equal 'true' $r.Headers['idempotent-replayed'] ('header ' + $t)
            Assert-Equal $ids[$t] $r.Body.id ('cung phieu ' + $t)
        }
        Assert-Equal $docs0 (Get-DbScalar 'SELECT count(*) FROM documents') 'khong them phieu'
        Assert-Equal $mov0 (Get-DbScalar 'SELECT count(*) FROM stock_movements') 'khong them bien dong'
        Assert-Equal $aud0 (Get-DbScalar 'SELECT count(*) FROM audit_log') 'khong them audit'
    }

    Test-Case 'tranh chap hon hop: nhap/xuat/huy/trung requestId dong thoi, khong 5xx, khong mat hay ghi trung' {
        $a = New-XSku
        $b = New-XSku
        Assert-Status (Send-X 'RECEIPT' $a ([guid]::NewGuid().ToString()) 'MANAGER' 'BASE' $null 100000) @(201) 'nhap a'
        Assert-Status (Send-X 'RECEIPT' $b ([guid]::NewGuid().ToString()) 'MANAGER' 'BASE' $null 100000) @(201) 'nhap b'
        $la = Get-LotIdX $a 'BASE'
        $lb = Get-LotIdX $b 'BASE'
        $tokS = (Get-Actor 'STAFF').Token
        $tokM = (Get-Actor 'MANAGER').Token
        $dup = [guid]::NewGuid().ToString()
        $calls = @()
        for ($i = 0; $i -lt 24; $i++) {
            switch ($i % 6) {
                0 { $calls += @{ Method = 'POST'; Path = '/api/receipts'; Token = $tokM; Body = @{ requestId = [guid]::NewGuid().ToString(); lines = @((New-XLine $a 10 ('C' + $i)), (New-XLine $b 10 ('C' + $i))) } } }
                1 { $calls += @{ Method = 'POST'; Path = '/api/issues'; Token = $tokS; Body = @{ requestId = [guid]::NewGuid().ToString(); lines = @((New-XLine $a 7), (New-XLine $b 7)) } } }
                2 { $calls += @{ Method = 'POST'; Path = '/api/wastes'; Token = $tokS; Body = @{ requestId = [guid]::NewGuid().ToString(); reason = 'do vo'; lines = @((New-XLine $a 3 '' $la), (New-XLine $b 3 '' $lb)) } } }
                3 { $calls += @{ Method = 'POST'; Path = '/api/issues'; Token = $tokS; Body = @{ requestId = [guid]::NewGuid().ToString(); lines = @((New-XLine $b 4), (New-XLine $a 4)) } } }
                4 { $calls += @{ Method = 'POST'; Path = '/api/issues'; Token = $tokS; Body = @{ requestId = $dup; lines = @((New-XLine $a 5)) } } }
                default { $calls += @{ Method = 'POST'; Path = '/api/wastes'; Token = $tokS; Body = @{ requestId = [guid]::NewGuid().ToString(); reason = 'do vo'; lines = @((New-XLine $b 2 '' $lb), (New-XLine $a 2 '' $la)) } } }
            }
        }
        $docs0 = [long](Get-DbScalar 'SELECT count(*) FROM documents')
        $res = Invoke-ApiParallel -Calls $calls
        $bad = @($res | Where-Object { $_.Status -ge 500 })
        Assert-Equal 0 $bad.Count 'so phan hoi 5xx'
        $ok = @($res | Where-Object { $_.Status -ne 200 -and $_.Status -ne 201 })
        Assert-Equal 0 $ok.Count 'moi yeu cau thanh cong (ton du lon)'
        $created = @($res | Where-Object { $_.Status -eq 201 })
        Assert-Equal 21 $created.Count 'so phieu moi (24 yeu cau - 4 trung requestId + 1 goc)'
        Assert-Equal ($docs0 + 21) ([long](Get-DbScalar 'SELECT count(*) FROM documents')) 'so phieu trong database'
        $dupIds = @()
        for ($i = 0; $i -lt 24; $i++) { if (($i % 6) -eq 4) { $dupIds += [string]$res[$i].Body.id } }
        $dupIds = @($dupIds | Sort-Object -Unique)
        Assert-Equal 1 $dupIds.Count 'requestId trung chi ra mot phieu'
        # a: +10*4 (i=0,6,12,18) -7*4 (i=1,7,13,19) -3*4 (2,8,14,20) -4*4 (3,9,15,21) -5 (dup, 1 lan) -2*4 (5,11,17,23)
        $expected = 100000 + 40 - 28 - 12 - 16 - 5 - 8
        Assert-Equal $expected (Get-BalX $a) 'ton a'
        $expectedB = 100000 + 40 - 28 - 12 - 16 - 8
        Assert-Equal $expectedB (Get-BalX $b) 'ton b'
    }
}
