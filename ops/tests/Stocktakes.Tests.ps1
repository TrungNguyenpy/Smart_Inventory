# Suite Stocktakes (3.4.2): tao dot kiem ke va ghi so dem (chua duyet/ghi so: thuoc 3.4.3). Chi dung ky tu ASCII (PowerShell 5.1).
# Quyen: tao dot = OWNER/MANAGER; dem, xem = moi vai tro dang nhap. Tao/dem/dem lai/huy KHONG doi stock_movements hay stock_balances.
# Chay sau Reversals (87, cung Order, xep theo ten), truoc Performance (88) va Invariants (89).
Register-Suite -Name 'Stocktakes' -Kind 'Api' -Order 87 -Description 'Kiem ke: tao dot, dem, dem lai, ghi chu, replay, huy, khong dong so cai' -Body {

    function Get-StkDate {
        param([int]$Days = 0)
        return [DateTime]::UtcNow.AddHours(7).AddDays($Days).ToString('yyyy-MM-dd')
    }
    function New-StkSku {
        $sk = New-TestSku @{ trackExpiry = $true }
        $base = [long](Get-DbScalar ("SELECT id FROM sku_units WHERE sku_id = " + $sk.Id + " AND factor = 1"))
        return @{ Id = $sk.Id; Base = $base }
    }
    function Add-StkStock {
        param($Sku, [long]$Qty, [string]$Lot = 'A')
        $b = @{ requestId = [guid]::NewGuid().ToString(); lines = @(@{ skuId = $Sku.Id; unitId = $Sku.Base; enteredQty = $Qty; lotCode = $Lot; expiryDate = (Get-StkDate 60) }) }
        $r = Invoke-Api POST '/api/receipts' -Token (Get-Actor 'MANAGER').Token -Body $b
        Assert-Status $r @(201) ('nhap ' + $Lot)
    }
    function Get-StkLot { param($Sku, [string]$Lot) return [long](Get-DbScalar ("SELECT id FROM lots WHERE sku_id = " + $Sku.Id + " AND lot_code = '" + $Lot + "'")) }
    function Get-LedgerSnap { return [string](Get-DbScalar "SELECT (SELECT count(*) FROM stock_movements) || '/' || (SELECT coalesce(sum(quantity), 0) FROM stock_balances)") }
    function New-Stocktake {
        param([long[]]$SkuIds, [string]$Token = ((Get-Actor 'MANAGER').Token), [string]$Rid = ([guid]::NewGuid().ToString()), [string]$Reason = 'kiem ke dinh ky')
        return (Invoke-Api POST '/api/stocktakes' -Token $Token -Body @{ requestId = $Rid; reason = $Reason; skuIds = @($SkuIds) })
    }
    function Add-Count {
        param([long]$Id, [long]$LotId, $Qty, [long]$UnitId, [string]$Token = ((Get-Actor 'STAFF').Token), [string]$Rid = ([guid]::NewGuid().ToString()), [string]$Note = '')
        $b = @{ requestId = $Rid; lotId = $LotId; unitId = $UnitId; enteredQty = $Qty }
        if ($Note) { $b.note = $Note }
        return (Invoke-Api POST ('/api/stocktakes/' + $Id + '/counts') -Token $Token -Body $b)
    }

    Test-Case 'stocktakes: MANAGER tao dot -> 201 DRAFT, mot dong moi lo con ton, chua dem, so cai va ton khong doi' {
        $s = New-StkSku
        Add-StkStock $s 100 'A'
        Add-StkStock $s 50 'B'
        $snap = Get-LedgerSnap
        $r = New-Stocktake @($s.Id)
        Assert-Status $r @(201) 'tao dot'
        Assert-Equal 'DRAFT' $r.Body.status 'status'
        Assert-Equal ('/api/stocktakes/' + $r.Body.id) $r.Headers['location'] 'Location'
        Assert-Equal 2 ([int](Get-DbScalar ('SELECT count(*) FROM stocktake_lines WHERE document_id = ' + $r.Body.id))) 'so dong'
        Assert-Equal 2 ([int](Get-DbScalar ('SELECT count(*) FROM stocktake_lines WHERE counted_qty IS NULL AND document_id = ' + $r.Body.id))) 'chua dem'
        Assert-Equal 1 (Get-AuditCount -Action 'STOCKTAKE_CREATE' -Entity 'document' -EntityId $r.Body.id) 'audit'
        Assert-Equal $snap (Get-LedgerSnap) 'so cai/ton khong doi'
    } -NeedsDb

    Test-Case 'stocktakes: pham vi sai bi tu choi ca yeu cau (SKU het ton -> EMPTY_SCOPE, SKU la, danh sach rong/trung)' {
        $s = New-StkSku
        Add-StkStock $s 10 'A'
        $empty = New-StkSku
        $docs = [long](Get-DbScalar 'SELECT count(*) FROM documents')
        Assert-Problem (New-Stocktake @($s.Id, $empty.Id)) 422 'EMPTY_SCOPE' 'SKU khong co lo ton'
        Assert-Problem (New-Stocktake @($s.Id, 999999999)) 422 'VALIDATION_FAILED' 'SKU khong ton tai'
        Assert-Problem (New-Stocktake @()) 422 'VALIDATION_FAILED' 'rong'
        Assert-Problem (New-Stocktake @($s.Id, $s.Id)) 422 'VALIDATION_FAILED' 'trung'
        Assert-Problem (New-Stocktake @($s.Id) -Reason 'ab') 422 'VALIDATION_FAILED' 'ly do ngan'
        Assert-Equal $docs ([long](Get-DbScalar 'SELECT count(*) FROM documents')) 'khong tao phieu nao'
    } -NeedsDb

    Test-Case 'stocktakes: STAFF khong tao duoc dot (403), khong token 401; mot SKU chi nam trong mot dot mo (409), huy xong tao lai duoc' {
        $s = New-StkSku
        Add-StkStock $s 10 'A'
        Assert-Problem (New-Stocktake @($s.Id) -Token (Get-Actor 'STAFF').Token) 403 'FORBIDDEN' 'STAFF tao'
        $r0 = Invoke-Api POST '/api/stocktakes' -Body @{ requestId = [guid]::NewGuid().ToString(); reason = 'kiem ke'; skuIds = @($s.Id) }
        Assert-Status $r0 @(401) 'khong token'
        $a = New-Stocktake @($s.Id)
        Assert-Status $a @(201) 'dot 1'
        Assert-Problem (New-Stocktake @($s.Id) -Token (Get-OwnerToken)) 409 'STOCKTAKE_SKU_BUSY' 'dot 2 cung SKU'
        $c = Invoke-Api POST ('/api/documents/' + $a.Body.id + '/cancel') -Token (Get-OwnerToken) -Body @{ reason = 'tao nham' }
        Assert-Status $c @(200) 'huy dot 1'
        Assert-Status (New-Stocktake @($s.Id)) @(201) 'tao lai sau khi huy'
    } -NeedsDb

    Test-Case 'stocktakes: STAFF dem theo thung (quy doi chinh xac), xem tren chenh lech; dem khong doi so cai' {
        $s = New-StkSku
        Add-StkStock $s 24000 'A'
        $r = New-Stocktake @($s.Id)
        $id = [long]$r.Body.id
        $lot = Get-StkLot $s 'A'
        $u = Invoke-Api POST ('/api/skus/' + $s.Id + '/units') -Token (Get-Actor 'MANAGER').Token -Body @{ code = 'thung'; factor = 12000 }
        Assert-Status $u @(201) 'tao don vi thung'
        $unit = [long](Get-DbScalar ("SELECT id FROM sku_units WHERE sku_id = " + $s.Id + " AND factor = 12000"))
        $snap = Get-LedgerSnap
        $c = Add-Count $id $lot 2 $unit
        Assert-Status $c @(201) 'dem 2 thung'
        Assert-Equal 24000 $c.Body.countedQty 'countedQty'
        Assert-Equal 24000 $c.Body.systemQty 'systemQty'
        Assert-Equal 0 $c.Body.variance 'variance'
        $v = Invoke-Api GET ('/api/stocktakes/' + $id) -Token (Get-Actor 'STAFF').Token
        Assert-Status $v @(200) 'xem'
        Assert-Equal 1 $v.Body.summary.counted 'summary.counted'
        Assert-Equal 0 $v.Body.summary.uncounted 'summary.uncounted'
        Assert-Equal $snap (Get-LedgerSnap) 'so cai/ton khong doi'
    } -NeedsDb

    Test-Case 'stocktakes: ghi chu bat buoc khi lech hon 10% hoac ca lo (dung 10% khong can)' {
        $s = New-StkSku
        Add-StkStock $s 1000 'A'
        Add-StkStock $s 1000 'B'
        Add-StkStock $s 1000 'C'
        $id = [long](New-Stocktake @($s.Id)).Body.id
        $a = Get-StkLot $s 'A'; $b = Get-StkLot $s 'B'; $c = Get-StkLot $s 'C'
        Assert-Status (Add-Count $id $a 900 $s.Base) @(201) 'dung -10%'
        Assert-Problem (Add-Count $id $b 899 $s.Base) 422 'NOTE_REQUIRED' 'lech -10.1%'
        Assert-Status (Add-Count $id $b 899 $s.Base -Note 'roi vai chai') @(201) 'co ghi chu'
        Assert-Problem (Add-Count $id $c 0 $s.Base) 422 'NOTE_REQUIRED' 'dem 0 ca lo'
        Assert-Status (Add-Count $id $c 0 $s.Base -Note 'het lo') @(201) 'dem 0 co ghi chu'
        Assert-Equal 0 ([long](Get-DbScalar ('SELECT counted_qty FROM stocktake_lines WHERE document_id = ' + $id + ' AND lot_id = ' + $c))) 'dem 0 la so dem that'
    } -NeedsDb

    Test-Case 'stocktakes: dem lai ghi de so dem hien tai, lich su giu moi lan; replay lan cu tra ban chup goc, khong doi so dem' {
        $s = New-StkSku
        Add-StkStock $s 100 'A'
        $id = [long](New-Stocktake @($s.Id)).Body.id
        $lot = Get-StkLot $s 'A'
        $r1 = [guid]::NewGuid().ToString()
        $c1 = Add-Count $id $lot 95 $s.Base -Rid $r1 -Note 'lan dau'
        Assert-Status $c1 @(201) 'lan 1'
        Assert-Status (Add-Count $id $lot 100 $s.Base -Token (Get-Actor 'MANAGER').Token) @(201) 'lan 2'
        $rp = Add-Count $id $lot 95 $s.Base -Rid $r1
        Assert-Status $rp @(200) 'replay'
        Assert-Equal 'true' $rp.Headers['idempotent-replayed'] 'Idempotent-Replayed'
        Assert-Equal $c1.Body.id $rp.Body.id 'cung ban ghi'
        Assert-Equal 95 $rp.Body.countedQty 'ban chup goc'
        Assert-Equal $true $rp.Body.superseded 'da bi de'
        Assert-Equal 100 ([long](Get-DbScalar ('SELECT counted_qty FROM stocktake_lines WHERE document_id = ' + $id))) 'so dem hien tai khong doi'
        Assert-Problem (Add-Count $id $lot 96 $s.Base -Rid $r1) 409 'IDEMPOTENCY_CONFLICT' 'cung request khac so luong'
        $h = Invoke-Api GET ('/api/stocktakes/' + $id + '/counts') -Token (Get-Actor 'STAFF').Token
        Assert-Status $h @(200) 'lich su'
        Assert-Equal 2 $h.Body.totalItems 'so lan dem'
    } -NeedsDb

    Test-Case 'stocktakes: lo ngoai pham vi -> LOT_NOT_IN_SCOPE; lo moi cua SKU trong pham vi duoc dem; phieu khong phai kiem ke -> 404' {
        $s = New-StkSku
        Add-StkStock $s 100 'A'
        $o = New-StkSku
        Add-StkStock $o 10 'A'
        $id = [long](New-Stocktake @($s.Id)).Body.id
        Assert-Problem (Add-Count $id (Get-StkLot $o 'A') 10 $o.Base) 422 'LOT_NOT_IN_SCOPE' 'lo SKU khac'
        Add-StkStock $s 40 'N'
        Assert-Status (Add-Count $id (Get-StkLot $s 'N') 40 $s.Base) @(201) 'lo moi trong pham vi'
        Assert-Equal 2 ([int](Get-DbScalar ('SELECT count(*) FROM stocktake_lines WHERE document_id = ' + $id))) 'dong moi them'
        $rec = [long](Get-DbScalar ("SELECT id FROM documents WHERE doc_type = 'RECEIPT' ORDER BY id DESC LIMIT 1"))
        Assert-Status (Invoke-Api GET ('/api/stocktakes/' + $rec) -Token (Get-Actor 'STAFF').Token) @(404) 'phieu nhap'
    } -NeedsDb

    Test-Case 'stocktakes: huy dot da dem giu nguyen du lieu, dem tiep tren dot da huy 409 nhung replay van 200; so cai khong doi' {
        $s = New-StkSku
        Add-StkStock $s 100 'A'
        $id = [long](New-Stocktake @($s.Id)).Body.id
        $lot = Get-StkLot $s 'A'
        $rid = [guid]::NewGuid().ToString()
        Assert-Status (Add-Count $id $lot 100 $s.Base -Rid $rid) @(201) 'dem'
        $snap = Get-LedgerSnap
        Assert-Status (Invoke-Api POST ('/api/documents/' + $id + '/cancel') -Token (Get-Actor 'STAFF').Token -Body @{ reason = 'khong phai nguoi tao' }) @(403) 'STAFF huy'
        Assert-Status (Invoke-Api POST ('/api/documents/' + $id + '/cancel') -Token (Get-Actor 'MANAGER').Token -Body @{ reason = 'tao nham' }) @(200) 'MANAGER huy'
        Assert-Problem (Add-Count $id $lot 90 $s.Base) 409 'STATE_CONFLICT' 'dem tren dot da huy'
        Assert-Status (Add-Count $id $lot 100 $s.Base -Rid $rid) @(200) 'replay sau khi huy'
        Assert-Equal 1 ([int](Get-DbScalar ('SELECT count(*) FROM stocktake_count_history WHERE document_id = ' + $id))) 'lich su giu nguyen'
        Assert-Equal $snap (Get-LedgerSnap) 'so cai/ton khong doi'
    } -NeedsDb

    Test-Case 'stocktakes: song song - cung requestId dem hai lan chi ghi mot; hai dot cung SKU chi mot thanh cong' {
        $s = New-StkSku
        Add-StkStock $s 100 'A'
        $lot = Get-StkLot $s 'A'
        $two = Invoke-ApiParallel @(
            @{ Method = 'POST'; Path = '/api/stocktakes'; Token = (Get-Actor 'MANAGER').Token; Body = @{ requestId = [guid]::NewGuid().ToString(); reason = 'song song 1'; skuIds = @($s.Id) } },
            @{ Method = 'POST'; Path = '/api/stocktakes'; Token = (Get-OwnerToken); Body = @{ requestId = [guid]::NewGuid().ToString(); reason = 'song song 2'; skuIds = @($s.Id) } }
        )
        Assert-Equal 1 @($two | Where-Object { $_.Status -eq 201 }).Count 'so 201'
        Assert-Equal 1 @($two | Where-Object { $_.Status -eq 409 -and $_.Body.code -eq 'STOCKTAKE_SKU_BUSY' }).Count 'so 409'
        $id = [long](@($two | Where-Object { $_.Status -eq 201 })[0].Body.id)
        $rid = [guid]::NewGuid().ToString()
        $b = @{ requestId = $rid; lotId = $lot; unitId = $s.Base; enteredQty = 100 }
        $path = '/api/stocktakes/' + $id + '/counts'
        $tok = (Get-Actor 'STAFF').Token
        $res = Invoke-ApiParallel @(
            @{ Method = 'POST'; Path = $path; Token = $tok; Body = $b },
            @{ Method = 'POST'; Path = $path; Token = $tok; Body = $b }
        )
        Assert-Equal 1 @($res | Where-Object { $_.Status -eq 201 }).Count 'dem: so 201'
        Assert-Equal 1 @($res | Where-Object { $_.Status -eq 200 }).Count 'dem: so replay 200'
        Assert-Equal 1 ([int](Get-DbScalar ('SELECT count(*) FROM stocktake_count_history WHERE document_id = ' + $id))) 'chi mot lich su'
    } -NeedsDb
}
