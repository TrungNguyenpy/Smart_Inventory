# Suite Issues (3.3.2): xuat kho, FEFO, ghi de FEFO, ton lich su, preview. Chi dung ky tu ASCII (PowerShell 5.1).
# Quyen: ISSUE moi vai tro; chi dinh lo (ghi de FEFO) chi OWNER/MANAGER va bat buoc co ly do. STAFF khong thay gia nhap.
Register-Suite -Name 'Issues' -Kind 'Api' -Order 82 -Description 'Xuat kho, FEFO, ghi de FEFO, ton lich su, idempotency' -Body {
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
    function New-IssueSku {
        param([bool]$TrackExpiry = $true)
        $sk = New-TestSku @{ trackExpiry = $TrackExpiry }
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
    function New-ILine {
        param($Sku, $Qty, $Lot = $null, [string]$Why = '')
        $l = @{ skuId = $Sku.Id; unitId = $Sku.Base; enteredQty = $Qty }
        if ($null -ne $Lot) { $l.lotId = $Lot; $l.fefoOverrideReason = $Why }
        return $l
    }
    function New-IBody {
        param([object[]]$Lines, [string]$Rid = ([guid]::NewGuid().ToString()), [hashtable]$Extra = @{})
        $b = @{ requestId = $Rid; lines = @($Lines) }
        foreach ($k in $Extra.Keys) { $b[$k] = $Extra[$k] }
        return $b
    }
    function Get-IBalance { param($Sku) return [long](Get-DbScalar ('SELECT coalesce(sum(quantity), 0) FROM stock_balances WHERE sku_id = ' + $Sku.Id)) }
    function Get-DocCount { return [int](Get-DbScalar 'SELECT count(*) FROM documents') }

    Test-Case 'issues: FEFO lay lo het han som nhat truoc va tach mot dong thanh nhieu lo; 201 + Location; audit POST' {
        $s = New-IssueSku
        Add-Stock $s 100 'A' (Get-VnDate 60)
        Add-Stock $s 100 'B' (Get-VnDate 30)
        $r = Invoke-Api POST '/api/issues' -Token (Get-Actor 'STAFF').Token -Body (New-IBody @((New-ILine $s 150)))
        Assert-Status $r @(201) 'xuat 150'
        Assert-Equal 'ISSUE' $r.Body.type 'type'
        Assert-Equal ('/api/documents/' + $r.Body.id) $r.Headers['location'] 'Location'
        Assert-Equal 2 @($r.Body.lines).Count 'so dong sau khi tach'
        Assert-Equal (Get-LotId $s 'B') $r.Body.lines[0].lotId 'dong 1 la lo het han som'
        Assert-Equal 100 $r.Body.lines[0].baseQty 'dong 1'
        Assert-Equal 50 $r.Body.lines[1].baseQty 'dong 2'
        Assert-Equal 50 (Get-IBalance $s) 'ton kho'
        Assert-Equal 1 (Get-AuditCount -Action 'POST' -Entity 'document' -EntityId $r.Body.id) 'audit POST'
        Assert-Equal 0 (Get-AuditCount -Action 'FEFO_OVERRIDE' -Entity 'document' -EntityId $r.Body.id) 'khong ghi de'
    }

    Test-Case 'issues: thieu ton hien tai -> 409 INSUFFICIENT_STOCK kem so lieu, khong ghi gi' {
        $s = New-IssueSku
        Add-Stock $s 100 'A'
        $docs = Get-DocCount
        $r = Invoke-Api POST '/api/issues' -Token (Get-Actor 'STAFF').Token -Body (New-IBody @((New-ILine $s 101)))
        Assert-Problem $r 409 'INSUFFICIENT_STOCK' 'thieu ton'
        Assert-Equal 101 $r.Body.items[0].requested 'requested'
        Assert-Equal 100 $r.Body.items[0].availableNow 'availableNow'
        Assert-Equal $docs (Get-DocCount) 'khong tao phieu'
        Assert-Equal 100 (Get-IBalance $s) 'ton khong doi'
    }

    Test-Case 'issues: ton hien tai du nhung ton tai thoi diem nghiep vu khong du -> 409 INSUFFICIENT_STOCK_AT_TIME' {
        $s = New-IssueSku
        Add-Stock $s 40 'A' (Get-VnDate 60) 10
        Add-Stock $s 100 'A' (Get-VnDate 60) 1
        $docs = Get-DocCount
        $r = Invoke-Api POST '/api/issues' -Token (Get-Actor 'MANAGER').Token -Body (New-IBody @((New-ILine $s 100)) -Extra @{ occurredAt = (Get-IsoAgo 5) })
        Assert-Problem $r 409 'INSUFFICIENT_STOCK_AT_TIME' 'ton lich su'
        Assert-Equal 40 $r.Body.items[0].availableAtTime 'availableAtTime'
        Assert-Equal 140 $r.Body.items[0].availableNow 'availableNow'
        Assert-Equal $docs (Get-DocCount) 'khong tao phieu'
        $ok = Invoke-Api POST '/api/issues' -Token (Get-Actor 'MANAGER').Token -Body (New-IBody @((New-ILine $s 40)) -Extra @{ occurredAt = (Get-IsoAgo 5) })
        Assert-Status $ok @(201) 'xuat dung muc lich su'
        Assert-Equal 100 (Get-IBalance $s) 'ton kho'
    }

    Test-Case 'issues: STAFF chi dinh lo -> 403; thieu ly do -> 422; MANAGER co ly do -> 201, luu ly do, audit FEFO_OVERRIDE' {
        $s = New-IssueSku
        Add-Stock $s 100 'A' (Get-VnDate 30)
        Add-Stock $s 100 'B' (Get-VnDate 60)
        $b = Get-LotId $s 'B'
        Assert-Problem (Invoke-Api POST '/api/issues' -Token (Get-Actor 'STAFF').Token -Body (New-IBody @((New-ILine $s 10 $b 'toi muon')))) 403 'PERMISSION_DENIED' 'STAFF chi dinh lo'
        $noWhy = Invoke-Api POST '/api/issues' -Token (Get-Actor 'MANAGER').Token -Body (New-IBody @((New-ILine $s 10 $b '')))
        Assert-Problem $noWhy 422 'VALIDATION_FAILED' 'thieu ly do'
        Assert-FieldError $noWhy 'lines[0].fefoOverrideReason'
        Assert-Equal 200 (Get-IBalance $s) 'chua ghi gi'
        $r = Invoke-Api POST '/api/issues' -Token (Get-Actor 'MANAGER').Token -Body (New-IBody @((New-ILine $s 40 $b 'khach yeu cau lo moi')))
        Assert-Status $r @(201) 'ghi de'
        Assert-Equal $b $r.Body.lines[0].lotId 'lo duoc chon'
        Assert-Equal 'khach yeu cau lo moi' $r.Body.lines[0].fefoOverrideReason 'ly do'
        Assert-Equal 1 (Get-AuditCount -Action 'FEFO_OVERRIDE' -Entity 'document' -EntityId $r.Body.id) 'audit FEFO_OVERRIDE'
        Assert-Equal 160 (Get-IBalance $s) 'ton kho'
    }

    Test-Case 'issues: gui lai cung requestId -> 200 + Idempotent-Replayed, khong ghi them, khong audit trung; noi dung khac -> 409' {
        $s = New-IssueSku
        Add-Stock $s 100 'A' (Get-VnDate 30)
        Add-Stock $s 100 'B' (Get-VnDate 60)
        $b = Get-LotId $s 'B'
        $body = New-IBody @((New-ILine $s 30 $b 'uu tien lo B'))
        $first = Invoke-Api POST '/api/issues' -Token (Get-Actor 'MANAGER').Token -Body $body
        Assert-Status $first @(201) 'lan dau'
        $again = Invoke-Api POST '/api/issues' -Token (Get-Actor 'MANAGER').Token -Body $body
        Assert-Status $again @(200) 'gui lai'
        Assert-Equal 'true' $again.Headers['idempotent-replayed'] 'header replay'
        Assert-Equal $first.Body.id $again.Body.id 'cung phieu'
        Assert-Equal 1 (Get-AuditCount -Action 'FEFO_OVERRIDE' -Entity 'document' -EntityId $first.Body.id) 'audit khong trung'
        Assert-Equal 170 (Get-IBalance $s) 'ton khong doi'
        $diff = New-IBody @((New-ILine $s 30 $b 'ly do khac')) $body.requestId
        Assert-Problem (Invoke-Api POST '/api/issues' -Token (Get-Actor 'MANAGER').Token -Body $diff) 409 'IDEMPOTENCY_CONFLICT' 'ly do khac'
        Assert-Problem (Invoke-Api POST '/api/issues' -Token (Get-OwnerToken) -Body $body) 409 'IDEMPOTENCY_CONFLICT' 'actor khac'
    }

    Test-Case 'issues: nhieu dong cung SKU khong an trung ton; tu dong ket hop chi dinh lo trong mot phieu' {
        $s = New-IssueSku
        Add-Stock $s 100 'A' (Get-VnDate 30)
        Add-Stock $s 100 'B' (Get-VnDate 60)
        $r = Invoke-Api POST '/api/issues' -Token (Get-Actor 'MANAGER').Token -Body (New-IBody @((New-ILine $s 80), (New-ILine $s 60)))
        Assert-Status $r @(201) 'hai dong tu dong'
        Assert-Equal 140 ([long](Get-DbScalar ('SELECT sum(base_qty) FROM document_lines WHERE document_id = ' + $r.Body.id))) 'tong da xuat'
        Assert-Equal 60 (Get-IBalance $s) 'ton kho'
        $t = New-IssueSku
        Add-Stock $t 100 'A' (Get-VnDate 30)
        Add-Stock $t 100 'B' (Get-VnDate 60)
        $a = Get-LotId $t 'A'
        $mix = Invoke-Api POST '/api/issues' -Token (Get-Actor 'MANAGER').Token -Body (New-IBody @((New-ILine $t 100), (New-ILine $t 100 $a 'giu lo A')))
        Assert-Status $mix @(201) 'tu dong + chi dinh'
        Assert-Equal 0 (Get-IBalance $t) 'het ton'
        $u = New-IssueSku
        Add-Stock $u 100 'A'
        Assert-Problem (Invoke-Api POST '/api/issues' -Token (Get-Actor 'MANAGER').Token -Body (New-IBody @((New-ILine $u 60), (New-ILine $u 60)))) 409 'INSUFFICIENT_STOCK' 'hai dong vuot ton'
        Assert-Equal 100 (Get-IBalance $u) 'ton khong doi'
    }

    Test-Case 'issues: lo het han bi bo qua khi tu dong va bi chan khi chi dinh (422 LOT_EXPIRED); SKU bi khoa van xuat duoc' {
        $s = New-IssueSku
        Add-Stock $s 100 'OLD' (Get-VnDate -1) 47
        Add-Stock $s 100 'NEW' (Get-VnDate 30)
        Assert-Problem (Invoke-Api POST '/api/issues' -Token (Get-Actor 'STAFF').Token -Body (New-IBody @((New-ILine $s 150)))) 409 'INSUFFICIENT_STOCK' 'chi con 100 xuat duoc'
        $old = Get-LotId $s 'OLD'
        Assert-Problem (Invoke-Api POST '/api/issues' -Token (Get-Actor 'MANAGER').Token -Body (New-IBody @((New-ILine $s 10 $old 'xuat lo cu')))) 422 'LOT_EXPIRED' 'lo het han'
        Assert-Status (Invoke-Api POST ('/api/skus/' + $s.Id + '/deactivate') -Token (Get-OwnerToken)) @(200) 'khoa SKU'
        Assert-Status (Invoke-Api POST '/api/issues' -Token (Get-Actor 'STAFF').Token -Body (New-IBody @((New-ILine $s 100)))) @(201) 'SKU bi khoa van xuat'
    }

    Test-Case 'issues: STAFF xuat lui qua 5 phut -> 403, khong ghi gi' {
        $s = New-IssueSku
        Add-Stock $s 100 'A' (Get-VnDate 30) 5
        $docs = Get-DocCount
        $r = Invoke-Api POST '/api/issues' -Token (Get-Actor 'STAFF').Token -Body (New-IBody @((New-ILine $s 10)) -Extra @{ occurredAt = (Get-IsoAgo 1) })
        Assert-Problem $r 403 'PERMISSION_DENIED' 'STAFF xuat lui'
        Assert-Equal $docs (Get-DocCount) 'khong tao phieu'
        Assert-Equal 100 (Get-IBalance $s) 'ton khong doi'
    }

    Test-Case 'issues: preview tra phan bo va lo ung vien, khong ghi gi, STAFF khong thay gia nhap; thieu hang -> feasible=false' {
        $s = New-IssueSku
        Add-Stock $s 100 'A' (Get-VnDate 30) 0 7654321
        Add-Stock $s 100 'B' (Get-VnDate 60) 0 8765432
        $docs = Get-DocCount
        $p = Invoke-Api POST '/api/issues/preview' -Token (Get-Actor 'STAFF').Token -Body @{ lines = @((New-ILine $s 130)) }
        Assert-Status $p @(200) 'preview'
        Assert-Equal 'True' $p.Body.feasible 'feasible'
        Assert-Equal 2 @($p.Body.lines).Count 'so dong de xuat'
        Assert-Equal 2 @($p.Body.candidates).Count 'so lo ung vien'
        Assert-True ($p.Raw -notmatch '7654321|8765432|unitCost') 'preview lo gia nhap'
        Assert-Equal $docs (Get-DocCount) 'preview khong tao phieu'
        Assert-Equal 200 (Get-IBalance $s) 'ton khong doi'
        $short = Invoke-Api POST '/api/issues/preview' -Token (Get-Actor 'STAFF').Token -Body @{ lines = @((New-ILine $s 900)) }
        Assert-Status $short @(200) 'preview thieu'
        Assert-Equal 'False' $short.Body.feasible 'feasible=false'
        Assert-Equal 'INSUFFICIENT_STOCK' $short.Body.shortages[0].code 'ma thieu'
        $a = Get-LotId $s 'A'
        Assert-Problem (Invoke-Api POST '/api/issues/preview' -Token (Get-Actor 'STAFF').Token -Body @{ lines = @((New-ILine $s 10 $a 'thu')) }) 403 'PERMISSION_DENIED' 'STAFF preview chi dinh lo'
    }

    Test-Case 'issues: STAFF khong thay gia nhap trong phieu xuat va GET phieu; khong token -> 401' {
        $s = New-IssueSku
        Add-Stock $s 100 'A' (Get-VnDate 30) 0 9191919
        $r = Invoke-Api POST '/api/issues' -Token (Get-Actor 'STAFF').Token -Body (New-IBody @((New-ILine $s 10)))
        Assert-Status $r @(201) 'xuat'
        Assert-True ($r.Raw -notmatch '9191919') 'response ghi cua STAFF'
        $g = Invoke-Api GET ('/api/documents/' + $r.Body.id) -Token (Get-Actor 'STAFF').Token
        Assert-True ($g.Raw -notmatch '9191919') 'GET cua STAFF'
        $m = Invoke-Api GET ('/api/documents/' + $r.Body.id) -Token (Get-Actor 'MANAGER').Token
        Assert-True ($m.Raw -match '9191919') 'MANAGER phai thay gia nhap'
        Assert-Problem (Invoke-Api POST '/api/issues' -Body (New-IBody @((New-ILine $s 1)))) 401 'UNAUTHENTICATED' 'khong token'
    }

    Test-Case 'issues: 8 yeu cau xuat dong thoi tren ton 5000 ml (moi yeu cau 1000) -> dung 5 thanh cong, 3 bi 409, ton ve 0' {
        $s = New-IssueSku
        Add-Stock $s 5000 'A'
        $calls = @()
        for ($i = 0; $i -lt 8; $i++) {
            $calls += @{ Method = 'POST'; Path = '/api/issues'; Token = (Get-Actor 'STAFF').Token; Body = (New-IBody @((New-ILine $s 1000))) }
        }
        $res = Invoke-ApiParallel $calls
        Assert-Equal 5 @($res | Where-Object { $_.Status -eq 201 }).Count 'so 201'
        Assert-Equal 3 @($res | Where-Object { $_.Status -eq 409 }).Count 'so 409'
        Assert-Equal 0 (Get-IBalance $s) 'ton kho'
    }
}
