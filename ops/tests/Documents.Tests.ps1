# Suite Documents (3.3.3b): danh sach phieu GET /api/documents. Chi dung ky tu ASCII (PowerShell 5.1).
# Moi vai tro duoc xem; loc type/status nhieu gia tri; skuId+lotId phai khop cung mot dong; phan trang; validation 422; khong lo gia nhap.
Register-Suite -Name 'Documents' -Kind 'Api' -Order 84 -Description 'Danh sach phieu: bo loc, phan trang, validation, khop cung dong' -Body {
    $ctx = $global:SiCtx

    function Get-IsoAgo {
        param([double]$Hours)
        return (Get-Date).ToUniversalTime().AddHours(-$Hours).ToString("yyyy-MM-dd'T'HH:mm:ss.ffffff'Z'")
    }
    function Get-VnDate {
        param([int]$Days = 0)
        return [DateTime]::UtcNow.AddHours(7).AddDays($Days).ToString('yyyy-MM-dd')
    }
    function New-DSku {
        $sk = New-TestSku @{ trackExpiry = $true }
        $base = [long](Get-DbScalar ("SELECT id FROM sku_units WHERE sku_id = " + $sk.Id + " AND factor = 1"))
        return @{ Id = $sk.Id; Base = $base }
    }
    function New-RLine {
        param($Sku, [long]$Qty, [string]$Lot, $Cost = $null)
        $l = @{ skuId = $Sku.Id; unitId = $Sku.Base; enteredQty = $Qty; lotCode = $Lot; expiryDate = (Get-VnDate 60) }
        if ($null -ne $Cost) { $l.unitCost = $Cost }
        return $l
    }
    # Phieu nhap (MANAGER). $AgoHours > 0: nhap lui. Tra id phieu.
    function Add-Receipt {
        param([object[]]$Lines, [double]$AgoHours = 0)
        $b = @{ requestId = [guid]::NewGuid().ToString(); lines = @($Lines) }
        if ($AgoHours -gt 0) { $b.occurredAt = Get-IsoAgo $AgoHours }
        $r = Invoke-Api POST '/api/receipts' -Token (Get-Actor 'MANAGER').Token -Body $b
        Assert-Status $r @(201) 'nhap'
        return [long]$r.Body.id
    }
    function Get-LotId { param($Sku, [string]$Code) return [long](Get-DbScalar ("SELECT id FROM lots WHERE sku_id = " + $Sku.Id + " AND lot_code = '" + $Code + "'")) }
    function Get-List {
        param([string]$Query, [string]$Role = 'STAFF')
        $tok = if ($Role -eq 'OWNER') { Get-OwnerToken } else { (Get-Actor $Role).Token }
        $r = Invoke-Api GET ('/api/documents' + $Query) -Token $tok
        Assert-Status $r @(200) ('list ' + $Query)
        return $r
    }
    function Get-Ids { param($Resp) $a = @(@($Resp.Body.items) | ForEach-Object { [long]$_.id }); return ,$a }

    Test-Case 'documents: moi vai tro xem duoc danh sach, khong token -> 401, muc khong chua dong hang va gia nhap' {
        $s = New-DSku
        $id = Add-Receipt @((New-RLine $s 100 'A' 5151515))
        foreach ($role in @('OWNER', 'MANAGER', 'STAFF')) {
            $r = Get-List ('?skuId=' + $s.Id) $role
            Assert-Equal 1 (Get-Ids $r).Count ('so phieu ' + $role)
            Assert-Equal $id (Get-Ids $r)[0] ('id ' + $role)
            Assert-Equal 1 $r.Body.totalItems ('totalItems ' + $role)
            Assert-Equal 1 $r.Body.items[0].lineCount 'lineCount'
            Assert-Equal 'RECEIPT' $r.Body.items[0].type 'type'
            Assert-Equal 'POSTED' $r.Body.items[0].status 'status'
            Assert-NotEmpty $r.Body.items[0].locationCode 'locationCode'
            Assert-NotEmpty $r.Body.items[0].createdBy.fullName 'createdBy'
            Assert-True ($r.Raw -notmatch '5151515|unitCost|"lines"') ('khong lo gia nhap/dong hang ' + $role)
        }
        Assert-Problem (Invoke-Api GET ('/api/documents?skuId=' + $s.Id)) 401 'UNAUTHENTICATED' 'khong token'
    }

    Test-Case 'documents: type va status nhieu gia tri, thu tu moi nhat truoc, WASTE co ly do' {
        $s = New-DSku
        $rec = Add-Receipt @((New-RLine $s 100 'A')) 3
        $lot = Get-LotId $s 'A'
        $iss = Invoke-Api POST '/api/issues' -Token (Get-Actor 'MANAGER').Token -Body @{ requestId = [guid]::NewGuid().ToString(); occurredAt = (Get-IsoAgo 2); lines = @(@{ skuId = $s.Id; unitId = $s.Base; enteredQty = 10 }) }
        Assert-Status $iss @(201) 'xuat'
        $ws = Invoke-Api POST '/api/wastes' -Token (Get-Actor 'MANAGER').Token -Body @{ requestId = [guid]::NewGuid().ToString(); occurredAt = (Get-IsoAgo 1); reason = 'do vo chai'; lines = @(@{ skuId = $s.Id; unitId = $s.Base; enteredQty = 5; lotId = $lot }) }
        Assert-Status $ws @(201) 'huy'
        $all = Get-Ids (Get-List ('?skuId=' + $s.Id))
        Assert-Equal ($ws.Body.id.ToString() + ',' + $iss.Body.id + ',' + $rec) ($all -join ',') 'thu tu moi nhat truoc'
        Assert-Equal ($ws.Body.id.ToString() + ',' + $rec) ((Get-Ids (Get-List ('?skuId=' + $s.Id + '&type=RECEIPT,WASTE'))) -join ',') 'type nhieu gia tri'
        Assert-Equal ([string]$iss.Body.id) ((Get-Ids (Get-List ('?skuId=' + $s.Id + '&type=ISSUE'))) -join ',') 'type ISSUE'
        Assert-Equal 3 (Get-Ids (Get-List ('?skuId=' + $s.Id + '&status=POSTED,REVERSED'))).Count 'status nhieu gia tri'
        Assert-Equal 0 (Get-List ('?skuId=' + $s.Id + '&status=DRAFT,CANCELLED')).Body.totalItems 'khong co DRAFT/CANCELLED'
        $w = Get-List ('?skuId=' + $s.Id + '&type=WASTE')
        Assert-Equal 'do vo chai' $w.Body.items[0].reason 'ly do huy'
    }

    Test-Case 'documents: skuId va lotId phai khop tren CUNG mot dong phieu' {
        $a = New-DSku
        $b = New-DSku
        $doc = Add-Receipt @((New-RLine $a 5 'LA'), (New-RLine $b 5 'LB'))
        $lotA = Get-LotId $a 'LA'
        $lotB = Get-LotId $b 'LB'
        Assert-Equal $doc ((Get-Ids (Get-List ('?skuId=' + $a.Id + '&lotId=' + $lotA))) -join ',') 'sku A + lo A'
        Assert-Equal $doc ((Get-Ids (Get-List ('?skuId=' + $b.Id + '&lotId=' + $lotB))) -join ',') 'sku B + lo B'
        $cross = Get-List ('?skuId=' + $a.Id + '&lotId=' + $lotB)
        Assert-Equal 0 $cross.Body.totalItems 'sku A + lo B (khac dong) khong khop'
        Assert-Equal 0 (Get-Ids $cross).Count 'khong co muc nao'
        Assert-Equal $doc ((Get-Ids (Get-List ('?lotId=' + $lotB))) -join ',') 'chi theo lo'
    }

    Test-Case 'documents: phan trang - cac trang noi lai du, khong lap, totalItems/totalPages dung' {
        $s = New-DSku
        $made = @()
        foreach ($h in 5, 4, 3, 2, 1) { $made += (Add-Receipt @((New-RLine $s 10 ('L' + $h))) $h) }
        [array]::Reverse($made)
        $p0 = Get-List ('?skuId=' + $s.Id + '&size=2&page=0')
        $p1 = Get-List ('?skuId=' + $s.Id + '&size=2&page=1')
        $p2 = Get-List ('?skuId=' + $s.Id + '&size=2&page=2')
        $p3 = Get-List ('?skuId=' + $s.Id + '&size=2&page=3')
        $joined = @((Get-Ids $p0) + (Get-Ids $p1) + (Get-Ids $p2))
        Assert-Equal ($made -join ',') ($joined -join ',') 'thu tu va day du qua cac trang'
        Assert-Equal 5 $p0.Body.totalItems 'totalItems'
        Assert-Equal 3 $p0.Body.totalPages 'totalPages'
        Assert-Equal 2 $p0.Body.size 'size'
        Assert-Equal 1 $p1.Body.page 'page'
        Assert-Equal 0 (Get-Ids $p3).Count 'trang vuot qua'
        Assert-Equal 5 $p3.Body.totalItems 'totalItems o trang vuot qua'
    }

    Test-Case 'documents: tham so khong hop le -> 422 VALIDATION_FAILED theo tung truong, khong ghi gi' {
        $docs = [long](Get-DbScalar 'SELECT count(*) FROM documents')
        $cases = @(
            @('?size=101', 'size'), @('?size=0', 'size'), @('?page=-1', 'page'), @('?page=x', 'page'),
            @('?type=SALE', 'type'), @('?type=STOCKTAKE', 'type'), @('?status=DONE', 'status'), @('?type=RECEIPT,,', 'type'),
            @('?skuId=abc', 'skuId'), @('?skuId=0', 'skuId'), @('?lotId=-1', 'lotId'), @('?createdBy=1.5', 'createdBy'),
            @('?from=2026-13-40', 'from'), @('?to=hom-nay', 'to'), @('?from=2026-12-11&to=2026-12-10', 'from')
        )
        foreach ($c in $cases) {
            $r = Invoke-Api GET ('/api/documents' + $c[0]) -Token (Get-Actor 'STAFF').Token
            Assert-Problem $r 422 'VALIDATION_FAILED' $c[0]
            Assert-FieldError $r $c[1]
        }
        $many = Invoke-Api GET '/api/documents?size=500&page=-1&type=x&skuId=y' -Token (Get-Actor 'STAFF').Token
        Assert-Problem $many 422 'VALIDATION_FAILED' 'nhieu loi'
        foreach ($fld in 'size', 'page', 'type', 'skuId') { Assert-FieldError $many $fld }
        Assert-Equal $docs ([long](Get-DbScalar 'SELECT count(*) FROM documents')) 'khong tao phieu'
        Assert-Status (Invoke-Api GET '/api/documents?size=100&page=0' -Token (Get-Actor 'STAFF').Token) @(200) 'size=100 hop le'
    }

    Test-Case 'documents: loc theo ngay (gio Viet Nam) va nguoi tao; lo SKU vo hieu van tra cuu duoc' {
        $s = New-DSku
        $old = Add-Receipt @((New-RLine $s 10 'OLD')) 30
        $new = Add-Receipt @((New-RLine $s 5 'NEW'))
        Assert-Equal ([string]$old) ((Get-Ids (Get-List ('?skuId=' + $s.Id + '&to=' + (Get-VnDate -1)))) -join ',') 'to = hom qua chi con phieu cu'
        Assert-Equal ([string]$new) ((Get-Ids (Get-List ('?skuId=' + $s.Id + '&from=' + (Get-VnDate 0)))) -join ',') 'from = hom nay chi con phieu moi'
        Assert-Equal 0 (Get-List ('?skuId=' + $s.Id + '&from=' + (Get-VnDate 1))).Body.totalItems 'tuong lai khong co'
        $mgr = [long](Get-DbScalar ("SELECT created_by FROM documents WHERE id = " + $new))
        Assert-Equal 2 (Get-Ids (Get-List ('?skuId=' + $s.Id + '&createdBy=' + $mgr) 'OWNER')).Count 'loc theo nguoi tao'
        Assert-Equal 0 (Get-List ('?skuId=' + $s.Id + '&createdBy=999999999') 'OWNER').Body.totalItems 'nguoi tao khong ton tai'
        Assert-Status (Invoke-Api POST ('/api/skus/' + $s.Id + '/deactivate') -Token (Get-Actor 'MANAGER').Token) @(200) 'vo hieu SKU'
        Assert-Equal 2 (Get-Ids (Get-List ('?skuId=' + $s.Id))).Count 'SKU vo hieu van con phieu'
    }
}
