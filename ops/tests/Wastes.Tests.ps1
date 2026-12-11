# Suite Wastes (3.3.3a): huy hang (WASTE). Chi dung ky tu ASCII (PowerShell 5.1).
# Quyen: moi vai tro duoc huy; bat buoc chi dinh dich danh lo va ly do huy; KHONG ap dung quyen hay ly do ghi de FEFO. Lo het han van huy duoc.
Register-Suite -Name 'Wastes' -Kind 'Api' -Order 83 -Description 'Huy hang: chi dinh lo, ly do, lo het han, ton lich su, idempotency' -Body {
    $ctx = $global:SiCtx

    function Get-IsoAgo {
        param([double]$Hours)
        return (Get-Date).ToUniversalTime().AddHours(-$Hours).ToString("yyyy-MM-dd'T'HH:mm:ss.ffffff'Z'")
    }
    # Ngay theo gio Viet Nam (UTC+7), cong them $Days ngay.
    function Get-VnDate {
        param([int]$Days = 0)
        return [DateTime]::UtcNow.AddHours(7).AddDays($Days).ToString('yyyy-MM-dd')
    }
    function New-WasteSku {
        $sk = New-TestSku @{ trackExpiry = $true }
        $base = [long](Get-DbScalar ("SELECT id FROM sku_units WHERE sku_id = " + $sk.Id + " AND factor = 1"))
        return @{ Id = $sk.Id; Base = $base }
    }
    # Nhap $Qty ml vao lo $Lot (don vi goc). $AgoHours: nhap lui (MANAGER).
    function Add-Stock {
        param($Sku, [long]$Qty, [string]$Lot, $Expiry = (Get-VnDate 60), [double]$AgoHours = 0, $Cost = $null)
        $l = @{ skuId = $Sku.Id; unitId = $Sku.Base; enteredQty = $Qty; lotCode = $Lot }
        if ($Expiry) { $l.expiryDate = $Expiry }
        if ($null -ne $Cost) { $l.unitCost = $Cost }
        $b = @{ requestId = [guid]::NewGuid().ToString(); lines = @($l) }
        if ($AgoHours -gt 0) { $b.occurredAt = Get-IsoAgo $AgoHours }
        $r = Invoke-Api POST '/api/receipts' -Token (Get-Actor 'MANAGER').Token -Body $b
        Assert-Status $r @(201) ('nhap ' + $Lot)
    }
    function Get-LotId { param($Sku, [string]$Code) return [long](Get-DbScalar ("SELECT id FROM lots WHERE sku_id = " + $Sku.Id + " AND lot_code = '" + $Code + "'")) }
    function New-WLine {
        param($Sku, $Qty, $Lot = $null)
        $l = @{ skuId = $Sku.Id; unitId = $Sku.Base; enteredQty = $Qty }
        if ($null -ne $Lot) { $l.lotId = $Lot }
        return $l
    }
    function New-WBody {
        param([object[]]$Lines, [string]$Rid = ([guid]::NewGuid().ToString()), [hashtable]$Extra = @{}, [string]$Reason = 'do vo')
        $b = @{ requestId = $Rid; lines = @($Lines) }
        if ($Reason) { $b.reason = $Reason }
        foreach ($k in $Extra.Keys) { $b[$k] = $Extra[$k] }
        return $b
    }
    function Get-WBalance { param($Sku) return [long](Get-DbScalar ('SELECT coalesce(sum(quantity), 0) FROM stock_balances WHERE sku_id = ' + $Sku.Id)) }
    function Get-LotBalance { param([long]$Lot) return [long](Get-DbScalar ('SELECT coalesce(sum(quantity), 0) FROM stock_balances WHERE lot_id = ' + $Lot)) }
    function Get-DocCount { return [int](Get-DbScalar 'SELECT count(*) FROM documents') }

    Test-Case 'wastes: STAFF chi dinh lo bat ky kem ly do -> 201, type WASTE, luu ly do, audit POST, khong audit FEFO_OVERRIDE' {
        $s = New-WasteSku
        Add-Stock $s 100 'A' (Get-VnDate 30)
        Add-Stock $s 100 'B' (Get-VnDate 60)
        $b = Get-LotId $s 'B'
        $r = Invoke-Api POST '/api/wastes' -Token (Get-Actor 'STAFF').Token -Body (New-WBody @((New-WLine $s 30 $b)) -Reason 'do vo chai')
        Assert-Status $r @(201) 'huy 30 lo B'
        Assert-Equal 'WASTE' $r.Body.type 'type'
        Assert-Equal 'POSTED' $r.Body.status 'status'
        Assert-Equal 'do vo chai' $r.Body.reason 'ly do'
        Assert-Equal ('/api/documents/' + $r.Body.id) $r.Headers['location'] 'Location'
        Assert-Equal 1 @($r.Body.lines).Count 'so dong'
        Assert-Equal $b $r.Body.lines[0].lotId 'lo da chon'
        Assert-Equal 70 (Get-LotBalance $b) 'ton lo B'
        Assert-Equal 100 (Get-LotBalance (Get-LotId $s 'A')) 'ton lo A khong doi'
        Assert-Equal 1 (Get-AuditCount -Action 'POST' -Entity 'document' -EntityId $r.Body.id) 'audit POST'
        Assert-Equal 0 (Get-AuditCount -Action 'FEFO_OVERRIDE' -Entity 'document' -EntityId $r.Body.id) 'khong ghi de FEFO'
    }

    Test-Case 'wastes: lo het han huy duoc (xuat thi 422 LOT_EXPIRED)' {
        $s = New-WasteSku
        Add-Stock $s 100 'OLD' (Get-VnDate -1) 47
        $old = Get-LotId $s 'OLD'
        $ex = @{ requestId = [guid]::NewGuid().ToString(); lines = @(@{ skuId = $s.Id; unitId = $s.Base; enteredQty = 10; lotId = $old; fefoOverrideReason = 'thu xuat lo cu' }) }
        Assert-Problem (Invoke-Api POST '/api/issues' -Token (Get-Actor 'MANAGER').Token -Body $ex) 422 'LOT_EXPIRED' 'xuat lo het han'
        $r = Invoke-Api POST '/api/wastes' -Token (Get-Actor 'STAFF').Token -Body (New-WBody @((New-WLine $s 100 $old)) -Reason 'het han')
        Assert-Status $r @(201) 'huy lo het han'
        Assert-Equal 0 (Get-LotBalance $old) 'lo da het ton'
    }

    Test-Case 'wastes: thieu ly do, thieu lo, co fefoOverrideReason, lo cua SKU khac -> 422 theo tung truong, khong ghi gi' {
        $s = New-WasteSku
        $t = New-WasteSku
        Add-Stock $s 100 'A'
        Add-Stock $t 100 'A'
        $a = Get-LotId $s 'A'
        $docs = Get-DocCount
        $noWhy = Invoke-Api POST '/api/wastes' -Token (Get-Actor 'STAFF').Token -Body (New-WBody @((New-WLine $s 10 $a)) -Reason '')
        Assert-Problem $noWhy 422 'VALIDATION_FAILED' 'thieu ly do'
        Assert-FieldError $noWhy 'reason'
        $noLot = Invoke-Api POST '/api/wastes' -Token (Get-Actor 'STAFF').Token -Body (New-WBody @((New-WLine $s 10)))
        Assert-Problem $noLot 422 'VALIDATION_FAILED' 'thieu lo'
        Assert-FieldError $noLot 'lines[0].lotId'
        $l = New-WLine $s 10 $a
        $l.fefoOverrideReason = 'ly do ghi de'
        $ov = Invoke-Api POST '/api/wastes' -Token (Get-Actor 'MANAGER').Token -Body (New-WBody @($l))
        Assert-Problem $ov 422 'VALIDATION_FAILED' 'fefoOverrideReason khong ap dung'
        Assert-FieldError $ov 'lines[0].fefoOverrideReason'
        $foreign = Invoke-Api POST '/api/wastes' -Token (Get-Actor 'STAFF').Token -Body (New-WBody @((New-WLine $s 10 (Get-LotId $t 'A'))))
        Assert-Problem $foreign 422 'VALIDATION_FAILED' 'lo cua SKU khac'
        Assert-FieldError $foreign 'lines[0].lotId'
        Assert-Equal $docs (Get-DocCount) 'khong tao phieu'
        Assert-Equal 100 (Get-WBalance $s) 'ton khong doi'
    }

    Test-Case 'wastes: thieu ton hien tai cua lo -> 409 INSUFFICIENT_STOCK kem lo va so lieu, khong ghi gi' {
        $s = New-WasteSku
        Add-Stock $s 100 'A'
        Add-Stock $s 500 'B'
        $a = Get-LotId $s 'A'
        $docs = Get-DocCount
        $r = Invoke-Api POST '/api/wastes' -Token (Get-Actor 'STAFF').Token -Body (New-WBody @((New-WLine $s 150 $a)))
        Assert-Problem $r 409 'INSUFFICIENT_STOCK' 'thieu ton lo A'
        Assert-Equal $a $r.Body.items[0].lotId 'lotId'
        Assert-Equal 150 $r.Body.items[0].requested 'requested'
        Assert-Equal 100 $r.Body.items[0].availableNow 'availableNow'
        Assert-Equal $docs (Get-DocCount) 'khong tao phieu'
        Assert-Equal 600 (Get-WBalance $s) 'ton khong doi'
    }

    Test-Case 'wastes: ton hien tai du nhung ton lich su cua lo khong du -> 409 INSUFFICIENT_STOCK_AT_TIME' {
        $s = New-WasteSku
        Add-Stock $s 40 'A' (Get-VnDate 60) 10
        Add-Stock $s 100 'A' (Get-VnDate 60) 1
        $a = Get-LotId $s 'A'
        $docs = Get-DocCount
        $r = Invoke-Api POST '/api/wastes' -Token (Get-Actor 'MANAGER').Token -Body (New-WBody @((New-WLine $s 100 $a)) -Extra @{ occurredAt = (Get-IsoAgo 5) })
        Assert-Problem $r 409 'INSUFFICIENT_STOCK_AT_TIME' 'ton lich su'
        Assert-Equal 40 $r.Body.items[0].availableAtTime 'availableAtTime'
        Assert-Equal 140 $r.Body.items[0].availableNow 'availableNow'
        Assert-Equal $docs (Get-DocCount) 'khong tao phieu'
        $ok = Invoke-Api POST '/api/wastes' -Token (Get-Actor 'MANAGER').Token -Body (New-WBody @((New-WLine $s 40 $a)) -Extra @{ occurredAt = (Get-IsoAgo 5) })
        Assert-Status $ok @(201) 'huy dung muc lich su'
        Assert-Equal 100 (Get-WBalance $s) 'ton kho'
        $staff = Invoke-Api POST '/api/wastes' -Token (Get-Actor 'STAFF').Token -Body (New-WBody @((New-WLine $s 10 $a)) -Extra @{ occurredAt = (Get-IsoAgo 1) })
        Assert-Problem $staff 403 'PERMISSION_DENIED' 'STAFF huy lui qua 5 phut'
    }

    Test-Case 'wastes: nhieu dong cung lo dung chung ton (60+60 tren 100 -> 409; 60+40 -> 201, mot bien dong)' {
        $s = New-WasteSku
        Add-Stock $s 100 'A'
        $a = Get-LotId $s 'A'
        $docs = Get-DocCount
        Assert-Problem (Invoke-Api POST '/api/wastes' -Token (Get-Actor 'STAFF').Token -Body (New-WBody @((New-WLine $s 60 $a), (New-WLine $s 60 $a)))) 409 'INSUFFICIENT_STOCK' 'hai dong vuot ton'
        Assert-Equal $docs (Get-DocCount) 'khong tao phieu'
        $r = Invoke-Api POST '/api/wastes' -Token (Get-Actor 'STAFF').Token -Body (New-WBody @((New-WLine $s 60 $a), (New-WLine $s 40 $a)))
        Assert-Status $r @(201) 'hai dong vua du'
        Assert-Equal 2 @($r.Body.lines).Count 'so dong'
        Assert-Equal 1 ([int](Get-DbScalar ('SELECT count(*) FROM stock_movements WHERE document_id = ' + $r.Body.id))) 'so bien dong'
        Assert-Equal 0 (Get-LotBalance $a) 'het ton lo'
    }

    Test-Case 'wastes: huy khong tinh vao tieu thu d (chi phieu xuat tinh)' {
        $s = New-WasteSku
        Add-Stock $s 100 'A'
        $a = Get-LotId $s 'A'
        Assert-Status (Invoke-Api POST '/api/wastes' -Token (Get-Actor 'STAFF').Token -Body (New-WBody @((New-WLine $s 10 $a)))) @(201) 'huy'
        Assert-Equal 0 ([int](Get-DbScalar ('SELECT count(*) FROM v_daily_consumption WHERE sku_id = ' + $s.Id))) 'huy khong vao tieu thu'
        $i = @{ requestId = [guid]::NewGuid().ToString(); lines = @(@{ skuId = $s.Id; unitId = $s.Base; enteredQty = 5 }) }
        Assert-Status (Invoke-Api POST '/api/issues' -Token (Get-Actor 'STAFF').Token -Body $i) @(201) 'xuat'
        Assert-Equal 5 ([long](Get-DbScalar ('SELECT coalesce(sum(qty), 0) FROM v_daily_consumption WHERE sku_id = ' + $s.Id))) 'chi xuat duoc tinh'
        Assert-Equal 85 (Get-WBalance $s) 'ton kho'
    }

    Test-Case 'wastes: gui lai cung requestId -> 200 + Idempotent-Replayed, khong ghi them; noi dung hoac actor hoac loai phieu khac -> 409' {
        $s = New-WasteSku
        Add-Stock $s 100 'A' (Get-VnDate 30)
        Add-Stock $s 100 'B' (Get-VnDate 60)
        $b = Get-LotId $s 'B'
        $body = New-WBody @((New-WLine $s 30 $b)) -Reason 'ly do 1'
        $first = Invoke-Api POST '/api/wastes' -Token (Get-Actor 'MANAGER').Token -Body $body
        Assert-Status $first @(201) 'lan dau'
        $again = Invoke-Api POST '/api/wastes' -Token (Get-Actor 'MANAGER').Token -Body $body
        Assert-Status $again @(200) 'gui lai'
        Assert-Equal 'true' $again.Headers['idempotent-replayed'] 'header replay'
        Assert-Equal $first.Body.id $again.Body.id 'cung phieu'
        Assert-Equal 1 (Get-AuditCount -Action 'POST' -Entity 'document' -EntityId $first.Body.id) 'audit khong trung'
        Assert-Equal 170 (Get-WBalance $s) 'ton khong doi'
        $diff = New-WBody @((New-WLine $s 30 $b)) $body.requestId -Reason 'ly do 2'
        Assert-Problem (Invoke-Api POST '/api/wastes' -Token (Get-Actor 'MANAGER').Token -Body $diff) 409 'IDEMPOTENCY_CONFLICT' 'ly do khac'
        Assert-Problem (Invoke-Api POST '/api/wastes' -Token (Get-OwnerToken) -Body $body) 409 'IDEMPOTENCY_CONFLICT' 'actor khac'
        $asIssue = @{ requestId = $body.requestId; lines = @(@{ skuId = $s.Id; unitId = $s.Base; enteredQty = 30 }) }
        Assert-Problem (Invoke-Api POST '/api/issues' -Token (Get-Actor 'MANAGER').Token -Body $asIssue) 409 'IDEMPOTENCY_CONFLICT' 'requestId dung cho phieu xuat'
    }

    Test-Case 'wastes: preview tra lo va ton tai thoi diem nghiep vu, khong ghi gi, STAFF khong thay gia nhap; thieu hang -> feasible=false; khong token -> 401' {
        $s = New-WasteSku
        Add-Stock $s 100 'OLD' (Get-VnDate -1) 47 7654321
        Add-Stock $s 100 'NEW' (Get-VnDate 30) 0 8765432
        $old = Get-LotId $s 'OLD'
        $docs = Get-DocCount
        $p = Invoke-Api POST '/api/wastes/preview' -Token (Get-Actor 'STAFF').Token -Body @{ lines = @((New-WLine $s 60 $old)) }
        Assert-Status $p @(200) 'preview'
        Assert-Equal 'True' $p.Body.feasible 'feasible'
        Assert-Equal 1 @($p.Body.lots).Count 'chi lo duoc nhac toi'
        Assert-Equal 'True' $p.Body.lots[0].expired 'lo het han'
        Assert-Equal 100 $p.Body.lots[0].availableAtTime 'availableAtTime'
        Assert-True ($p.Raw -notmatch '7654321|8765432|unitCost') 'preview lo gia nhap'
        Assert-Equal $docs (Get-DocCount) 'preview khong tao phieu'
        Assert-Equal 200 (Get-WBalance $s) 'ton khong doi'
        $short = Invoke-Api POST '/api/wastes/preview' -Token (Get-Actor 'STAFF').Token -Body @{ lines = @((New-WLine $s 900 $old)) }
        Assert-Status $short @(200) 'preview thieu'
        Assert-Equal 'False' $short.Body.feasible 'feasible=false'
        Assert-Equal 'INSUFFICIENT_STOCK' $short.Body.shortages[0].code 'ma thieu'
        Assert-Problem (Invoke-Api POST '/api/wastes' -Body (New-WBody @((New-WLine $s 1 $old)))) 401 'UNAUTHENTICATED' 'khong token'
        Assert-Problem (Invoke-Api POST '/api/wastes/preview' -Body @{ lines = @((New-WLine $s 1 $old)) }) 401 'UNAUTHENTICATED' 'preview khong token'
    }

    Test-Case 'wastes: STAFF khong thay gia nhap trong phieu huy va GET phieu' {
        $s = New-WasteSku
        Add-Stock $s 100 'A' (Get-VnDate 30) 0 9191919
        $a = Get-LotId $s 'A'
        $r = Invoke-Api POST '/api/wastes' -Token (Get-Actor 'STAFF').Token -Body (New-WBody @((New-WLine $s 10 $a)))
        Assert-Status $r @(201) 'huy'
        Assert-True ($r.Raw -notmatch '9191919') 'response ghi cua STAFF'
        $g = Invoke-Api GET ('/api/documents/' + $r.Body.id) -Token (Get-Actor 'STAFF').Token
        Assert-True ($g.Raw -notmatch '9191919') 'GET cua STAFF'
        $m = Invoke-Api GET ('/api/documents/' + $r.Body.id) -Token (Get-Actor 'MANAGER').Token
        Assert-True ($m.Raw -match '9191919') 'MANAGER phai thay gia nhap'
    }

    Test-Case 'wastes: 8 yeu cau huy dong thoi tren lo 100 ml (moi yeu cau 30) -> dung 3 thanh cong, 5 bi 409, ton lo ve 10' {
        $s = New-WasteSku
        Add-Stock $s 100 'A'
        $a = Get-LotId $s 'A'
        $calls = @()
        for ($i = 0; $i -lt 8; $i++) {
            $calls += @{ Method = 'POST'; Path = '/api/wastes'; Token = (Get-Actor 'STAFF').Token; Body = (New-WBody @((New-WLine $s 30 $a))) }
        }
        $res = Invoke-ApiParallel $calls
        Assert-Equal 3 @($res | Where-Object { $_.Status -eq 201 }).Count 'so 201'
        Assert-Equal 5 @($res | Where-Object { $_.Status -eq 409 }).Count 'so 409'
        Assert-Equal 10 (Get-LotBalance $a) 'ton lo'
    }
}
