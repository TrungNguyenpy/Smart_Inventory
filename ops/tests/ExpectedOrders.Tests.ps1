# Suite ExpectedOrders (3.5.3a): don da dat /api/expected-orders va migration V4. Chi dung ky tu ASCII (PowerShell 5.1).
# Cho khoa, chay dong thoi va idempotency cheo voi moi nghiep vu duoc kiem o ExpectedOrderApiIT, ExpectedOrderIdempotencyIT.
Register-Suite -Name 'ExpectedOrders' -Kind 'Api' -Order 86 -Description 'Don da dat: tao, gui lai, doi ngay, dong, phan quyen, anh huong goi y nhap, khong doi so cai' -Body {
    $ctx = $global:SiCtx

    function New-OSku {
        param([hashtable]$Extra = @{})
        $sk = New-TestSku $Extra
        $base = [long](Get-DbScalar ("SELECT id FROM sku_units WHERE sku_id = " + $sk.Id + " AND factor = 1"))
        return @{ Id = $sk.Id; Base = $base }
    }
    function Get-VnDate {
        param([int]$Days = 0)
        return [DateTime]::UtcNow.AddHours(7).AddDays($Days).ToString('yyyy-MM-dd')
    }
    function New-OrderBody {
        param($Sku, [long]$Qty = 100, [int]$Days = 3, [string]$Rid = [guid]::NewGuid().ToString())
        return @{ requestId = $Rid; skuId = $Sku.Id; unitId = $Sku.Base; enteredQty = $Qty; expectedDate = (Get-VnDate $Days) }
    }
    function New-Order {
        param($Sku, [long]$Qty = 100)
        $r = Invoke-Api POST '/api/expected-orders' -Token (Get-Actor 'MANAGER').Token -Body (New-OrderBody $Sku $Qty)
        Assert-Status $r @(201) 'tao don'
        return [long]$r.Body.id
    }
    function Get-OrderAudit {
        param([string]$Action, [long]$Id)
        return (Get-AuditCount -Action $Action -Entity 'expected_order' -EntityId $Id)
    }

    Test-Case 'expected orders: migration V4 da ap dung va co rang buoc cap request_id/payload_hash' -NeedsDb {
        Assert-Equal 1 ([int](Get-DbScalar "SELECT count(*) FROM flyway_schema_history WHERE version = '4' AND success")) 'V4'
        Assert-Equal 2 ([int](Get-DbScalar "SELECT count(*) FROM pg_constraint WHERE conname IN ('ck_expected_orders_request', 'uq_expected_orders_request')")) 'rang buoc'
    }

    Test-Case 'expected orders: tao, gui lai cung requestId, khac noi dung thi 409, chi 1 audit' {
        $s = New-OSku
        $tok = (Get-Actor 'MANAGER').Token
        $body = New-OrderBody $s 250
        $r = Invoke-Api POST '/api/expected-orders' -Token $tok -Body $body
        Assert-Status $r @(201) 'tao'
        Assert-Equal 250 $r.Body.orderedQty 'so luong goc'
        Assert-Equal 'OPEN' $r.Body.status 'trang thai'
        Assert-True ($r.Raw -notmatch 'unitCost') 'khong co gia'
        $again = Invoke-Api POST '/api/expected-orders' -Token $tok -Body $body
        Assert-Status $again @(200) 'gui lai'
        Assert-Equal $r.Body.id $again.Body.id 'cung don'
        $body.enteredQty = 251
        Assert-Problem (Invoke-Api POST '/api/expected-orders' -Token $tok -Body $body) 409 'IDEMPOTENCY_CONFLICT' 'khac noi dung'
        Assert-Equal 1 (Get-OrderAudit 'EXPECTED_ORDER_CREATE' $r.Body.id) 'audit tao'
    }

    Test-Case 'expected orders: requestId cua phieu nhap khong tao duoc don va nguoc lai' {
        $s = New-OSku
        $tok = (Get-Actor 'MANAGER').Token
        $line = @{ skuId = $s.Id; unitId = $s.Base; enteredQty = 10; lotCode = 'A' }
        $rid = [guid]::NewGuid().ToString()
        Assert-Status (Invoke-Api POST '/api/receipts' -Token $tok -Body @{ requestId = $rid; lines = @($line) }) @(201) 'nhap'
        Assert-Problem (Invoke-Api POST '/api/expected-orders' -Token $tok -Body (New-OrderBody $s 5 3 $rid)) 409 'IDEMPOTENCY_CONFLICT' 'rid cua phieu'
        $rid2 = [guid]::NewGuid().ToString()
        Assert-Status (Invoke-Api POST '/api/expected-orders' -Token $tok -Body (New-OrderBody $s 5 3 $rid2)) @(201) 'tao don'
        Assert-Problem (Invoke-Api POST '/api/receipts' -Token $tok -Body @{ requestId = $rid2; lines = @($line) }) 409 'IDEMPOTENCY_CONFLICT' 'rid cua don'
    }

    Test-Case 'expected orders: STAFF chi xem; khong token 401; ngay qua khu 422' {
        $s = New-OSku
        $id = New-Order $s
        $staff = (Get-Actor 'STAFF').Token
        Assert-Status (Invoke-Api GET ('/api/expected-orders/' + $id) -Token $staff) @(200) 'STAFF xem'
        $list = Invoke-Api GET ('/api/expected-orders?skuId=' + $s.Id) -Token $staff
        Assert-Status $list @(200) 'STAFF danh sach'
        Assert-Equal 1 $list.Body.totalItems 'so don'
        Assert-Problem (Invoke-Api POST '/api/expected-orders' -Token $staff -Body (New-OrderBody $s)) 403 'FORBIDDEN' 'STAFF tao'
        Assert-Problem (Invoke-Api POST ('/api/expected-orders/' + $id + '/close') -Token $staff) 403 'FORBIDDEN' 'STAFF dong'
        Assert-Problem (Invoke-Api POST ('/api/expected-orders/' + $id + '/reschedule') -Token $staff -Body @{ expectedDate = (Get-VnDate 5) }) 403 'FORBIDDEN' 'STAFF doi ngay'
        Assert-Problem (Invoke-Api GET '/api/expected-orders') 401 'UNAUTHENTICATED' 'khong token'
        Assert-Problem (Invoke-Api POST '/api/expected-orders' -Token (Get-OwnerToken) -Body (New-OrderBody $s 5 -1)) 422 'VALIDATION_FAILED' 'qua khu'
    }

    Test-Case 'expected orders: doi ngay va dong khong tao audit trung; don CLOSED khong doi ngay duoc' {
        $s = New-OSku
        $id = New-Order $s
        $tok = (Get-Actor 'MANAGER').Token
        $move = '/api/expected-orders/' + $id + '/reschedule'
        Assert-Status (Invoke-Api POST $move -Token $tok -Body @{ expectedDate = (Get-VnDate 7) }) @(200) 'doi ngay'
        Assert-Status (Invoke-Api POST $move -Token $tok -Body @{ expectedDate = (Get-VnDate 7) }) @(200) 'gui lai'
        Assert-Equal 1 (Get-OrderAudit 'EXPECTED_ORDER_RESCHEDULE' $id) 'audit doi ngay'
        $close = '/api/expected-orders/' + $id + '/close'
        $c = Invoke-Api POST $close -Token $tok
        Assert-Status $c @(200) 'dong'
        Assert-Equal 'CLOSED' $c.Body.status 'trang thai'
        Assert-Status (Invoke-Api POST $close -Token $tok) @(200) 'dong lai'
        Assert-Equal 1 (Get-OrderAudit 'EXPECTED_ORDER_CLOSE' $id) 'audit dong'
        Assert-Problem (Invoke-Api POST $move -Token $tok -Body @{ expectedDate = (Get-VnDate 9) }) 409 'STATE_CONFLICT' 'don da dong'
    }

    Test-Case 'expected orders: tang va giam O cua goi y nhap, khong sinh bien dong kho' {
        $s = New-OSku @{ leadTimeDays = 2; manualDailyUsage = 100 }
        $tok = (Get-Actor 'MANAGER').Token
        $path = '/api/replenishment/suggestions/' + $s.Id
        $mv = 'SELECT count(*) FROM stock_movements'
        $bal = 'SELECT coalesce(sum(quantity), 0) FROM stock_balances'
        $beforeMv = Get-DbScalar $mv
        $beforeBal = Get-DbScalar $bal
        $x = (Invoke-Api GET $path -Token $tok).Body.suggestion
        Assert-Equal 0 $x.onOrderQty 'O ban dau'
        $q0 = [long]$x.suggestedQty
        Assert-True ($q0 -gt 0) 'can dat'
        $id = New-Order $s 50
        $x = (Invoke-Api GET $path -Token $tok).Body.suggestion
        Assert-Equal 50 $x.onOrderQty 'O sau khi tao'
        Assert-Equal ($q0 - 50) ([long]$x.suggestedQty) 'Q sau khi tao'
        Assert-Status (Invoke-Api POST ('/api/expected-orders/' + $id + '/close') -Token $tok) @(200) 'dong'
        $x = (Invoke-Api GET $path -Token $tok).Body.suggestion
        Assert-Equal 0 $x.onOrderQty 'O sau khi dong'
        Assert-Equal $q0 ([long]$x.suggestedQty) 'Q sau khi dong'
        Assert-Equal $beforeMv (Get-DbScalar $mv) 'so cai'
        Assert-Equal $beforeBal (Get-DbScalar $bal) 'ton'
    }
}
