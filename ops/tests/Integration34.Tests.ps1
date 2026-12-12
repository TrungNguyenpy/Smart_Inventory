# Suite Integration34 (3.4.4): nghiem thu tich hop giai doan 3.4 qua HTTP that - vong doi dao phieu va kiem ke, ma tran phan quyen, hop dong loi,
# idempotency cheo, replay va tranh chap. Chi test: khong them nghiep vu. Chi dung ky tu ASCII (PowerShell 5.1).
# Chay cung Order 87 voi Reversals, Stocktakes, StocktakeApprovals (xep theo ten), truoc Performance (88) va Invariants (89).
Register-Suite -Name 'Integration34' -Kind 'Api' -Order 87 -Description 'Tich hop 3.4: vong doi dao phieu/kiem ke, phan quyen, hop dong loi, idempotency cheo, tranh chap' -Body {

    function Get-I34Date {
        param([int]$Days = 0)
        return [DateTime]::UtcNow.AddHours(7).AddDays($Days).ToString('yyyy-MM-dd')
    }
    function Get-I34IsoAgo {
        param([int]$Minutes)
        return [DateTime]::UtcNow.AddMinutes(-$Minutes).ToString('yyyy-MM-ddTHH:mm:ss.fffZ')
    }
    function New-I34Sku {
        $sk = New-TestSku @{ trackExpiry = $true }
        $base = [long](Get-DbScalar ("SELECT id FROM sku_units WHERE sku_id = " + $sk.Id + " AND factor = 1"))
        return @{ Id = $sk.Id; Base = $base; Code = $sk.Code }
    }
    function Get-I34Rid { return [guid]::NewGuid().ToString() }
    # Nhap $Qty don vi goc vao lo $Lot bang MANAGER. Tra ve id phieu nhap.
    function Add-I34Stock {
        param($Sku, [long]$Qty, [string]$Lot = 'A', [int]$Days = 60, [int]$AgoMinutes = 0, $Cost = $null)
        $line = @{ skuId = $Sku.Id; unitId = $Sku.Base; enteredQty = $Qty; lotCode = $Lot; expiryDate = (Get-I34Date $Days) }
        if ($null -ne $Cost) { $line.unitCost = $Cost }
        $b = @{ requestId = (Get-I34Rid); lines = @($line) }
        if ($AgoMinutes -gt 0) { $b.occurredAt = Get-I34IsoAgo $AgoMinutes }
        $r = Invoke-Api POST '/api/receipts' -Token (Get-Actor 'MANAGER').Token -Body $b
        Assert-Status $r @(201) ('nhap ' + $Lot)
        return [long]$r.Body.id
    }
    function Add-I34Issue {
        param($Sku, [long]$Qty, [string]$Token = ((Get-Actor 'STAFF').Token), [string]$Rid = (Get-I34Rid), [int]$AgoMinutes = 0)
        $b = @{ requestId = $Rid; lines = @(@{ skuId = $Sku.Id; unitId = $Sku.Base; enteredQty = $Qty }) }
        if ($AgoMinutes -gt 0) { $b.occurredAt = Get-I34IsoAgo $AgoMinutes }
        return (Invoke-Api POST '/api/issues' -Token $Token -Body $b)
    }
    function Add-I34Waste {
        param($Sku, [long]$Qty, [long]$LotId, [string]$Token = ((Get-Actor 'STAFF').Token), [string]$Rid = (Get-I34Rid))
        $b = @{ requestId = $Rid; reason = 'do vo'; lines = @(@{ skuId = $Sku.Id; unitId = $Sku.Base; enteredQty = $Qty; lotId = $LotId }) }
        return (Invoke-Api POST '/api/wastes' -Token $Token -Body $b)
    }
    function New-I34Manager {
        $u = New-TestUser -Role 'MANAGER' -Prefix 'i34m'
        $u.Token = Get-UserToken $u
        return $u
    }
    function Get-I34Lot { param($Sku, [string]$Lot) return [long](Get-DbScalar ("SELECT id FROM lots WHERE sku_id = " + $Sku.Id + " AND lot_code = '" + $Lot + "'")) }
    function Get-I34Qty { param([long]$LotId) return [long](Get-DbScalar ('SELECT coalesce(sum(quantity), 0) FROM stock_balances WHERE lot_id = ' + $LotId)) }
    function Get-I34Bal { param($Sku) return [long](Get-DbScalar ('SELECT coalesce(sum(quantity), 0) FROM stock_balances WHERE sku_id = ' + $Sku.Id)) }
    function Get-I34Cons { param($Sku) return [long](Get-DbScalar ('SELECT coalesce(sum(qty), 0) FROM v_daily_consumption WHERE sku_id = ' + $Sku.Id)) }
    function Get-I34Status { param([long]$Id) return [string](Get-DbScalar ('SELECT status FROM documents WHERE id = ' + $Id)) }
    function Get-I34Moves { param([long]$Id) return [int](Get-DbScalar ('SELECT count(*) FROM stock_movements WHERE document_id = ' + $Id)) }
    function Get-I34Snapshot {
        return ((Get-DbScalar 'SELECT (SELECT count(*) FROM documents) || ''/'' || (SELECT count(*) FROM stock_movements) || ''/'' || (SELECT count(*) FROM audit_log) || ''/'' || (SELECT count(*) FROM stocktake_count_history) || ''/'' || (SELECT count(*) FROM idempotency_keys)'))
    }

    function Request-I34Rev {
        param([long]$DocId, [string]$Token = ((Get-Actor 'MANAGER').Token), [string]$Rid = (Get-I34Rid), [string]$Reason = 'nhap nham')
        return (Invoke-Api POST '/api/reversals' -Token $Token -Body @{ requestId = $Rid; documentId = $DocId; reason = $Reason })
    }
    function Approve-I34Rev {
        param([long]$RevId, [string]$Token = (Get-OwnerToken), [string]$Rid = (Get-I34Rid), [string]$Reason = 'da doi chieu')
        return (Invoke-Api POST ('/api/reversals/' + $RevId + '/approve') -Token $Token -Body @{ requestId = $Rid; reason = $Reason })
    }
    function Cancel-I34Doc {
        param([long]$DocId, [string]$Token = (Get-OwnerToken), [string]$Reason = 'khong hop le')
        return (Invoke-Api POST ('/api/documents/' + $DocId + '/cancel') -Token $Token -Body @{ reason = $Reason })
    }
    # Yeu cau dao bang mot MANAGER va duyet bang MANAGER khac; tra ve id phieu dao (da POSTED).
    function Reverse-I34 {
        param([long]$DocId)
        $a = New-I34Manager
        $b = New-I34Manager
        $r = Request-I34Rev $DocId $a.Token
        Assert-Status $r @(201) 'yeu cau dao'
        $ap = Approve-I34Rev $r.Body.id $b.Token
        Assert-Status $ap @(200) 'duyet dao'
        return [long]$r.Body.id
    }
    function New-I34Stocktake {
        param([long[]]$SkuIds, [string]$Token = ((Get-Actor 'MANAGER').Token), [string]$Rid = (Get-I34Rid))
        return (Invoke-Api POST '/api/stocktakes' -Token $Token -Body @{ requestId = $Rid; reason = 'kiem ke dinh ky'; skuIds = @($SkuIds) })
    }
    function Add-I34Count {
        param([long]$Id, $Sku, [long]$LotId, [long]$Qty, [string]$Token = ((Get-Actor 'STAFF').Token), [string]$Rid = (Get-I34Rid), [string]$Note = '')
        $b = @{ requestId = $Rid; lotId = $LotId; unitId = $Sku.Base; enteredQty = $Qty }
        if ($Note) { $b.note = $Note }
        return (Invoke-Api POST ('/api/stocktakes/' + $Id + '/counts') -Token $Token -Body $b)
    }
    function Invoke-I34Approve {
        param([long]$Id, [string]$Token = ((Get-Actor 'MANAGER').Token), [string]$Rid = (Get-I34Rid), [string]$Reason = 'da doi chieu thuc te')
        return (Invoke-Api POST ('/api/stocktakes/' + $Id + '/approve') -Token $Token -Body @{ requestId = $Rid; reason = $Reason })
    }
    # Dot kiem ke cua mot SKU moi co lo A = $Qty, da duoc STAFF dem lo A = $Counted (kem ghi chu). Tra ve @{Sku; Id; Lot}.
    function New-I34CountedStocktake {
        param([long]$Qty = 100, [long]$Counted = 80, [string]$CreatorToken = ((Get-Actor 'MANAGER').Token))
        $s = New-I34Sku
        [void](Add-I34Stock $s $Qty 'A')
        $lot = Get-I34Lot $s 'A'
        $r = New-I34Stocktake @($s.Id) $CreatorToken
        Assert-Status $r @(201) 'tao dot'
        $c = Add-I34Count ([long]$r.Body.id) $s $lot $Counted -Note 'dem thuc te'
        Assert-Status $c @(201) 'dem'
        return @{ Sku = $s; Id = [long]$r.Body.id; Lot = $lot }
    }
    # Chuan bi du lieu moi va hop le cho mot loai thao tac; Invoke-I34Op gui thao tac do voi requestId cho truoc. Xung dot chi co the do requestId.
    function Prepare-I34Op {
        param([string]$Kind)
        $mgr = (Get-Actor 'MANAGER').Token
        switch ($Kind) {
            'issue' {
                $sk = New-I34Sku
                [void](Add-I34Stock $sk 50 'A')
                return @{ Kind = $Kind; Sku = $sk }
            }
            'rev-request' {
                $rec = Add-I34Stock (New-I34Sku) 5 'A'
                return @{ Kind = $Kind; Rec = $rec }
            }
            'rev-approve' {
                $rec = Add-I34Stock (New-I34Sku) 5 'A'
                $rv = Request-I34Rev $rec $mgr
                Assert-Status $rv @(201) 'chuan bi yeu cau dao'
                return @{ Kind = $Kind; RevId = [long]$rv.Body.id }
            }
            'st-create' {
                $sk = New-I34Sku
                [void](Add-I34Stock $sk 10 'A')
                return @{ Kind = $Kind; Sku = $sk }
            }
            'st-count' {
                $sk = New-I34Sku
                [void](Add-I34Stock $sk 10 'A')
                $lot = Get-I34Lot $sk 'A'
                $st = New-I34Stocktake @($sk.Id) $mgr
                Assert-Status $st @(201) 'chuan bi dot'
                return @{ Kind = $Kind; Sku = $sk; Lot = $lot; Id = [long]$st.Body.id }
            }
            'st-approve' {
                $sk = New-I34Sku
                [void](Add-I34Stock $sk 10 'A')
                $lot = Get-I34Lot $sk 'A'
                $st = New-I34Stocktake @($sk.Id) $mgr
                Assert-Status $st @(201) 'chuan bi dot'
                Assert-Status (Add-I34Count ([long]$st.Body.id) $sk $lot 10) @(201) 'chuan bi dem'
                return @{ Kind = $Kind; Id = [long]$st.Body.id }
            }
        }
        throw ('Loai thao tac khong biet: ' + $Kind)
    }
    function Invoke-I34Op {
        param($P, [string]$Rid)
        $mgr = (Get-Actor 'MANAGER').Token
        $staff = (Get-Actor 'STAFF').Token
        $owner = Get-OwnerToken
        switch ($P.Kind) {
            'issue' { return (Add-I34Issue $P.Sku 1 -Rid $Rid) }
            'rev-request' { return (Request-I34Rev $P.Rec $mgr $Rid) }
            'rev-approve' { return (Approve-I34Rev $P.RevId $owner $Rid) }
            'st-create' { return (New-I34Stocktake @($P.Sku.Id) $mgr $Rid) }
            'st-count' { return (Add-I34Count $P.Id $P.Sku $P.Lot 10 -Token $staff -Rid $Rid) }
            'st-approve' { return (Invoke-I34Approve $P.Id $owner $Rid) }
        }
        throw ('Loai thao tac khong biet: ' + $P.Kind)
    }
    function Expect-I34 {
        param($Resp, [int]$Status, [string]$Code = '', [string]$What = 'yeu cau')
        if ($Code) { Assert-Problem $Resp $Status $Code $What } else { Assert-Status $Resp @($Status) $What }
    }

    Test-Case 'integration34: vong doi OPENING, RECEIPT, ISSUE, WASTE, yeu cau dao + duyet dao ISSUE; doi chieu phieu, ton, lo, bien dong va tieu thu' {
        $s = New-I34Sku
        $op = Invoke-Api POST '/api/openings' -Token (Get-Actor 'MANAGER').Token -Body @{ requestId = (Get-I34Rid); lines = @(@{ skuId = $s.Id; unitId = $s.Base; enteredQty = 1000; lotCode = 'OP'; expiryDate = (Get-I34Date 30) }) }
        Assert-Status $op @(201) 'opening'
        $rcId = Add-I34Stock $s 500 'RC' -Days 90
        $lotOp = Get-I34Lot $s 'OP'
        $lotRc = Get-I34Lot $s 'RC'
        $iss = Add-I34Issue $s 300
        Assert-Status $iss @(201) 'xuat'
        $ws = Add-I34Waste $s 100 $lotOp
        Assert-Status $ws @(201) 'huy'
        Assert-Equal 1100 (Get-I34Bal $s) 'ton sau 4 phieu'
        Assert-Equal 600 (Get-I34Qty $lotOp) 'lo OP (FEFO)'
        Assert-Equal 500 (Get-I34Qty $lotRc) 'lo RC'
        Assert-Equal 300 (Get-I34Cons $s) 'tieu thu truoc dao'

        $a = New-I34Manager
        $b = New-I34Manager
        $req = Request-I34Rev ([long]$iss.Body.id) $a.Token -Reason 'xuat nham khach'
        Assert-Status $req @(201) 'yeu cau dao'
        Assert-Equal 'DRAFT' $req.Body.status 'dao DRAFT'
        $revId = [long]$req.Body.id
        Assert-Equal 0 (Get-I34Moves $revId) 'yeu cau dao chua doi so cai'
        Assert-Equal 1100 (Get-I34Bal $s) 'ton khong doi khi moi yeu cau'
        Assert-Equal 300 (Get-I34Cons $s) 'tieu thu khong doi khi moi yeu cau'
        $ap = Approve-I34Rev $revId $b.Token
        Assert-Status $ap @(200) 'duyet dao'

        Assert-Equal 'REVERSED' (Get-I34Status ([long]$iss.Body.id)) 'phieu xuat goc'
        Assert-Equal 'POSTED' (Get-I34Status $revId) 'phieu dao'
        Assert-Equal 1 ([int](Get-DbScalar ("SELECT count(*) FROM stock_movements r JOIN stock_movements o ON o.lot_id = r.lot_id AND o.qty_delta = -r.qty_delta WHERE r.document_id = " + $revId + " AND o.document_id = " + $iss.Body.id))) 'dao = am phieu goc theo lo'
        Assert-Equal 1400 (Get-I34Bal $s) 'ton sau dao'
        Assert-Equal 0 (Get-I34Cons $s) 'ISSUE da dao khong con la tieu thu'
        Assert-Equal 5 ([int](Get-DbScalar ('SELECT count(*) FROM stock_movements WHERE sku_id = ' + $s.Id))) 'so bien dong'
        foreach ($id in @([long]$op.Body.id, $rcId, [long]$iss.Body.id, [long]$ws.Body.id, $revId)) {
            Assert-Equal 1 (Get-AuditCount -Action 'POST' -Entity 'document' -EntityId $id) ('audit POST phieu ' + $id)
        }
        Assert-Equal 1 (Get-AuditCount -Action 'REQUEST_REVERSAL' -Entity 'document' -EntityId $revId) 'audit REQUEST_REVERSAL'
        Assert-Equal 1 (Get-AuditCount -Action 'APPROVE' -Entity 'document' -EntityId $revId) 'audit APPROVE'

        $tok = (Get-Actor 'STAFF').Token
        $stock = Invoke-Api GET ('/api/inventory/stock?hasStock=false&q=' + $s.Code) -Token $tok
        Assert-Status $stock @(200) 'ton qua API'
        Assert-Equal 1400 (@($stock.Body.items)[0].quantity) 'quantity qua API'
        $lots = Invoke-Api GET ('/api/inventory/lots?skuId=' + $s.Id) -Token $tok
        Assert-Equal 2 $lots.Body.totalItems 'so lo qua API'
        $mv = Invoke-Api GET ('/api/inventory/movements?skuId=' + $s.Id) -Token $tok
        Assert-Equal 5 $mv.Body.totalItems 'so bien dong qua API'
        $mvr = Invoke-Api GET ('/api/inventory/movements?skuId=' + $s.Id + '&type=REVERSAL') -Token $tok
        Assert-Equal 1 $mvr.Body.totalItems 'bien dong REVERSAL qua API'
        $docs = Invoke-Api GET '/api/documents?type=REVERSAL&status=POSTED&size=100' -Token $tok
        Assert-Equal 1 (@($docs.Body.items | Where-Object { $_.id -eq $revId }).Count) 'phieu dao trong danh sach'
    } -NeedsDb

    Test-Case 'integration34: kiem ke tao, dem, dem lai, duyet (ghi chenh lech, moc kiem ke); kiem ke tao, dem, huy, tao dot moi cung SKU' {
        $creator = New-I34Manager
        $approver = New-I34Manager
        $s = New-I34Sku
        [void](Add-I34Stock $s 100 'A')
        $lot = Get-I34Lot $s 'A'
        $r = New-I34Stocktake @($s.Id) $creator.Token
        Assert-Status $r @(201) 'tao dot'
        $id = [long]$r.Body.id
        Assert-Equal 'DRAFT' $r.Body.status 'DRAFT'
        $before = Get-I34Snapshot
        Assert-Status (Add-I34Count $id $s $lot 60 -Note 'dem lan dau') @(201) 'dem 1'
        Assert-Status (Add-I34Count $id $s $lot 70 -Note 'dem lai tim them 10') @(201) 'dem lai'
        Assert-Equal 2 ([int](Get-DbScalar ('SELECT count(*) FROM stocktake_count_history WHERE document_id = ' + $id))) 'lich su dem'
        Assert-Equal 0 (Get-I34Moves $id) 'DRAFT khong co bien dong'
        Assert-Equal 100 (Get-I34Bal $s) 'dem khong doi ton'
        $h = Invoke-Api GET ('/api/stocktakes/' + $id + '/counts') -Token (Get-Actor 'STAFF').Token
        Assert-Status $h @(200) 'lich su dem qua API'
        Assert-Equal 2 $h.Body.totalItems 'so lan dem qua API'

        $ap = Invoke-I34Approve $id $approver.Token -Reason 'doi chieu cuoi ngay'
        Assert-Status $ap @(200) 'duyet'
        Assert-Equal 'POSTED' (Get-I34Status $id) 'POSTED'
        Assert-Equal 1 (Get-I34Moves $id) 'mot bien dong'
        Assert-Equal 70 (Get-I34Bal $s) 'ton sau kiem ke'
        Assert-Equal '-30' ([long](Get-DbScalar ('SELECT coalesce(sum(qty_delta), 0) FROM stock_movements WHERE document_id = ' + $id))) 'chenh lech 70 - 100'
        Assert-Equal 0 ([int](Get-DbScalar ('SELECT count(*) FROM stock_movements m JOIN stocktake_lines l ON l.document_id = m.document_id AND l.lot_id = m.lot_id WHERE m.document_id = ' + $id + ' AND m.occurred_at <> l.counted_at'))) 'occurred_at = counted_at'
        Assert-Equal 2 ([int](Get-DbScalar ('SELECT count(*) FROM stocktake_count_history WHERE document_id = ' + $id))) 'duyet khong doi lich su dem'
        Assert-Equal 1 (Get-AuditCount -Action 'APPROVE' -Entity 'document' -EntityId $id) 'audit APPROVE'
        Assert-Equal 1 (Get-AuditCount -Action 'POST' -Entity 'document' -EntityId $id) 'audit POST'
        Assert-Equal 2 (Get-AuditCount -Action 'STOCKTAKE_COUNT' -Entity 'document' -EntityId $id) 'audit STOCKTAKE_COUNT'
        Assert-Equal 0 (Get-I34Cons $s) 'kiem ke khong phai tieu thu'
        $view = Invoke-Api GET ('/api/stocktakes/' + $id) -Token (Get-Actor 'STAFF').Token
        Assert-Equal 'POSTED' $view.Body.status 'view POSTED'
        Assert-True ($null -ne $view.Body.approval) 'view co approval'
        $back = Invoke-Api POST '/api/receipts' -Token (Get-Actor 'MANAGER').Token -Body @{ requestId = (Get-I34Rid); occurredAt = (Get-I34IsoAgo 5); lines = @(@{ skuId = $s.Id; unitId = $s.Base; enteredQty = 1; lotCode = 'Z'; expiryDate = (Get-I34Date 60) }) }
        Assert-Status $back @(422) 'ghi lui truoc moc kiem ke'

        # Tao, dem, huy, roi tao dot moi cung SKU; dot moi khong chenh lech van duyet duoc (nguoi tao chua dem) va van dat moc.
        $s2 = New-I34Sku
        [void](Add-I34Stock $s2 100 'A')
        $lot2 = Get-I34Lot $s2 'A'
        $c1 = New-I34Stocktake @($s2.Id) $creator.Token
        Assert-Status $c1 @(201) 'dot 1'
        $id1 = [long]$c1.Body.id
        Assert-Status (Add-I34Count $id1 $s2 $lot2 80 -Note 'dem thu') @(201) 'dem dot 1'
        $snap = Get-I34Snapshot
        Assert-Status (Cancel-I34Doc $id1 $creator.Token 'tao nham dot') @(200) 'huy dot 1'
        Assert-Equal 'CANCELLED' (Get-I34Status $id1) 'CANCELLED'
        Assert-Equal 0 (Get-I34Moves $id1) 'CANCELLED khong co bien dong'
        Assert-Equal 1 ([int](Get-DbScalar ('SELECT count(*) FROM stocktake_count_history WHERE document_id = ' + $id1))) 'lich su dem duoc giu'
        Assert-Equal 1 (Get-AuditCount -Action 'CANCEL' -Entity 'document' -EntityId $id1) 'audit CANCEL'
        Assert-Problem (Invoke-I34Approve $id1 (Get-OwnerToken)) 409 'STATE_CONFLICT' 'duyet dot da huy'
        $c2 = New-I34Stocktake @($s2.Id) (Get-OwnerToken)
        Assert-Status $c2 @(201) 'dot 2 cung SKU'
        $id2 = [long]$c2.Body.id
        Assert-Status (Add-I34Count $id2 $s2 $lot2 100) @(201) 'dem dot 2'
        Assert-Status (Invoke-I34Approve $id2 (Get-OwnerToken)) @(200) 'nguoi tao chua dem duoc duyet'
        Assert-Equal 'POSTED' (Get-I34Status $id2) 'dot 2 POSTED'
        Assert-Equal 0 (Get-I34Moves $id2) 'khong chenh lech khong sinh bien dong'
        Assert-Equal 100 (Get-I34Bal $s2) 'ton khong doi'
        $back2 = Invoke-Api POST '/api/receipts' -Token (Get-Actor 'MANAGER').Token -Body @{ requestId = (Get-I34Rid); occurredAt = (Get-I34IsoAgo 5); lines = @(@{ skuId = $s2.Id; unitId = $s2.Base; enteredQty = 1; lotCode = 'Z'; expiryDate = (Get-I34Date 60) }) }
        Assert-Status $back2 @(422) 'moc kiem ke van dat khi khong chenh lech'
    } -NeedsDb

    Test-Case 'integration34: ma tran phan quyen OWNER, MANAGER, STAFF, khong token tren moi API 3.4; quy tac duyet dac biet; STAFF khong thay don gia' {
        $owner = Get-OwnerToken
        $manager = (Get-Actor 'MANAGER').Token
        $staff = (Get-Actor 'STAFF').Token
        $m2 = New-I34Manager

        foreach ($e in @(@('POST', '/api/reversals'), @('POST', '/api/reversals/1/approve'), @('POST', '/api/documents/1/cancel'), @('POST', '/api/stocktakes'), @('GET', '/api/stocktakes/1'), @('POST', '/api/stocktakes/1/counts'), @('GET', '/api/stocktakes/1/counts'), @('POST', '/api/stocktakes/1/approve'))) {
            if ($e[0] -eq 'POST') { $r = Invoke-Api POST $e[1] -Body @{} } else { $r = Invoke-Api GET $e[1] }
            Expect-I34 $r 401 'UNAUTHENTICATED' ('khong token ' + $e[0] + ' ' + $e[1])
        }

        # STAFF: khong yeu cau/duyet dao, khong tao/duyet kiem ke, khong huy DRAFT cua nguoi khac; van dem va doc duoc.
        $s1 = New-I34Sku
        $rec = Add-I34Stock $s1 10 'R'
        $draft = Request-I34Rev $rec $manager
        Assert-Status $draft @(201) 'draft dao'
        Expect-I34 (Request-I34Rev $rec $staff) 403 'FORBIDDEN' 'STAFF yeu cau dao'
        Expect-I34 (Approve-I34Rev $draft.Body.id $staff) 403 'FORBIDDEN' 'STAFF duyet dao'
        Expect-I34 (Cancel-I34Doc $draft.Body.id $staff) 403 'PERMISSION_DENIED' 'STAFF huy DRAFT cua nguoi khac'
        $sk = New-I34Sku
        [void](Add-I34Stock $sk 100 'A')
        $lotK = Get-I34Lot $sk 'A'
        Expect-I34 (New-I34Stocktake @($sk.Id) $staff) 403 'FORBIDDEN' 'STAFF tao kiem ke'
        $stk = New-I34Stocktake @($sk.Id) $manager
        Assert-Status $stk @(201) 'tao kiem ke'
        Expect-I34 (Invoke-I34Approve $stk.Body.id $staff) 403 'FORBIDDEN' 'STAFF duyet kiem ke'
        foreach ($p in @(@('STAFF', $staff), @('MANAGER', $manager), @('OWNER', $owner))) {
            Expect-I34 (Invoke-Api GET ('/api/stocktakes/' + $stk.Body.id) -Token $p[1]) 200 '' ($p[0] + ' GET kiem ke')
            Expect-I34 (Invoke-Api GET ('/api/stocktakes/' + $stk.Body.id + '/counts') -Token $p[1]) 200 '' ($p[0] + ' GET lich su dem')
            Expect-I34 (Add-I34Count ([long]$stk.Body.id) $sk $lotK 100 -Token $p[1]) 201 '' ($p[0] + ' dem')
        }

        # OWNER/MANAGER: tao, yeu cau dao; khong tu duyet; duyet cheo; MANAGER huy DRAFT cua nguoi khac.
        $so = New-I34Sku
        [void](Add-I34Stock $so 10 'A')
        $sm = New-I34Sku
        [void](Add-I34Stock $sm 10 'A')
        Expect-I34 (New-I34Stocktake @($so.Id) $owner) 201 '' 'OWNER tao kiem ke'
        Expect-I34 (New-I34Stocktake @($sm.Id) $m2.Token) 201 '' 'MANAGER tao kiem ke'
        $reqO = Request-I34Rev (Add-I34Stock (New-I34Sku) 5 'A') $owner
        Expect-I34 $reqO 201 '' 'OWNER yeu cau dao'
        $reqM = Request-I34Rev (Add-I34Stock (New-I34Sku) 5 'A') $m2.Token
        Expect-I34 $reqM 201 '' 'MANAGER yeu cau dao'
        Expect-I34 (Approve-I34Rev $reqO.Body.id $owner) 403 'PERMISSION_DENIED' 'OWNER tu duyet'
        Expect-I34 (Approve-I34Rev $reqM.Body.id $m2.Token) 403 'PERMISSION_DENIED' 'MANAGER tu duyet'
        Expect-I34 (Approve-I34Rev $reqO.Body.id $m2.Token) 200 '' 'MANAGER duyet yeu cau cua OWNER'
        Expect-I34 (Approve-I34Rev $reqM.Body.id $owner) 200 '' 'OWNER duyet yeu cau cua MANAGER'
        $other = Request-I34Rev (Add-I34Stock (New-I34Sku) 5 'A') $owner
        Assert-Status $other @(201) 'draft cua OWNER'
        Expect-I34 (Cancel-I34Doc $other.Body.id $m2.Token) 200 '' 'MANAGER huy DRAFT cua OWNER'

        $si = New-I34Sku
        [void](Add-I34Stock $si 10 'A')
        $inc = New-I34Stocktake @($si.Id) $owner
        Assert-Status $inc @(201) 'dot chua dem'
        Expect-I34 (Invoke-I34Approve $inc.Body.id $owner) 409 'STOCKTAKE_INCOMPLETE' 'OWNER duyet dot chua dem'
        Expect-I34 (Invoke-I34Approve $inc.Body.id $m2.Token) 409 'STOCKTAKE_INCOMPLETE' 'MANAGER duyet dot chua dem'

        # Nguoi tung dem khong duyet (ke ca so dem bi ghi de); nguoi tao chua tung dem duoc duyet.
        $sx = New-I34Sku
        [void](Add-I34Stock $sx 100 'A')
        $lx = Get-I34Lot $sx 'A'
        $x = New-I34Manager
        $y = New-I34Manager
        $cx = New-I34Stocktake @($sx.Id) $owner
        Assert-Status $cx @(201) 'dot x'
        Assert-Status (Add-I34Count ([long]$cx.Body.id) $sx $lx 70 -Token $x.Token -Note 'x dem') @(201) 'x dem'
        Assert-Status (Add-I34Count ([long]$cx.Body.id) $sx $lx 75 -Token $y.Token -Note 'y dem lai') @(201) 'y dem lai'
        Expect-I34 (Invoke-I34Approve $cx.Body.id $x.Token) 403 'PERMISSION_DENIED' 'nguoi dem bi ghi de'
        Expect-I34 (Invoke-I34Approve $cx.Body.id $y.Token) 403 'PERMISSION_DENIED' 'nguoi dem cuoi'
        Assert-Equal 0 (Get-I34Moves $cx.Body.id) 'chua duyet'
        Expect-I34 (Invoke-I34Approve $cx.Body.id $owner) 200 '' 'nguoi tao chua dem duoc duyet'
        Assert-Equal '-25' ([long](Get-DbScalar ('SELECT coalesce(sum(qty_delta), 0) FROM stock_movements WHERE document_id = ' + $cx.Body.id))) 'chenh lech 75 - 100'

        # STAFF khong thay don gia o cac API lien quan; MANAGER thay.
        $sc = New-I34Sku
        $recC = Add-I34Stock $sc 10 'A' -Cost 4242424
        [void](Add-I34Stock $sc 10 'B' -Cost 4242424)
        $revC = Reverse-I34 $recC
        foreach ($p in @(('/api/documents/' + $recC), ('/api/documents/' + $revC), ('/api/inventory/lots?skuId=' + $sc.Id), ('/api/inventory/movements?skuId=' + $sc.Id), ('/api/documents?skuId=' + $sc.Id))) {
            $g = Invoke-Api GET $p -Token $staff
            Assert-Status $g @(200) ('STAFF doc ' + $p)
            Assert-True ($g.Raw -notmatch '4242424') ('STAFF thay don gia o ' + $p)
        }
        $gm = Invoke-Api GET ('/api/inventory/lots?skuId=' + $sc.Id) -Token $manager
        Assert-True ($gm.Raw -match '4242424') 'MANAGER thay don gia'
        $gv = Invoke-Api GET ('/api/stocktakes/' + $stk.Body.id) -Token $staff
        Assert-True ($gv.Raw -notmatch 'unitCost') 'kiem ke khong lo don gia'
    } -NeedsDb

    Test-Case 'integration34: hop dong loi RFC 9457 cua cac ma loi 3.4, khong lo SQL, stack trace hay ten noi bo' {
        $owner = Get-OwnerToken
        $mgr = (Get-Actor 'MANAGER').Token
        $staff = (Get-Actor 'STAFF').Token
        $leak = 'SQLSTATE|org\.postgresql|org\.springframework|java\.(lang|sql)|kotlin\.|Exception|stackTrace|com\.smartinventory|SELECT |INSERT |UPDATE |post_document|record_stocktake_count|stocktake_lines|stock_movements|audit_log|jdbc|ERROR:'
        $seen = @{}
        function Check-I34 {
            param($Resp, [int]$Status, [string]$Code)
            Assert-Problem $Resp $Status $Code $Code
            Assert-True ($Resp.Raw -cnotmatch $leak) ($Code + ' lo thong tin noi bo: ' + $Resp.Raw)
            Assert-NotEmpty $Resp.Body.type ($Code + ' type')
            Assert-NotEmpty $Resp.Body.title ($Code + ' title')
            if ($Status -ne 422) { Assert-True ($null -eq $Resp.Body.errors) ($Code + ' khong co mang errors') }
            $seen[$Code] = $true
        }

        Check-I34 (Invoke-Api GET '/api/stocktakes/1') 401 'UNAUTHENTICATED'
        $sa = New-I34Sku
        [void](Add-I34Stock $sa 100 'A')
        $lot = Get-I34Lot $sa 'A'
        Check-I34 (New-I34Stocktake @($sa.Id) $staff) 403 'FORBIDDEN'
        Check-I34 (Invoke-Api GET '/api/stocktakes/999999999' -Token $mgr) 404 'NOT_FOUND'
        $creator = New-I34Manager
        $id = [long](New-I34Stocktake @($sa.Id) $creator.Token).Body.id
        Check-I34 (Cancel-I34Doc $id $staff) 403 'PERMISSION_DENIED'
        Check-I34 (Invoke-I34Approve $id $owner) 409 'STOCKTAKE_INCOMPLETE'
        Check-I34 (Add-I34Count $id $sa $lot 10) 422 'NOTE_REQUIRED'
        $rid = Get-I34Rid
        Assert-Status (Add-I34Count $id $sa $lot 100 -Rid $rid) @(201) 'dem hop le'
        Check-I34 (Add-I34Count $id $sa $lot 99 -Rid $rid) 409 'IDEMPOTENCY_CONFLICT'
        $foreign = New-I34Sku
        [void](Add-I34Stock $foreign 10 'A')
        Check-I34 (Add-I34Count $id $foreign (Get-I34Lot $foreign 'A') 10) 422 'LOT_NOT_IN_SCOPE'
        Check-I34 (New-I34Stocktake @($sa.Id) $mgr) 409 'STOCKTAKE_SKU_BUSY'
        Check-I34 (New-I34Stocktake @((New-I34Sku).Id) $mgr) 422 'EMPTY_SCOPE'
        Check-I34 (Invoke-I34Approve $id $owner -Reason 'ab') 422 'VALIDATION_FAILED'
        Assert-Status (Invoke-I34Approve $id $owner) @(200) 'duyet hop le'
        Check-I34 (Invoke-I34Approve $id $owner) 409 'STATE_CONFLICT'
        Check-I34 (Request-I34Rev $id $mgr) 409 'REVERSAL_NOT_ALLOWED'

        $sb = New-I34Sku
        $recB = Add-I34Stock $sb 100 'A'
        Assert-Status (Add-I34Issue $sb 60) @(201) 'xuat 60'
        Check-I34 (Request-I34Rev $recB $mgr) 409 'INSUFFICIENT_STOCK'
        $sc = New-I34Sku
        $recC = Add-I34Stock $sc 10 'A'
        Assert-Status (Request-I34Rev $recC $mgr) @(201) 'yeu cau dao'
        Check-I34 (Request-I34Rev $recC $owner) 409 'REVERSAL_PENDING'

        $sr = New-I34Sku
        [void](Add-I34Stock $sr 100 'A' -AgoMinutes 60)
        $lr = Get-I34Lot $sr 'A'
        $idr = [long](New-I34Stocktake @($sr.Id) $mgr).Body.id
        Assert-Status (Add-I34Count $idr $sr $lr 100) @(201) 'dem 100'
        Assert-Status (Add-I34Issue $sr 1 -Token $mgr -AgoMinutes 5) @(201) 'xuat ghi lui'
        Check-I34 (Invoke-I34Approve $idr $owner) 409 'STOCKTAKE_RETROACTIVE'

        $sh = New-I34Sku
        [void](Add-I34Stock $sh 100 'A')
        $lh = Get-I34Lot $sh 'A'
        $idh = [long](New-I34Stocktake @($sh.Id) $mgr).Body.id
        Assert-Status (Add-I34Count $idh $sh $lh 50 -Note 'dem thieu 50') @(201) 'dem 50'
        Assert-Status (Add-I34Issue $sh 80) @(201) 'xuat 80'
        [void](Add-I34Stock $sh 100 'A')
        Check-I34 (Invoke-I34Approve $idh $owner) 409 'STOCKTAKE_HISTORY_NEGATIVE'

        # STOCKTAKE_CONFLICT: kiem ke duoc duyet SAU phieu goc chan viec duyet dao. Dung hai kiem ke qua API (dem boi STAFF, duyet boi OWNER).
        $sk = New-I34Sku
        $rk = Add-I34Stock $sk 40 'A'
        $lk = Get-I34Lot $sk 'A'
        $rev = Request-I34Rev $rk $mgr
        Assert-Status $rev @(201) 'yeu cau dao truoc kiem ke'
        $ik = [long](New-I34Stocktake @($sk.Id) $mgr).Body.id
        Assert-Status (Add-I34Count $ik $sk $lk 40) @(201) 'dem 40'
        Assert-Status (Invoke-I34Approve $ik $owner) @(200) 'duyet kiem ke'
        Check-I34 (Approve-I34Rev $rev.Body.id $owner) 409 'STOCKTAKE_CONFLICT'

        $expected = @('UNAUTHENTICATED', 'FORBIDDEN', 'PERMISSION_DENIED', 'NOT_FOUND', 'STATE_CONFLICT', 'STOCKTAKE_INCOMPLETE', 'STOCKTAKE_RETROACTIVE', 'STOCKTAKE_HISTORY_NEGATIVE', 'STOCKTAKE_CONFLICT', 'STOCKTAKE_SKU_BUSY', 'EMPTY_SCOPE', 'LOT_NOT_IN_SCOPE', 'NOTE_REQUIRED', 'REVERSAL_PENDING', 'REVERSAL_NOT_ALLOWED', 'INSUFFICIENT_STOCK', 'IDEMPOTENCY_CONFLICT', 'VALIDATION_FAILED')
        foreach ($c in $expected) { Assert-True ($seen.ContainsKey($c)) ('chua kiem tra ma loi ' + $c) }
        Assert-Equal $expected.Count $seen.Count 'so ma loi da kiem tra'
    } -NeedsDb

    Test-Case 'integration34: idempotency cheo giua dao phieu va kiem ke, replay sau khi doi trang thai khong ghi them, va tranh chap song song' {
        $staff = (Get-Actor 'STAFF').Token
        $mgr = (Get-Actor 'MANAGER').Token
        $owner = Get-OwnerToken

        # Idempotency cheo: requestId cua mot thao tac khong dung duoc cho thao tac khac, va yeu cau xung dot khong ghi gi.
        $kinds = @('issue', 'rev-approve', 'rev-request', 'st-approve', 'st-count', 'st-create')
        $pairs = 0
        foreach ($first in $kinds) {
            foreach ($second in $kinds) {
                if ($first -eq $second) { continue }
                $rid = Get-I34Rid
                $pa = Prepare-I34Op $first
                $ok = Invoke-I34Op $pa $rid
                Assert-True (@(200, 201) -contains $ok.Status) ($first + ' lan dau: HTTP ' + $ok.Status)
                $pb = Prepare-I34Op $second
                $snap = Get-I34Snapshot
                $r = Invoke-I34Op $pb $rid
                Assert-Problem $r 409 'IDEMPOTENCY_CONFLICT' ($first + ' -> ' + $second)
                Assert-Equal $snap (Get-I34Snapshot) ($first + ' -> ' + $second + ': xung dot khong duoc ghi gi')
                $pairs++
            }
        }
        Assert-Equal 30 $pairs 'so cap thao tac (6 x 5)'

        # Replay sau khi doi trang thai: tra ket qua da luu, khong them so cai, lich su hay audit.
        $c = New-I34CountedStocktake 100 80
        $r1 = Get-I34Rid
        $cnt = Add-I34Count $c.Id $c.Sku $c.Lot 90 -Rid $r1 -Note 'dem lai lan 2'
        Assert-Status $cnt @(201) 'dem lai'
        $approver = New-I34Manager
        $apRid = Get-I34Rid
        $ap = Invoke-I34Approve $c.Id $approver.Token $apRid 'doi chieu xong'
        Assert-Status $ap @(200) 'duyet'
        Assert-Status (Add-I34Issue $c.Sku 5) @(201) 'xuat sau duyet'
        $snap2 = Get-I34Snapshot
        $rp = Invoke-I34Approve $c.Id $approver.Token $apRid 'doi chieu xong'
        Assert-Status $rp @(200) 'replay duyet'
        Assert-Equal 'true' $rp.Headers['idempotent-replayed'] 'header replay duyet'
        Assert-Equal $ap.Raw $rp.Raw 'replay tra dung ket qua da luu'
        $rpc = Add-I34Count $c.Id $c.Sku $c.Lot 90 -Rid $r1 -Note 'dem lai lan 2'
        Assert-Status $rpc @(200) 'replay dem sau khi duyet'
        Assert-Equal 'true' $rpc.Headers['idempotent-replayed'] 'header replay dem'
        Assert-Equal $cnt.Body.id $rpc.Body.id 'replay dem tra dung lan dem goc'
        Assert-Equal $snap2 (Get-I34Snapshot) 'replay khong ghi gi them'

        # Tranh chap song song qua HTTP that.
        $sa = New-I34Sku
        $rA = Add-I34Stock $sa 10 'A'
        $res = Invoke-ApiParallel -Calls @(
            @{ Method = 'POST'; Path = '/api/reversals'; Token = $mgr; Body = @{ requestId = (Get-I34Rid); documentId = $rA; reason = 'nhap nham' } },
            @{ Method = 'POST'; Path = '/api/reversals'; Token = $owner; Body = @{ requestId = (Get-I34Rid); documentId = $rA; reason = 'nhap nham' } }
        )
        Assert-Equal 1 (@($res | Where-Object { $_.Status -eq 201 }).Count) 'hai yeu cau dao: mot 201'
        Assert-Equal 1 (@($res | Where-Object { $_.Status -eq 409 -and $_.Body.code -eq 'REVERSAL_PENDING' }).Count) 'hai yeu cau dao: mot REVERSAL_PENDING'
        Assert-Equal 1 ([int](Get-DbScalar ('SELECT count(*) FROM documents WHERE reverses_document_id = ' + $rA + " AND status = 'DRAFT'"))) 'dung mot DRAFT dao'

        $p1 = New-I34Sku
        [void](Add-I34Stock $p1 10 'A')
        $p2 = New-I34Sku
        [void](Add-I34Stock $p2 10 'A')
        $p3 = New-I34Sku
        [void](Add-I34Stock $p3 10 'A')
        $ov = Invoke-ApiParallel -Calls @(
            @{ Method = 'POST'; Path = '/api/stocktakes'; Token = $mgr; Body = @{ requestId = (Get-I34Rid); reason = 'kiem ke'; skuIds = @($p1.Id, $p2.Id) } },
            @{ Method = 'POST'; Path = '/api/stocktakes'; Token = $owner; Body = @{ requestId = (Get-I34Rid); reason = 'kiem ke'; skuIds = @($p2.Id, $p3.Id) } }
        )
        Assert-Equal 1 (@($ov | Where-Object { $_.Status -eq 201 }).Count) 'hai dot giao nhau: mot 201'
        Assert-Equal 1 (@($ov | Where-Object { $_.Status -eq 409 -and $_.Body.code -eq 'STOCKTAKE_SKU_BUSY' }).Count) 'hai dot giao nhau: mot STOCKTAKE_SKU_BUSY'
        Assert-Equal 1 ([int](Get-DbScalar ("SELECT count(DISTINCT l.document_id) FROM stocktake_lines l JOIN documents d ON d.id = l.document_id WHERE d.status = 'DRAFT' AND l.sku_id = " + $p2.Id))) 'SKU dung chung nam trong dung mot dot mo'

        $d1 = New-I34CountedStocktake 100 100
        $d2 = New-I34CountedStocktake 100 100
        $a1 = New-I34Manager
        $a2 = New-I34Manager
        $dup = Invoke-ApiParallel -Calls @(
            @{ Method = 'POST'; Path = ('/api/stocktakes/' + $d1.Id + '/approve'); Token = $a1.Token; Body = @{ requestId = (Get-I34Rid); reason = 'duyet dong thoi' } },
            @{ Method = 'POST'; Path = ('/api/stocktakes/' + $d1.Id + '/approve'); Token = $a2.Token; Body = @{ requestId = (Get-I34Rid); reason = 'duyet dong thoi' } }
        )
        Assert-Equal 1 (@($dup | Where-Object { $_.Status -eq 200 }).Count) 'hai nguoi duyet: mot 200'
        Assert-Equal 1 (@($dup | Where-Object { $_.Status -eq 409 -and $_.Body.code -eq 'STATE_CONFLICT' }).Count) 'hai nguoi duyet: mot STATE_CONFLICT'
        Assert-Equal 1 (Get-AuditCount -Action 'APPROVE' -Entity 'document' -EntityId $d1.Id) 'mot audit APPROVE'

        # Duyet kiem ke vs nhap ghi lui cung SKU: hoac rao kiem ke chan phieu nhap, hoac phieu nhap lam viec duyet thanh hoi to; khong bao gio ca hai.
        $ar = Invoke-ApiParallel -Calls @(
            @{ Method = 'POST'; Path = ('/api/stocktakes/' + $d2.Id + '/approve'); Token = $a1.Token; Body = @{ requestId = (Get-I34Rid); reason = 'duyet song song' } },
            @{ Method = 'POST'; Path = '/api/receipts'; Token = $mgr; Body = @{ requestId = (Get-I34Rid); occurredAt = (Get-I34IsoAgo 5); lines = @(@{ skuId = $d2.Sku.Id; unitId = $d2.Sku.Base; enteredQty = 5; lotCode = 'A'; expiryDate = (Get-I34Date 60) }) } }
        )
        $approveRes = $ar[0]
        $receiptRes = $ar[1]
        if ($approveRes.Status -eq 200) {
            Assert-Equal 422 $receiptRes.Status 'duyet thang: phieu nhap ghi lui bi chan'
            Assert-Equal 'POSTED' (Get-I34Status $d2.Id) 'POSTED'
        } else {
            Assert-Equal 409 $approveRes.Status 'phieu nhap thang: duyet bi tu choi'
            Assert-Equal 'STOCKTAKE_RETROACTIVE' $approveRes.Body.code 'duyet thanh hoi to'
            Assert-Equal 201 $receiptRes.Status 'phieu nhap thang'
            Assert-Equal 'DRAFT' (Get-I34Status $d2.Id) 'van DRAFT'
        }
    } -NeedsDb
}
