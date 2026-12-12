# Suite StocktakeApprovals (3.4.3): duyet va ghi so kiem ke (POST /api/stocktakes/{id}/approve). Chi dung ky tu ASCII (PowerShell 5.1).
# Quyen: OWNER/MANAGER; nguoi tung dem (ke ca so dem bi ghi de) khong duoc duyet; nguoi tao chua tung dem duoc duyet.
# Chay cung Order 87 voi Reversals va Stocktakes (xep theo ten), truoc Performance (88) va Invariants (89).
Register-Suite -Name 'StocktakeApprovals' -Kind 'Api' -Order 87 -Description 'Duyet kiem ke: ghi so chenh lech, dieu kien, idempotency, hoi to, ton lich su' -Body {

    function Get-AprDate {
        param([int]$Days = 0)
        return [DateTime]::UtcNow.AddHours(7).AddDays($Days).ToString('yyyy-MM-dd')
    }
    function Get-AprIsoAgo {
        param([int]$Minutes)
        return [DateTime]::UtcNow.AddMinutes(-$Minutes).ToString('yyyy-MM-ddTHH:mm:ss.fffZ')
    }
    function New-AprSku {
        $sk = New-TestSku @{ trackExpiry = $true }
        $base = [long](Get-DbScalar ("SELECT id FROM sku_units WHERE sku_id = " + $sk.Id + " AND factor = 1"))
        return @{ Id = $sk.Id; Base = $base }
    }
    function Add-AprStock {
        param($Sku, [long]$Qty, [string]$Lot = 'A', [int]$AgoMinutes = 0)
        $b = @{ requestId = [guid]::NewGuid().ToString(); lines = @(@{ skuId = $Sku.Id; unitId = $Sku.Base; enteredQty = $Qty; lotCode = $Lot; expiryDate = (Get-AprDate 60) }) }
        if ($AgoMinutes -gt 0) { $b.occurredAt = Get-AprIsoAgo $AgoMinutes }
        $r = Invoke-Api POST '/api/receipts' -Token (Get-Actor 'MANAGER').Token -Body $b
        Assert-Status $r @(201) ('nhap ' + $Lot)
    }
    function Add-AprIssue {
        param($Sku, [long]$Qty)
        $b = @{ requestId = [guid]::NewGuid().ToString(); lines = @(@{ skuId = $Sku.Id; unitId = $Sku.Base; enteredQty = $Qty }) }
        $r = Invoke-Api POST '/api/issues' -Token (Get-Actor 'STAFF').Token -Body $b
        Assert-Status $r @(201) 'xuat'
    }
    function Get-AprLot { param($Sku, [string]$Lot) return [long](Get-DbScalar ("SELECT id FROM lots WHERE sku_id = " + $Sku.Id + " AND lot_code = '" + $Lot + "'")) }
    function Get-AprQty { param([long]$LotId) return [long](Get-DbScalar ('SELECT coalesce(sum(quantity), 0) FROM stock_balances WHERE lot_id = ' + $LotId)) }
    function Get-AprDocStatus { param([long]$Id) return [string](Get-DbScalar ('SELECT status FROM documents WHERE id = ' + $Id)) }
    function Get-AprMoves { param([long]$Id) return [int](Get-DbScalar ('SELECT count(*) FROM stock_movements WHERE document_id = ' + $Id)) }
    function New-AprStocktake {
        param($Sku)
        $r = Invoke-Api POST '/api/stocktakes' -Token (Get-Actor 'MANAGER').Token -Body @{ requestId = [guid]::NewGuid().ToString(); reason = 'kiem ke dinh ky'; skuIds = @($Sku.Id) }
        Assert-Status $r @(201) 'tao dot'
        return [long]$r.Body.id
    }
    function Add-AprCount {
        param([long]$Id, $Sku, [long]$LotId, [long]$Qty, [string]$Token = ((Get-Actor 'STAFF').Token), [string]$Note = '')
        $b = @{ requestId = [guid]::NewGuid().ToString(); lotId = $LotId; unitId = $Sku.Base; enteredQty = $Qty }
        if ($Note) { $b.note = $Note }
        $r = Invoke-Api POST ('/api/stocktakes/' + $Id + '/counts') -Token $Token -Body $b
        Assert-Status $r @(201) 'dem'
    }
    function Invoke-Approve {
        param([long]$Id, [string]$Token = ((Get-Actor 'MANAGER').Token), [string]$Rid = ([guid]::NewGuid().ToString()), [string]$Reason = 'da doi chieu thuc te')
        $b = @{ requestId = $Rid }
        if ($Reason) { $b.reason = $Reason }
        return (Invoke-Api POST ('/api/stocktakes/' + $Id + '/approve') -Token $Token -Body $b)
    }

    Test-Case 'approvals: duyet ghi dung chenh lech vao so cai (occurred_at = counted_at), dong bang nhau khong co bien dong, mot audit APPROVE va mot POST' {
        $s = New-AprSku
        Add-AprStock $s 100 'A'
        Add-AprStock $s 100 'B'
        $id = New-AprStocktake $s
        $a = Get-AprLot $s 'A'; $b = Get-AprLot $s 'B'
        Add-AprCount $id $s $a 90
        Add-AprCount $id $s $b 100
        $r = Invoke-Approve $id
        Assert-Status $r @(200) 'duyet'
        Assert-Equal 'POSTED' $r.Body.status 'status'
        Assert-Equal 1 $r.Body.approval.summary.adjusted 'adjusted'
        Assert-Equal 1 $r.Body.approval.summary.unchanged 'unchanged'
        Assert-Equal 'da doi chieu thuc te' $r.Body.approval.reason 'ly do duyet'
        Assert-Equal 1 (Get-AprMoves $id) 'so bien dong'
        Assert-Equal '-10' ([long](Get-DbScalar ('SELECT qty_delta FROM stock_movements WHERE document_id = ' + $id))) 'delta'
        Assert-Equal 0 ([int](Get-DbScalar ('SELECT count(*) FROM stock_movements m JOIN stocktake_lines l ON l.document_id = m.document_id AND l.lot_id = m.lot_id WHERE m.document_id = ' + $id + ' AND m.occurred_at <> l.counted_at'))) 'occurred_at = counted_at'
        Assert-Equal 90 (Get-AprQty $a) 'ton lo A'
        Assert-Equal 'POSTED' (Get-AprDocStatus $id) 'phieu POSTED'
        Assert-Equal 1 (Get-AuditCount -Action 'APPROVE' -Entity 'document' -EntityId $id) 'audit APPROVE'
        Assert-Equal 1 (Get-AuditCount -Action 'POST' -Entity 'document' -EntityId $id) 'audit POST'
        $v = Invoke-Api GET ('/api/stocktakes/' + $id) -Token (Get-Actor 'STAFF').Token
        Assert-Equal 'POSTED' $v.Body.status 'view POSTED'
        Assert-Equal 1 $v.Body.approval.summary.adjusted 'view approval'
    } -NeedsDb

    Test-Case 'approvals: kiem ke khong chenh lech van duyet duoc (POSTED, khong bien dong, co audit APPROVE)' {
        $s = New-AprSku
        Add-AprStock $s 50 'A'
        $id = New-AprStocktake $s
        Add-AprCount $id $s (Get-AprLot $s 'A') 50
        $r = Invoke-Approve $id -Token (Get-OwnerToken)
        Assert-Status $r @(200) 'duyet'
        Assert-Equal 0 (Get-AprMoves $id) 'khong bien dong'
        Assert-Equal 'POSTED' (Get-AprDocStatus $id) 'POSTED'
        Assert-Equal 1 (Get-AuditCount -Action 'APPROVE' -Entity 'document' -EntityId $id) 'audit APPROVE'
    } -NeedsDb

    Test-Case 'approvals: con dong chua dem hoac lo chua co dong -> 409 STOCKTAKE_INCOMPLETE, chua dem khong bi coi la 0' {
        $s = New-AprSku
        Add-AprStock $s 100 'A'
        Add-AprStock $s 100 'B'
        $id = New-AprStocktake $s
        Add-AprCount $id $s (Get-AprLot $s 'A') 100
        Assert-Problem (Invoke-Approve $id) 409 'STOCKTAKE_INCOMPLETE' 'dong chua dem'
        Assert-Equal 0 (Get-AprMoves $id) 'khong bien dong'
        Assert-Equal 'DRAFT' (Get-AprDocStatus $id) 'van DRAFT'
        Add-AprCount $id $s (Get-AprLot $s 'B') 100
        Add-AprStock $s 7 'N'
        Assert-Problem (Invoke-Approve $id) 409 'STOCKTAKE_INCOMPLETE' 'lo chua co dong'
        Add-AprCount $id $s (Get-AprLot $s 'N') 7
        Assert-Status (Invoke-Approve $id) @(200) 'du dong'
    } -NeedsDb

    Test-Case 'approvals: nguoi tung dem khong duoc duyet (ke ca so dem bi ghi de), nguoi khac duoc' {
        $s = New-AprSku
        Add-AprStock $s 100 'A'
        $id = New-AprStocktake $s
        $lot = Get-AprLot $s 'A'
        $u1 = New-TestUser 'MANAGER' 'apr'
        $u2 = New-TestUser 'MANAGER' 'apr'
        $t1 = Get-UserToken $u1
        $t2 = Get-UserToken $u2
        Add-AprCount $id $s $lot 100 -Token $t1
        Add-AprCount $id $s $lot 100 -Token $t2
        Assert-Problem (Invoke-Approve $id -Token $t1) 403 'PERMISSION_DENIED' 'nguoi dem bi ghi de'
        Assert-Problem (Invoke-Approve $id -Token $t2) 403 'PERMISSION_DENIED' 'nguoi dem cuoi'
        Assert-Equal 'DRAFT' (Get-AprDocStatus $id) 'van DRAFT'
        Assert-Status (Invoke-Approve $id -Token (Get-OwnerToken)) @(200) 'nguoi chua dem duyet'
    } -NeedsDb

    Test-Case 'approvals: quyen, kiem tra hinh thuc va trang thai' {
        $s = New-AprSku
        Add-AprStock $s 100 'A'
        $id = New-AprStocktake $s
        Add-AprCount $id $s (Get-AprLot $s 'A') 100
        Assert-Problem (Invoke-Approve $id -Token (Get-Actor 'STAFF').Token) 403 'FORBIDDEN' 'STAFF'
        $r0 = Invoke-Api POST ('/api/stocktakes/' + $id + '/approve') -Body @{ requestId = [guid]::NewGuid().ToString(); reason = 'da doi chieu' }
        Assert-Status $r0 @(401) 'khong token'
        Assert-Status (Invoke-Approve 999999999) @(404) 'id khong ton tai'
        $rec = [long](Get-DbScalar "SELECT id FROM documents WHERE doc_type = 'RECEIPT' ORDER BY id DESC LIMIT 1")
        Assert-Status (Invoke-Approve $rec) @(404) 'phieu khong phai kiem ke'
        $short = Invoke-Approve $id -Reason 'ab'
        Assert-Problem $short 422 'VALIDATION_FAILED' 'ly do ngan'
        Assert-FieldError $short 'reason'
        $none = Invoke-Api POST ('/api/stocktakes/' + $id + '/approve') -Token (Get-Actor 'MANAGER').Token -Body @{ reason = 'da doi chieu' }
        Assert-FieldError $none 'requestId'
        Assert-Status (Invoke-Approve $id) @(200) 'duyet'
        Assert-Problem (Invoke-Approve $id) 409 'STATE_CONFLICT' 'duyet lai bang requestId moi'
        $s3 = New-AprSku
        Add-AprStock $s3 5 'A'
        $c = New-AprStocktake $s3
        Assert-Status (Invoke-Api POST ('/api/documents/' + $c + '/cancel') -Token (Get-OwnerToken) -Body @{ reason = 'tao nham' }) @(200) 'huy'
        Assert-Problem (Invoke-Approve $c) 409 'STATE_CONFLICT' 'duyet dot da huy'
    } -NeedsDb

    Test-Case 'approvals: gui lai cung requestId -> 200 + Idempotent-Replayed, cung noi dung, khong them so cai hay audit; noi dung/actor khac -> 409' {
        $s = New-AprSku
        Add-AprStock $s 100 'A'
        $id = New-AprStocktake $s
        Add-AprCount $id $s (Get-AprLot $s 'A') 80 -Note 'thieu 20 chai'
        $rid = [guid]::NewGuid().ToString()
        $first = Invoke-Approve $id -Rid $rid
        Assert-Status $first @(200) 'lan dau'
        $moves = [long](Get-DbScalar 'SELECT count(*) FROM stock_movements')
        $again = Invoke-Approve $id -Rid $rid
        Assert-Status $again @(200) 'gui lai'
        Assert-Equal 'true' $again.Headers['idempotent-replayed'] 'Idempotent-Replayed'
        Assert-Equal $first.Raw $again.Raw 'cung phan hoi'
        Assert-Equal $moves ([long](Get-DbScalar 'SELECT count(*) FROM stock_movements')) 'khong them bien dong'
        Assert-Equal 1 (Get-AuditCount -Action 'APPROVE' -Entity 'document' -EntityId $id) 'audit APPROVE'
        Assert-Problem (Invoke-Approve $id -Rid $rid -Reason 'ly do khac han') 409 'IDEMPOTENCY_CONFLICT' 'ly do khac'
        Assert-Problem (Invoke-Approve $id -Rid $rid -Token (Get-OwnerToken)) 409 'IDEMPOTENCY_CONFLICT' 'actor khac'
    } -NeedsDb

    Test-Case 'approvals: phieu ghi lui sau luc dem -> 409 STOCKTAKE_RETROACTIVE, dem lai xong duyet duoc' {
        $s = New-AprSku
        Add-AprStock $s 100 'A'
        $id = New-AprStocktake $s
        $lot = Get-AprLot $s 'A'
        Add-AprCount $id $s $lot 100
        Add-AprStock $s 5 'A' -AgoMinutes 30
        Assert-Problem (Invoke-Approve $id) 409 'STOCKTAKE_RETROACTIVE' 'ghi lui'
        Assert-Equal 0 (Get-AprMoves $id) 'khong bien dong'
        Add-AprCount $id $s $lot 105
        Assert-Status (Invoke-Approve $id) @(200) 'sau khi dem lai'
        Assert-Equal 105 (Get-AprQty $lot) 'ton sau duyet'
    } -NeedsDb

    Test-Case 'approvals: dieu chinh lam ton lich su am (ton hien tai van khong am) -> 409 STOCKTAKE_HISTORY_NEGATIVE, dem lai xong duyet duoc' {
        $s = New-AprSku
        Add-AprStock $s 100 'A'
        $id = New-AprStocktake $s
        $lot = Get-AprLot $s 'A'
        Add-AprCount $id $s $lot 50 -Note 'dem thieu 50'
        Add-AprIssue $s 80
        Add-AprStock $s 100 'A'
        Assert-Equal 120 (Get-AprQty $lot) 'ton hien tai'
        $r = Invoke-Approve $id
        Assert-Problem $r 409 'STOCKTAKE_HISTORY_NEGATIVE' 'ton lich su am'
        Assert-Equal 0 (Get-AprMoves $id) 'khong bien dong'
        Assert-Equal 'DRAFT' (Get-AprDocStatus $id) 'van DRAFT'
        Add-AprCount $id $s $lot 70 -Note 'dem lai sau khi nhap them'
        Assert-Status (Invoke-Approve $id) @(200) 'sau khi dem lai'
        Assert-Equal 70 (Get-AprQty $lot) 'ton sau duyet'
    } -NeedsDb

    Test-Case 'approvals: song song - hai nguoi duyet cung luc chi mot thanh cong; cung requestId ba lan chi ghi mot lan' {
        $s = New-AprSku
        Add-AprStock $s 100 'A'
        $id = New-AprStocktake $s
        Add-AprCount $id $s (Get-AprLot $s 'A') 80 -Note 'thieu 20 chai'
        $two = Invoke-ApiParallel @(
            @{ Method = 'POST'; Path = ('/api/stocktakes/' + $id + '/approve'); Token = (Get-Actor 'MANAGER').Token; Body = @{ requestId = [guid]::NewGuid().ToString(); reason = 'duyet song song 1' } },
            @{ Method = 'POST'; Path = ('/api/stocktakes/' + $id + '/approve'); Token = (Get-OwnerToken); Body = @{ requestId = [guid]::NewGuid().ToString(); reason = 'duyet song song 2' } }
        )
        Assert-Equal 1 @($two | Where-Object { $_.Status -eq 200 }).Count 'so 200'
        Assert-Equal 1 @($two | Where-Object { $_.Status -eq 409 -and $_.Body.code -eq 'STATE_CONFLICT' }).Count 'so 409'
        Assert-Equal 1 (Get-AprMoves $id) 'chi mot bien dong'
        Assert-Equal 1 (Get-AuditCount -Action 'APPROVE' -Entity 'document' -EntityId $id) 'chi mot audit APPROVE'

        $s2 = New-AprSku
        Add-AprStock $s2 100 'A'
        $id2 = New-AprStocktake $s2
        Add-AprCount $id2 $s2 (Get-AprLot $s2 'A') 80 -Note 'thieu 20 chai'
        $rid = [guid]::NewGuid().ToString()
        $call = @{ Method = 'POST'; Path = ('/api/stocktakes/' + $id2 + '/approve'); Token = (Get-Actor 'MANAGER').Token; Body = @{ requestId = $rid; reason = 'duyet cung requestId' } }
        $three = Invoke-ApiParallel @($call, $call, $call)
        Assert-Equal 3 @($three | Where-Object { $_.Status -eq 200 }).Count 'ca ba 200'
        Assert-Equal 2 @($three | Where-Object { $_.Headers['idempotent-replayed'] -eq 'true' }).Count 'hai replay'
        Assert-Equal 1 (Get-AprMoves $id2) 'chi mot bien dong'
        Assert-Equal 1 (Get-AuditCount -Action 'APPROVE' -Entity 'document' -EntityId $id2) 'chi mot audit APPROVE'
    } -NeedsDb
}
