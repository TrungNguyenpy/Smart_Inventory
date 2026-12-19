# Suite Receipts (3.3.1): nhap kho, ton dau ky, preview, xem phieu. Chi dung ky tu ASCII (PowerShell 5.1).
# Quyen: RECEIPT moi vai tro; OPENING chi OWNER/MANAGER. Gia nhap (unitCost) chi OWNER/MANAGER thay.
Register-Suite -Name 'Receipts' -Kind 'Api' -Order 80 -Description 'Nhap kho, ton dau ky, idempotency, an gia nhap' -Body {
    $ctx = $global:SiCtx
    $exp = (Get-Date).AddDays(400).ToString('yyyy-MM-dd')

    # SKU co don vi 'thung' = 12000 ml. Tra ve @{ Id; Box; Base }.
    function New-ReceiptSku {
        param([bool]$TrackExpiry = $true)
        $sk = New-TestSku @{ trackExpiry = $TrackExpiry }
        $u = Invoke-Api POST ('/api/skus/' + $sk.Id + '/units') -Token (Get-OwnerToken) -Body @{ code = 'thung'; factor = 12000 }
        Assert-Status $u @(201) 'tao don vi thung'
        $box = [long](Get-DbScalar ("SELECT id FROM sku_units WHERE sku_id = " + $sk.Id + " AND code = 'thung'"))
        $base = [long](Get-DbScalar ("SELECT id FROM sku_units WHERE sku_id = " + $sk.Id + " AND factor = 1"))
        return @{ Id = $sk.Id; Box = $box; Base = $base }
    }
    function New-RLine {
        param($Sku, $Qty = 1, $Lot = $null, $Expiry = $exp, $Cost = $null, $Unit = $null)
        $l = @{ skuId = $Sku.Id; unitId = $(if ($Unit) { $Unit } else { $Sku.Box }); enteredQty = $Qty }
        if ($Lot) { $l.lotCode = $Lot }
        if ($Expiry) { $l.expiryDate = $Expiry }
        if ($null -ne $Cost) { $l.unitCost = $Cost }
        return $l
    }
    function New-RBody {
        param([object[]]$Lines, [string]$Rid = ([guid]::NewGuid().ToString()), [hashtable]$Extra = @{})
        $b = @{ requestId = $Rid; lines = @($Lines) }
        foreach ($k in $Extra.Keys) { $b[$k] = $Extra[$k] }
        return $b
    }
    function Get-SkuBalance { param($Sku) return [long](Get-DbScalar ('SELECT coalesce(sum(quantity), 0) FROM stock_balances WHERE sku_id = ' + $Sku.Id)) }

    Test-Case 'receipts: nhap 12 thung -> 201 + Location, quy doi 144000 ml, ton va so cai khop, audit POST' {
        $s = New-ReceiptSku
        $r = Invoke-Api POST '/api/receipts' -Token (Get-Actor 'STAFF').Token -Body (New-RBody @((New-RLine $s 12)))
        Assert-Status $r @(201) 'nhap kho'
        Assert-Equal 'POSTED' $r.Body.status 'status'
        Assert-Equal 'RECEIPT' $r.Body.type 'type'
        Assert-Equal ('/api/documents/' + $r.Body.id) $r.Headers['location'] 'Location'
        Assert-Equal 144000 $r.Body.lines[0].baseQty 'baseQty'
        Assert-Equal 144000 (Get-SkuBalance $s) 'ton kho'
        Assert-Equal 144000 ([long](Get-DbScalar ('SELECT sum(qty_delta) FROM stock_movements WHERE sku_id = ' + $s.Id))) 'so cai'
        Assert-Equal 1 (Get-AuditCount -Action 'POST' -Entity 'document' -EntityId $r.Body.id) 'audit POST'
    }

    Test-Case 'receipts: gui lai cung requestId va noi dung -> 200 + Idempotent-Replayed, khong ghi them' {
        $s = New-ReceiptSku
        $b = New-RBody @((New-RLine $s 1))
        $first = Invoke-Api POST '/api/receipts' -Token (Get-Actor 'MANAGER').Token -Body $b
        Assert-Status $first @(201) 'lan dau'
        $again = Invoke-Api POST '/api/receipts' -Token (Get-Actor 'MANAGER').Token -Body $b
        Assert-Status $again @(200) 'gui lai'
        Assert-Equal 'true' $again.Headers['idempotent-replayed'] 'header replay'
        Assert-Equal $first.Body.id $again.Body.id 'cung phieu'
        Assert-Equal 12000 (Get-SkuBalance $s) 'ton khong doi'
    }

    Test-Case 'receipts: requestId dung lai voi actor khac, loai phieu khac, occurredAt khac hoac noi dung khac -> 409 IDEMPOTENCY_CONFLICT' {
        $s = New-ReceiptSku
        $rid = [guid]::NewGuid().ToString()
        $line = New-RLine $s 1
        Assert-Status (Invoke-Api POST '/api/receipts' -Token (Get-Actor 'MANAGER').Token -Body (New-RBody @($line) $rid)) @(201) 'lan dau'
        Assert-Problem (Invoke-Api POST '/api/receipts' -Token (Get-Actor 'STAFF').Token -Body (New-RBody @($line) $rid)) 409 'IDEMPOTENCY_CONFLICT' 'actor khac'
        Assert-Problem (Invoke-Api POST '/api/openings' -Token (Get-Actor 'MANAGER').Token -Body (New-RBody @($line) $rid)) 409 'IDEMPOTENCY_CONFLICT' 'loai phieu khac'
        $t = (Get-Date).ToUniversalTime().AddMinutes(-1).ToString("yyyy-MM-dd'T'HH:mm:ss'Z'")
        Assert-Problem (Invoke-Api POST '/api/receipts' -Token (Get-Actor 'MANAGER').Token -Body (New-RBody @($line) $rid @{ occurredAt = $t })) 409 'IDEMPOTENCY_CONFLICT' 'them occurredAt'
        Assert-Problem (Invoke-Api POST '/api/receipts' -Token (Get-Actor 'MANAGER').Token -Body (New-RBody @((New-RLine $s 2)) $rid)) 409 'IDEMPOTENCY_CONFLICT' 'noi dung khac'
        Assert-Equal 12000 (Get-SkuBalance $s) 'ton khong doi'
    }

    Test-Case 'receipts: nhieu dong cung SKU trong mot phieu giu nguyen, ton bang tong cac dong' {
        $s = New-ReceiptSku
        $r = Invoke-Api POST '/api/receipts' -Token (Get-Actor 'STAFF').Token -Body (New-RBody @((New-RLine $s 1), (New-RLine $s 1), (New-RLine $s 3 -Unit $s.Base)))
        Assert-Status $r @(201) 'nhieu dong cung SKU'
        Assert-Equal 3 @($r.Body.lines).Count 'so dong'
        Assert-Equal 24003 (Get-SkuBalance $s) 'ton kho'
    }

    Test-Case 'receipts: so luong quy doi ra so le don vi goc -> 422, khong ghi gi' {
        $s = New-ReceiptSku
        $r = Invoke-Api POST '/api/receipts' -Token (Get-Actor 'STAFF').Token -Body (New-RBody @((New-RLine $s 0.00001)))
        Assert-Problem $r 422 'VALIDATION_FAILED' 'so le'
        Assert-FieldError $r 'lines[0].enteredQty'
        Assert-Equal 0 (Get-SkuBalance $s) 'ton kho'
    }

    Test-Case 'receipts: lo het han -> 422 LOT_EXPIRED; SKU bi khoa -> 422 SKU_INACTIVE; thieu han voi SKU theo doi han -> 422' {
        $s = New-ReceiptSku
        $old = (Get-Date).AddDays(-3).ToString('yyyy-MM-dd')
        Assert-Problem (Invoke-Api POST '/api/receipts' -Token (Get-Actor 'STAFF').Token -Body (New-RBody @((New-RLine $s 1 -Expiry $old)))) 422 'LOT_EXPIRED' 'het han'
        Assert-Problem (Invoke-Api POST '/api/receipts' -Token (Get-Actor 'STAFF').Token -Body (New-RBody @((New-RLine $s 1 -Expiry $null)))) 422 'VALIDATION_FAILED' 'thieu han'
        Assert-Status (Invoke-Api POST ('/api/skus/' + $s.Id + '/deactivate') -Token (Get-OwnerToken)) @(200) 'khoa SKU'
        Assert-Problem (Invoke-Api POST '/api/receipts' -Token (Get-Actor 'STAFF').Token -Body (New-RBody @((New-RLine $s 1)))) 422 'SKU_INACTIVE' 'SKU khoa'
        Assert-Equal 0 (Get-SkuBalance $s) 'ton kho'
    }

    Test-Case 'receipts: dung lai lo khong doi hanh/gia; khac han hoac khac gia -> 409 LOT_CONFLICT' {
        $s = New-ReceiptSku
        Assert-Status (Invoke-Api POST '/api/receipts' -Token (Get-Actor 'MANAGER').Token -Body (New-RBody @((New-RLine $s 1 -Lot 'LA' -Cost 10)))) @(201) 'tao lo'
        Assert-Status (Invoke-Api POST '/api/receipts' -Token (Get-Actor 'MANAGER').Token -Body (New-RBody @((New-RLine $s 1 -Lot 'LA')))) @(201) 'dung lai khong gia'
        $other = (Get-Date).AddDays(500).ToString('yyyy-MM-dd')
        Assert-Problem (Invoke-Api POST '/api/receipts' -Token (Get-Actor 'MANAGER').Token -Body (New-RBody @((New-RLine $s 1 -Lot 'LA' -Expiry $other)))) 409 'LOT_CONFLICT' 'khac han'
        Assert-Problem (Invoke-Api POST '/api/receipts' -Token (Get-Actor 'MANAGER').Token -Body (New-RBody @((New-RLine $s 1 -Lot 'LA' -Cost 11)))) 409 'LOT_CONFLICT' 'khac gia'
        Assert-Equal 24000 (Get-SkuBalance $s) 'ton kho'
        Assert-Equal 1 ([int](Get-DbScalar ('SELECT count(*) FROM lots WHERE sku_id = ' + $s.Id))) 'chi mot lo'
    }

    Test-Case 'receipts: STAFF khong bao gio thay gia nhap (ghi, GET phieu, preview); gui gia tren lo co san -> 422' {
        $s = New-ReceiptSku
        Assert-Status (Invoke-Api POST '/api/receipts' -Token (Get-Actor 'MANAGER').Token -Body (New-RBody @((New-RLine $s 1 -Lot 'CP' -Cost 7654321)))) @(201) 'MANAGER nhap co gia'
        $r = Invoke-Api POST '/api/receipts' -Token (Get-Actor 'STAFF').Token -Body (New-RBody @((New-RLine $s 1 -Lot 'CP')))
        Assert-Status $r @(201) 'STAFF dung lai lo'
        Assert-True ($r.Raw -notmatch '7654321') 'response ghi cua STAFF lo gia nhap'
        $g = Invoke-Api GET ('/api/documents/' + $r.Body.id) -Token (Get-Actor 'STAFF').Token
        Assert-True ($g.Raw -notmatch '7654321') 'GET phieu cua STAFF lo gia nhap'
        $m = Invoke-Api GET ('/api/documents/' + $r.Body.id) -Token (Get-Actor 'MANAGER').Token
        Assert-True ($m.Raw -match '7654321') 'MANAGER phai thay gia nhap'
        $p = Invoke-Api POST '/api/receipts/preview' -Token (Get-Actor 'STAFF').Token -Body @{ lines = @((New-RLine $s 1 -Lot 'CP' -Cost 7654321)) }
        Assert-Status $p @(200) 'preview'
        Assert-True ($p.Raw -notmatch '7654321|unitCost') 'preview lo gia nhap'
        $x = Invoke-Api POST '/api/receipts' -Token (Get-Actor 'STAFF').Token -Body (New-RBody @((New-RLine $s 1 -Lot 'CP' -Cost 1)))
        Assert-Problem $x 422 'UNIT_COST_NOT_ALLOWED' 'STAFF gui gia tren lo co san'
    }

    Test-Case 'receipts: S1 STAFF khong duoc gui gia nhap tren lo MOI (422, khong ghi gi); OWNER va MANAGER van nhap duoc co gia' {
        $s = New-ReceiptSku
        $before = [int](Get-DbScalar 'SELECT count(*) FROM documents')
        $x = Invoke-Api POST '/api/receipts' -Token (Get-Actor 'STAFF').Token -Body (New-RBody @((New-RLine $s 1 -Lot 'S1NEW' -Cost 555)))
        Assert-Problem $x 422 'UNIT_COST_NOT_ALLOWED' 'STAFF gui gia tren lo moi'
        Assert-Equal $before ([int](Get-DbScalar 'SELECT count(*) FROM documents')) 'khong tao phieu'
        Assert-Equal 0 ([int](Get-DbScalar ('SELECT count(*) FROM lots WHERE sku_id = ' + $s.Id))) 'khong tao lo'
        Assert-Status (Invoke-Api POST '/api/receipts' -Token (Get-Actor 'MANAGER').Token -Body (New-RBody @((New-RLine $s 1 -Lot 'S1M' -Cost 555)))) @(201) 'MANAGER nhap co gia'
        Assert-Status (Invoke-Api POST '/api/receipts' -Token (Get-Actor 'OWNER').Token -Body (New-RBody @((New-RLine $s 1 -Lot 'S1O' -Cost 555)))) @(201) 'OWNER nhap co gia'
    }

    Test-Case 'receipts: preview hien thi quy doi, khong ghi gi; so luong lon can xac nhan sau 3 lan nhap' {
        $s = New-ReceiptSku $false
        $before = [int](Get-DbScalar 'SELECT count(*) FROM documents')
        $p = Invoke-Api POST '/api/receipts/preview' -Token (Get-Actor 'STAFF').Token -Body @{ lines = @((New-RLine $s 12 -Expiry $null)) }
        Assert-Status $p @(200) 'preview'
        Assert-Equal '12 thung = 144.000 ml' $p.Body.lines[0].display 'display'
        Assert-Equal 'False' $p.Body.requiresConfirmation 'requiresConfirmation'
        Assert-Equal $before ([int](Get-DbScalar 'SELECT count(*) FROM documents')) 'preview khong tao phieu'
        for ($i = 0; $i -lt 3; $i++) { Assert-Status (Invoke-Api POST '/api/receipts' -Token (Get-Actor 'STAFF').Token -Body (New-RBody @((New-RLine $s 1 -Expiry $null)))) @(201) 'lich su' }
        $big = New-RBody @((New-RLine $s 4 -Expiry $null))
        Assert-Problem (Invoke-Api POST '/api/receipts' -Token (Get-Actor 'STAFF').Token -Body $big) 409 'CONFIRMATION_REQUIRED' 'qua 3 lan trung vi'
        $big.confirmLargeQuantity = $true
        Assert-Status (Invoke-Api POST '/api/receipts' -Token (Get-Actor 'STAFF').Token -Body $big) @(201) 'da xac nhan'
        Assert-Equal 84000 (Get-SkuBalance $s) 'ton kho'
    }

    Test-Case 'openings: STAFF -> 403 FORBIDDEN; MANAGER va OWNER -> 201; khong token -> 401' {
        $s = New-ReceiptSku
        Assert-Problem (Invoke-Api POST '/api/openings' -Token (Get-Actor 'STAFF').Token -Body (New-RBody @((New-RLine $s 1)))) 403 'FORBIDDEN' 'STAFF (chan o SecurityConfig)'
        $m = Invoke-Api POST '/api/openings' -Token (Get-Actor 'MANAGER').Token -Body (New-RBody @((New-RLine $s 1)))
        Assert-Status $m @(201) 'MANAGER'
        Assert-Equal 'OPENING' $m.Body.type 'type'
        Assert-Status (Invoke-Api POST '/api/openings' -Token (Get-OwnerToken) -Body (New-RBody @((New-RLine $s 1)))) @(201) 'OWNER'
        Assert-Problem (Invoke-Api POST '/api/openings' -Body (New-RBody @((New-RLine $s 1)))) 401 'UNAUTHENTICATED' 'khong token'
        Assert-Equal 24000 (Get-SkuBalance $s) 'ton kho'
    }

    Test-Case 'receipts: 8 yeu cau dong thoi cung requestId chi tao dung mot phieu' {
        $s = New-ReceiptSku
        $b = New-RBody @((New-RLine $s 1))
        $calls = @(); for ($i = 0; $i -lt 8; $i++) { $calls += @{ Method = 'POST'; Path = '/api/receipts'; Token = (Get-Actor 'MANAGER').Token; Body = $b } }
        $res = Invoke-ApiParallel $calls
        Assert-Equal 1 @($res | Where-Object { $_.Status -eq 201 }).Count 'so 201'
        Assert-Equal 7 @($res | Where-Object { $_.Status -eq 200 }).Count 'so 200 phat lai'
        Assert-Equal 12000 (Get-SkuBalance $s) 'ton kho'
    }

    Test-Case 'documents: GET /api/documents/{id} tra dong va bien dong; id khong co -> 404' {
        $s = New-ReceiptSku
        $r = Invoke-Api POST '/api/receipts' -Token (Get-Actor 'STAFF').Token -Body (New-RBody @((New-RLine $s 1)))
        $g = Invoke-Api GET ('/api/documents/' + $r.Body.id) -Token (Get-Actor 'STAFF').Token
        Assert-Status $g @(200) 'GET phieu'
        Assert-Equal 12000 $g.Body.movements[0].qtyDelta 'qtyDelta'
        Assert-Problem (Invoke-Api GET '/api/documents/999999999' -Token (Get-Actor 'STAFF').Token) 404 'NOT_FOUND' 'id khong co'
        Assert-Problem (Invoke-Api GET '/api/documents/1') 401 'UNAUTHENTICATED' 'khong token'
    }
}
