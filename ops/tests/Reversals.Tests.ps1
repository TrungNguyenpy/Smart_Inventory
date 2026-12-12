# Suite Reversals (3.4.1): dao phieu (REVERSAL) va huy phieu DRAFT. Chi dung ky tu ASCII (PowerShell 5.1).
# Quyen: tao/duyet yeu cau dao = MANAGER tro len, nguoi yeu cau khong tu duyet; huy DRAFT = nguoi tao hoac MANAGER tro len, bat buoc ly do.
# Chay sau Integration (86), truoc Performance (88) va Invariants (89).
Register-Suite -Name 'Reversals' -Kind 'Api' -Order 87 -Description 'Dao phieu: yeu cau, duyet, tu choi/huy DRAFT, ton khong du, idempotency, tranh chap' -Body {

    function Get-VnDate {
        param([int]$Days = 0)
        return [DateTime]::UtcNow.AddHours(7).AddDays($Days).ToString('yyyy-MM-dd')
    }
    function New-RevSku {
        $sk = New-TestSku @{ trackExpiry = $true }
        $base = [long](Get-DbScalar ("SELECT id FROM sku_units WHERE sku_id = " + $sk.Id + " AND factor = 1"))
        return @{ Id = $sk.Id; Base = $base }
    }
    # Nhap $Qty don vi goc vao lo $Lot bang MANAGER. Tra ve id phieu nhap.
    function Add-RevStock {
        param($Sku, [long]$Qty, [string]$Lot = 'A')
        $b = @{ requestId = [guid]::NewGuid().ToString(); lines = @(@{ skuId = $Sku.Id; unitId = $Sku.Base; enteredQty = $Qty; lotCode = $Lot; expiryDate = (Get-VnDate 60) }) }
        $r = Invoke-Api POST '/api/receipts' -Token (Get-Actor 'MANAGER').Token -Body $b
        Assert-Status $r @(201) ('nhap ' + $Lot)
        return [long]$r.Body.id
    }
    function Get-RevBalance { param($Sku) return [long](Get-DbScalar ('SELECT coalesce(sum(quantity), 0) FROM stock_balances WHERE sku_id = ' + $Sku.Id)) }
    function Get-DocStatus { param([long]$Id) return [string](Get-DbScalar ('SELECT status FROM documents WHERE id = ' + $Id)) }
    function Get-MoveCount { param([long]$Id) return [int](Get-DbScalar ('SELECT count(*) FROM stock_movements WHERE document_id = ' + $Id)) }
    function Request-Reversal {
        param([long]$DocId, [string]$Token = ((Get-Actor 'MANAGER').Token), [string]$Rid = ([guid]::NewGuid().ToString()), [string]$Reason = 'nhap nham')
        $b = @{ requestId = $Rid; documentId = $DocId }
        if ($Reason) { $b.reason = $Reason }
        return (Invoke-Api POST '/api/reversals' -Token $Token -Body $b)
    }
    function Approve-Reversal {
        param([long]$RevId, [string]$Token = (Get-OwnerToken), [string]$Rid = ([guid]::NewGuid().ToString()), [string]$Reason = 'da doi chieu')
        return (Invoke-Api POST ('/api/reversals/' + $RevId + '/approve') -Token $Token -Body @{ requestId = $Rid; reason = $Reason })
    }
    function Cancel-Doc {
        param([long]$DocId, [string]$Token = (Get-OwnerToken), [string]$Reason = 'khong hop le')
        $b = @{}
        if ($Reason) { $b.reason = $Reason }
        return (Invoke-Api POST ('/api/documents/' + $DocId + '/cancel') -Token $Token -Body $b)
    }

    Test-Case 'reversals: MANAGER yeu cau dao phieu nhap -> 201 DRAFT, chua ghi so; OWNER duyet -> 200, ton ve 0, phieu goc REVERSED' {
        $s = New-RevSku
        $rec = Add-RevStock $s 100
        $r = Request-Reversal $rec
        Assert-Status $r @(201) 'yeu cau dao'
        Assert-Equal 'REVERSAL' $r.Body.type 'type'
        Assert-Equal 'DRAFT' $r.Body.status 'status'
        Assert-Equal $rec $r.Body.reversesDocumentId 'reversesDocumentId'
        Assert-Equal ('/api/documents/' + $r.Body.id) $r.Headers['location'] 'Location'
        Assert-Equal 0 (Get-MoveCount $r.Body.id) 'DRAFT khong co bien dong'
        Assert-Equal 100 (Get-RevBalance $s) 'ton truoc duyet'
        $a = Approve-Reversal $r.Body.id
        Assert-Status $a @(200) 'duyet'
        Assert-Equal 'POSTED' $a.Body.status 'status sau duyet'
        Assert-Equal 'REVERSED' (Get-DocStatus $rec) 'phieu goc'
        Assert-Equal 0 (Get-RevBalance $s) 'ton sau dao'
        Assert-Equal 1 (Get-AuditCount -Action 'REQUEST_REVERSAL' -Entity 'document' -EntityId $r.Body.id) 'audit REQUEST_REVERSAL'
        Assert-Equal 1 (Get-AuditCount -Action 'APPROVE' -Entity 'document' -EntityId $r.Body.id) 'audit APPROVE'
        Assert-Equal 1 (Get-AuditCount -Action 'POST' -Entity 'document' -EntityId $r.Body.id) 'audit POST'
        $g = Invoke-Api GET ('/api/documents/' + $rec) -Token (Get-Actor 'STAFF').Token
        Assert-Status $g @(200) 'xem phieu goc'
        Assert-Equal $r.Body.id $g.Body.reversal.id 'reversal.id'
        Assert-Equal 'POSTED' $g.Body.reversal.status 'reversal.status'
    } -NeedsDb

    Test-Case 'reversals: dao phieu xuat tra ve dung lo, tieu thu ngay giam tuong ung' {
        $s = New-RevSku
        [void](Add-RevStock $s 100)
        $before = [long](Get-DbScalar ('SELECT coalesce(sum(qty), 0) FROM v_daily_consumption WHERE sku_id = ' + $s.Id))
        $is = Invoke-Api POST '/api/issues' -Token (Get-Actor 'STAFF').Token -Body @{ requestId = [guid]::NewGuid().ToString(); lines = @(@{ skuId = $s.Id; unitId = $s.Base; enteredQty = 40 }) }
        Assert-Status $is @(201) 'xuat 40'
        Assert-Equal ($before + 40) ([long](Get-DbScalar ('SELECT coalesce(sum(qty), 0) FROM v_daily_consumption WHERE sku_id = ' + $s.Id))) 'tieu thu sau xuat'
        $r = Request-Reversal $is.Body.id -Reason 'xuat nham'
        Assert-Status $r @(201) 'yeu cau dao xuat'
        Assert-Status (Approve-Reversal $r.Body.id) @(200) 'duyet dao xuat'
        Assert-Equal 100 (Get-RevBalance $s) 'ton tra lai'
        Assert-Equal $before ([long](Get-DbScalar ('SELECT coalesce(sum(qty), 0) FROM v_daily_consumption WHERE sku_id = ' + $s.Id))) 'tieu thu bo phieu da dao'
    } -NeedsDb

    Test-Case 'reversals: nguoi yeu cau khong tu duyet (403 PERMISSION_DENIED); STAFF khong yeu cau/duyet duoc (403 FORBIDDEN)' {
        $s = New-RevSku
        $rec = Add-RevStock $s 50
        $r = Request-Reversal $rec
        Assert-Status $r @(201) 'yeu cau'
        Assert-Problem (Approve-Reversal $r.Body.id -Token (Get-Actor 'MANAGER').Token) 403 'PERMISSION_DENIED' 'tu duyet'
        Assert-Problem (Approve-Reversal $r.Body.id -Token (Get-Actor 'STAFF').Token) 403 'FORBIDDEN' 'STAFF duyet'
        Assert-Problem (Request-Reversal $rec -Token (Get-Actor 'STAFF').Token) 403 'FORBIDDEN' 'STAFF yeu cau'
        Assert-Equal 'DRAFT' (Get-DocStatus $r.Body.id) 'van DRAFT'
        Assert-Equal 50 (Get-RevBalance $s) 'ton khong doi'
    } -NeedsDb

    Test-Case 'reversals: dao phieu nhap da tieu thu -> 409 INSUFFICIENT_STOCK; dao trung -> 409 REVERSAL_PENDING; dao phieu dao -> 409 REVERSAL_NOT_ALLOWED' {
        $s = New-RevSku
        $rec = Add-RevStock $s 100
        $is = Invoke-Api POST '/api/issues' -Token (Get-Actor 'STAFF').Token -Body @{ requestId = [guid]::NewGuid().ToString(); lines = @(@{ skuId = $s.Id; unitId = $s.Base; enteredQty = 30 }) }
        Assert-Status $is @(201) 'xuat 30'
        $docs = [int](Get-DbScalar 'SELECT count(*) FROM documents')
        Assert-Problem (Request-Reversal $rec) 409 'INSUFFICIENT_STOCK' 'dao nhap da dung'
        Assert-Equal $docs ([int](Get-DbScalar 'SELECT count(*) FROM documents')) 'khong tao phieu'

        $s2 = New-RevSku
        $rec2 = Add-RevStock $s2 20
        $r = Request-Reversal $rec2
        Assert-Status $r @(201) 'yeu cau 1'
        $p = Request-Reversal $rec2 -Token (Get-OwnerToken)
        Assert-Problem $p 409 'REVERSAL_PENDING' 'yeu cau 2'
        Assert-Equal $r.Body.id $p.Body.pendingReversalId 'pendingReversalId'
        Assert-Status (Approve-Reversal $r.Body.id) @(200) 'duyet'
        Assert-Problem (Request-Reversal $rec2 -Token (Get-OwnerToken)) 409 'REVERSAL_NOT_ALLOWED' 'dao lan 2'
        Assert-Problem (Request-Reversal $r.Body.id -Token (Get-OwnerToken)) 409 'REVERSAL_NOT_ALLOWED' 'dao phieu dao'
        Assert-Problem (Request-Reversal 999999999) 422 'VALIDATION_FAILED' 'phieu khong ton tai'
        Assert-Problem (Request-Reversal $rec2 -Reason '') 422 'VALIDATION_FAILED' 'thieu ly do'
    } -NeedsDb

    Test-Case 'reversals: requestId gui lai -> 200 Idempotent-Replayed, cung phieu; doi ly do cung requestId -> 409 IDEMPOTENCY_CONFLICT' {
        $s = New-RevSku
        $rec = Add-RevStock $s 10
        $rid = [guid]::NewGuid().ToString()
        $r1 = Request-Reversal $rec -Rid $rid
        Assert-Status $r1 @(201) 'lan 1'
        $r2 = Request-Reversal $rec -Rid $rid
        Assert-Status $r2 @(200) 'lan 2'
        Assert-Equal 'true' $r2.Headers['idempotent-replayed'] 'header replay'
        Assert-Equal $r1.Body.id $r2.Body.id 'cung phieu'
        Assert-Problem (Request-Reversal $rec -Rid $rid -Reason 'ly do khac') 409 'IDEMPOTENCY_CONFLICT' 'doi ly do'
        $arid = [guid]::NewGuid().ToString()
        Assert-Status (Approve-Reversal $r1.Body.id -Rid $arid) @(200) 'duyet'
        $a2 = Approve-Reversal $r1.Body.id -Rid $arid
        Assert-Status $a2 @(200) 'duyet lai'
        Assert-Equal 'true' $a2.Headers['idempotent-replayed'] 'header replay duyet'
        Assert-Problem (Approve-Reversal $r1.Body.id) 409 'STATE_CONFLICT' 'duyet lan 2 requestId moi'
        Assert-Equal 1 (Get-MoveCount $r1.Body.id) 'ghi so mot lan'
        Assert-Equal 1 ([int](Get-DbScalar ("SELECT count(*) FROM documents WHERE reverses_document_id = " + $rec))) 'mot phieu dao'
    } -NeedsDb

    Test-Case 'reversals: tu choi (huy DRAFT) bat buoc ly do; huy lai la no-op; khong huy duoc phieu da ghi so; sau tu choi yeu cau lai duoc' {
        $s = New-RevSku
        $rec = Add-RevStock $s 10
        $r = Request-Reversal $rec
        Assert-Status $r @(201) 'yeu cau'
        Assert-Problem (Cancel-Doc $r.Body.id -Reason '') 422 'VALIDATION_FAILED' 'thieu ly do'
        Assert-Problem (Cancel-Doc $r.Body.id -Token (Get-Actor 'STAFF').Token) 403 'PERMISSION_DENIED' 'STAFF khong phai nguoi tao'
        $c = Cancel-Doc $r.Body.id -Reason 'chung tu sai'
        Assert-Status $c @(200) 'tu choi'
        Assert-Equal 'CANCELLED' $c.Body.status 'status'
        $c2 = Cancel-Doc $r.Body.id
        Assert-Status $c2 @(200) 'huy lai'
        Assert-Equal 'true' $c2.Headers['idempotent-replayed'] 'header replay huy'
        Assert-Equal 1 (Get-AuditCount -Action 'CANCEL' -Entity 'document' -EntityId $r.Body.id) 'audit CANCEL'
        Assert-Problem (Approve-Reversal $r.Body.id) 409 'STATE_CONFLICT' 'duyet phieu da huy'
        Assert-Problem (Cancel-Doc $rec) 409 'STATE_CONFLICT' 'huy phieu da ghi so'
        $g = Invoke-Api GET ('/api/documents/' + $r.Body.id) -Token (Get-Actor 'MANAGER').Token
        Assert-Equal 'CANCEL' $g.Body.decision.action 'decision.action'
        Assert-Equal 'chung tu sai' $g.Body.decision.reason 'decision.reason'
        Assert-Status (Request-Reversal $rec) @(201) 'yeu cau lai'
        Assert-Equal 'POSTED' (Get-DocStatus $rec) 'phieu goc chua dao'
    } -NeedsDb

    Test-Case 'reversals: hai MANAGER yeu cau dao dong thoi -> mot 201, mot 409 REVERSAL_PENDING; duyet va huy dong thoi -> mot thang' {
        $s = New-RevSku
        $rec = Add-RevStock $s 10
        $m2 = New-TestUser -Role 'MANAGER' -Prefix 'rev-m'
        $t2 = Get-UserToken $m2
        $calls = @(
            @{ Method = 'POST'; Path = '/api/reversals'; Token = (Get-Actor 'MANAGER').Token; Body = @{ requestId = [guid]::NewGuid().ToString(); documentId = $rec; reason = 'song song 1' } },
            @{ Method = 'POST'; Path = '/api/reversals'; Token = $t2; Body = @{ requestId = [guid]::NewGuid().ToString(); documentId = $rec; reason = 'song song 2' } }
        )
        $res = Invoke-ApiParallel $calls
        Assert-Equal 1 @($res | Where-Object { $_.Status -eq 201 }).Count 'so 201'
        Assert-Equal 1 @($res | Where-Object { $_.Status -eq 409 -and $_.Body.code -eq 'REVERSAL_PENDING' }).Count 'so 409'
        $rev = [long](@($res | Where-Object { $_.Status -eq 201 })[0].Body.id)

        $race = Invoke-ApiParallel @(
            @{ Method = 'POST'; Path = ('/api/reversals/' + $rev + '/approve'); Token = (Get-OwnerToken); Body = @{ requestId = [guid]::NewGuid().ToString(); reason = 'duyet dua' } },
            @{ Method = 'POST'; Path = ('/api/documents/' + $rev + '/cancel'); Token = (Get-OwnerToken); Body = @{ reason = 'huy dua' } }
        )
        Assert-Equal 1 @($race | Where-Object { $_.Status -eq 200 }).Count 'mot ben thang'
        Assert-Equal 1 @($race | Where-Object { $_.Status -eq 409 -and $_.Body.code -eq 'STATE_CONFLICT' }).Count 'ben con lai 409'
        $st = Get-DocStatus $rev
        if ($st -eq 'POSTED') {
            Assert-Equal 'REVERSED' (Get-DocStatus $rec) 'goc REVERSED'
            Assert-Equal 0 (Get-RevBalance $s) 'ton 0'
        } else {
            Assert-Equal 'CANCELLED' $st 'phieu dao CANCELLED'
            Assert-Equal 'POSTED' (Get-DocStatus $rec) 'goc POSTED'
            Assert-Equal 10 (Get-RevBalance $s) 'ton 10'
        }
    } -NeedsDb

    Test-Case 'documents: loc type=REVERSAL va STOCKTAKE hop le (200)' {
        $r = Invoke-Api GET '/api/documents?type=REVERSAL,STOCKTAKE&size=5' -Token (Get-Actor 'MANAGER').Token
        Assert-Status $r @(200) 'loc REVERSAL'
        foreach ($i in @($r.Body.items)) { Assert-True (@('REVERSAL', 'STOCKTAKE') -contains $i.type) ('loai ngoai bo loc: ' + $i.type) }
        Assert-Status (Invoke-Api GET '/api/inventory/movements?type=REVERSAL&from=2020-01-01&size=5' -Token (Get-Actor 'MANAGER').Token) @(200) 'movements REVERSAL'
    } -NeedsDb
}
