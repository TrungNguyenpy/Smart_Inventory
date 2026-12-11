# Suite Inventory (3.3.3c): tra cuu kho GET /api/inventory/stock|lots|movements. Chi dung ky tu ASCII (PowerShell 5.1).
# availableQty, tong so luong het han/can han (khong tinh trung), ranh gioi han dung, hasStock, belowMin theo ton kha dung, an unitCost voi STAFF.
Register-Suite -Name 'Inventory' -Kind 'Api' -Order 85 -Description 'Tra cuu kho: ton theo SKU, lo, so cai; ranh gioi han dung; an gia nhap' -Body {
    $ctx = $global:SiCtx

    function Get-IsoAgo {
        param([double]$Hours)
        return (Get-Date).ToUniversalTime().AddHours(-$Hours).ToString("yyyy-MM-dd'T'HH:mm:ss.ffffff'Z'")
    }
    function Get-VnDate {
        param([int]$Days = 0)
        return [DateTime]::UtcNow.AddHours(7).AddDays($Days).ToString('yyyy-MM-dd')
    }
    function New-ISku {
        param([string]$Category = '', [long]$Min = 0, [bool]$Track = $true)
        $o = @{ trackExpiry = $Track; minStock = $Min }
        if ($Category) { $o.category = $Category }
        $sk = New-TestSku $o
        $base = [long](Get-DbScalar ("SELECT id FROM sku_units WHERE sku_id = " + $sk.Id + " AND factor = 1"))
        return @{ Id = $sk.Id; Code = $sk.Code; Base = $base }
    }
    # Nhap 1 lo (MANAGER). $ExpDays = $null: khong han. $AgoHours > 0: nhap lui (de tao lo da het han luc nhap con hop le).
    function Add-ILot {
        param($Sku, [long]$Qty, [string]$Lot, $ExpDays = 60, [double]$AgoHours = 0, $Cost = $null)
        $l = @{ skuId = $Sku.Id; unitId = $Sku.Base; enteredQty = $Qty; lotCode = $Lot }
        if ($null -ne $ExpDays) { $l.expiryDate = (Get-VnDate ([int]$ExpDays)) }
        if ($null -ne $Cost) { $l.unitCost = $Cost }
        $b = @{ requestId = [guid]::NewGuid().ToString(); lines = @($l) }
        if ($AgoHours -gt 0) { $b.occurredAt = Get-IsoAgo $AgoHours }
        $r = Invoke-Api POST '/api/receipts' -Token (Get-Actor 'MANAGER').Token -Body $b
        Assert-Status $r @(201) ('nhap ' + $Lot)
        return [long]$r.Body.id
    }
    function Get-Inv {
        param([string]$Path, [string]$Role = 'STAFF')
        $tok = if ($Role -eq 'OWNER') { Get-OwnerToken } else { (Get-Actor $Role).Token }
        $r = Invoke-Api GET $Path -Token $tok
        Assert-Status $r @(200) $Path
        return $r
    }
    function Get-Codes { param($Resp) $a = @(@($Resp.Body.items) | ForEach-Object { [string]$_.code }); return ,$a }
    function Get-One { param($Sku) return (Get-Inv ('/api/inventory/stock?hasStock=false&q=' + $Sku.Code)).Body.items[0] }

    Test-Case 'inventory: moi vai tro doc duoc 3 endpoint, khong token -> 401, unitCost an voi STAFF' {
        $s = New-ISku
        $null = Add-ILot $s 100 'A' 60 0 7777
        $null = Add-ILot $s 50 'B' 90
        foreach ($role in @('OWNER', 'MANAGER', 'STAFF')) {
            Assert-Equal 1 (Get-Inv ('/api/inventory/stock?hasStock=false&q=' + $s.Code) $role).Body.totalItems ('stock ' + $role)
            Assert-Equal 2 (Get-Inv ('/api/inventory/lots?skuId=' + $s.Id) $role).Body.totalItems ('lots ' + $role)
            Assert-Equal 2 (Get-Inv ('/api/inventory/movements?skuId=' + $s.Id) $role).Body.totalItems ('movements ' + $role)
        }
        $m = Get-Inv ('/api/inventory/lots?skuId=' + $s.Id) 'MANAGER'
        Assert-True ($m.Raw -match '"unitCost":7777') 'MANAGER thay gia nhap'
        $st = Get-Inv ('/api/inventory/lots?skuId=' + $s.Id) 'STAFF'
        Assert-True ($st.Raw -notmatch '7777') 'STAFF khong thay gia nhap'
        Assert-True ($st.Raw -match '"unitCost":null') 'STAFF: unitCost null'
        Assert-True ((Get-Inv ('/api/inventory/movements?skuId=' + $s.Id) 'MANAGER').Raw -notmatch 'unitCost') 'so cai khong co gia'
        foreach ($p in @('/api/inventory/stock', '/api/inventory/lots', ('/api/inventory/movements?skuId=' + $s.Id))) {
            Assert-Problem (Invoke-Api GET $p) 401 'UNAUTHENTICATED' $p
        }
    }

    Test-Case 'inventory: availableQty = quantity - expiredQty; expiredQty/nearExpiryQty la tong so luong, khong tinh trung' {
        $s = New-ISku
        $null = Add-ILot $s 100 'OLD' (-1) 47
        $null = Add-ILot $s 30 'T0' 0
        $null = Add-ILot $s 20 'T7' 7
        $null = Add-ILot $s 50 'T8' 8
        $i = Get-One $s
        Assert-Equal 200 $i.quantity 'quantity'
        Assert-Equal 100 $i.expiredQty 'expiredQty'
        Assert-Equal 50 $i.nearExpiryQty 'nearExpiryQty (30 + 20, khong phai so lo)'
        Assert-Equal 100 $i.availableQty 'availableQty'
        Assert-Equal 4 $i.lotCount 'lotCount'
        Assert-Equal 200 ([long]$i.expiredQty + [long]$i.nearExpiryQty + 50) 'ba nhom roi nhau'
        Assert-Equal (Get-VnDate -1) $i.nearestExpiryDate 'nearestExpiryDate'
        Assert-Equal '-1' $i.nearestDaysLeft 'nearestDaysLeft'
    }

    Test-Case 'inventory: ranh gioi han dung - dung ngay han daysLeft 0 chua het han; loc status khop trang thai tung lo; lo khong han' {
        $s = New-ISku
        $null = Add-ILot $s 100 'OLD' (-1) 47
        $null = Add-ILot $s 30 'T0' 0
        $null = Add-ILot $s 20 'T7' 7
        $null = Add-ILot $s 50 'T8' 8
        $all = Get-Inv ('/api/inventory/lots?skuId=' + $s.Id) 'MANAGER'
        Assert-Equal 'OLD,T0,T7,T8' ((@($all.Body.items) | ForEach-Object { $_.lotCode }) -join ',') 'thu tu FEFO'
        Assert-Equal 'EXPIRED,NEAR,NEAR,OK' ((@($all.Body.items) | ForEach-Object { $_.expiryStatus }) -join ',') 'trang thai'
        Assert-Equal '-1,0,7,8' ((@($all.Body.items) | ForEach-Object { $_.daysLeft }) -join ',') 'daysLeft'
        foreach ($c in @(@('EXPIRED', 'OLD'), @('NEAR', 'T0,T7'), @('OK', 'T8'), @('EXPIRED,OK', 'OLD,T8'))) {
            $r = Get-Inv ('/api/inventory/lots?skuId=' + $s.Id + '&status=' + $c[0]) 'MANAGER'
            Assert-Equal $c[1] ((@($r.Body.items) | ForEach-Object { $_.lotCode }) -join ',') ('status=' + $c[0])
        }
        $r2 = Get-Inv ('/api/inventory/lots?skuId=' + $s.Id + '&from=' + (Get-VnDate 0) + '&to=' + (Get-VnDate 7)) 'MANAGER'
        Assert-Equal 'T0,T7' ((@($r2.Body.items) | ForEach-Object { $_.lotCode }) -join ',') 'loc theo khoang ngay han'
        $p = New-ISku '' 0 $false
        $null = Add-ILot $p 10 'P1' $null
        $pl = (Get-Inv ('/api/inventory/lots?skuId=' + $p.Id)).Body.items[0]
        Assert-Equal 'NO_EXPIRY' $pl.expiryStatus 'lo khong han'
        Assert-True ($null -eq $pl.expiryDate) 'expiryDate null'
        Assert-True ($null -eq $pl.daysLeft) 'daysLeft null'
    }

    Test-Case 'inventory: hasStock mac dinh true, hasStock=false tra ca con ton va het ton; SKU vo hieu con ton van hien' {
        $cat = 'cat' + [guid]::NewGuid().ToString('N').Substring(0, 8)
        $stocked = New-ISku $cat
        $emptied = New-ISku $cat
        $never = New-ISku $cat
        $null = Add-ILot $stocked 40 'A'
        $null = Add-ILot $emptied 10 'A'
        Assert-Status (Invoke-Api POST '/api/issues' -Token (Get-Actor 'MANAGER').Token -Body @{ requestId = [guid]::NewGuid().ToString(); lines = @(@{ skuId = $emptied.Id; unitId = $emptied.Base; enteredQty = 10 }) }) @(201) 'xuat het'
        $def = Get-Inv ('/api/inventory/stock?category=' + $cat)
        Assert-Equal $stocked.Code ((Get-Codes $def) -join ',') 'mac dinh chi SKU con ton'
        $all = Get-Inv ('/api/inventory/stock?category=' + $cat + '&hasStock=false')
        Assert-Equal 3 $all.Body.totalItems 'hasStock=false: ca 3'
        $e = Get-One $emptied
        Assert-Equal 0 $e.quantity 'het ton'
        Assert-Equal 0 $e.availableQty 'availableQty het ton'
        Assert-Equal 0 (Get-Inv ('/api/inventory/lots?skuId=' + $emptied.Id)).Body.totalItems 'lo het ton bi an mac dinh'
        Assert-Equal 1 (Get-Inv ('/api/inventory/lots?hasStock=false&skuId=' + $emptied.Id)).Body.totalItems 'hasStock=false them lo het ton'
        Assert-Status (Invoke-Api POST ('/api/skus/' + $stocked.Id + '/deactivate') -Token (Get-Actor 'MANAGER').Token) @(200) 'vo hieu SKU'
        $d = Get-Inv ('/api/inventory/stock?category=' + $cat)
        Assert-Equal $stocked.Code ((Get-Codes $d) -join ',') 'SKU vo hieu con ton van hien'
        Assert-Equal 'False' ([string]$d.Body.items[0].active) 'co active=false'
        Assert-Equal 1 (Get-Inv ('/api/inventory/stock?category=' + $cat + '&active=false')).Body.totalItems 'loc active=false'
        Assert-Equal 0 (Get-Inv ('/api/inventory/stock?category=' + $cat + '&active=true')).Body.totalItems 'loc active=true'
    }

    Test-Case 'inventory: belowMin tinh theo ton kha dung (BA: U <= M), khong theo ton tong' {
        $cat = 'min' + [guid]::NewGuid().ToString('N').Substring(0, 8)
        $under = New-ISku $cat 100
        $heavy = New-ISku $cat 100
        $equal = New-ISku $cat 100
        $above = New-ISku $cat 100
        $noMin = New-ISku $cat 0
        $null = Add-ILot $under 80 'A'
        $null = Add-ILot $heavy 60 'OLD' (-1) 47
        $null = Add-ILot $heavy 90 'NEW'
        $null = Add-ILot $equal 100 'A'
        $null = Add-ILot $above 101 'A'
        $below = @((Get-Codes (Get-Inv ('/api/inventory/stock?hasStock=false&belowMin=true&category=' + $cat)))) | Sort-Object
        Assert-Equal ((@($under.Code, $heavy.Code, $equal.Code) | Sort-Object) -join ',') ($below -join ',') 'belowMin=true'
        $ok = @((Get-Codes (Get-Inv ('/api/inventory/stock?hasStock=false&belowMin=false&category=' + $cat)))) | Sort-Object
        Assert-Equal ((@($above.Code, $noMin.Code) | Sort-Object) -join ',') ($ok -join ',') 'belowMin=false'
        $h = Get-One $heavy
        Assert-Equal 150 $h.quantity 'ton tong 150 > 100'
        Assert-Equal 90 $h.availableQty 'ton kha dung 90 <= 100'
        Assert-Equal 'True' ([string]$h.belowMin) 'belowMin theo ton kha dung'
        Assert-Equal 'False' ([string](Get-One $noMin).belowMin) 'minStock = 0: khong canh bao'
    }

    Test-Case 'inventory: so cai khop so du; tham so sai -> 422 theo tung truong; movements bat buoc co dieu kien loc' {
        $s = New-ISku
        $null = Add-ILot $s 100 'A' 60 3
        $iss = Invoke-Api POST '/api/issues' -Token (Get-Actor 'MANAGER').Token -Body @{ requestId = [guid]::NewGuid().ToString(); occurredAt = (Get-IsoAgo 2); lines = @(@{ skuId = $s.Id; unitId = $s.Base; enteredQty = 30 }) }
        Assert-Status $iss @(201) 'xuat'
        $lot = [long](Get-DbScalar ("SELECT id FROM lots WHERE sku_id = " + $s.Id + " AND lot_code = 'A'"))
        $ws = Invoke-Api POST '/api/wastes' -Token (Get-Actor 'MANAGER').Token -Body @{ requestId = [guid]::NewGuid().ToString(); occurredAt = (Get-IsoAgo 1); reason = 'do vo chai'; lines = @(@{ skuId = $s.Id; unitId = $s.Base; enteredQty = 5; lotId = $lot }) }
        Assert-Status $ws @(201) 'huy'
        $m = Get-Inv ('/api/inventory/movements?skuId=' + $s.Id)
        Assert-Equal 3 $m.Body.totalItems 'so bien dong'
        Assert-Equal 'WASTE,ISSUE,RECEIPT' ((@($m.Body.items) | ForEach-Object { $_.docType }) -join ',') 'moi nhat truoc'
        Assert-Equal '-5,-30,100' ((@($m.Body.items) | ForEach-Object { $_.qtyDelta }) -join ',') 'qtyDelta'
        Assert-Equal 65 (@($m.Body.items) | ForEach-Object { [long]$_.qtyDelta } | Measure-Object -Sum).Sum 'tong bien dong'
        Assert-Equal 65 (Get-One $s).quantity 'khop ton'
        Assert-Equal 1 (Get-Inv ('/api/inventory/movements?documentId=' + $iss.Body.id)).Body.totalItems 'theo phieu'
        Assert-Equal 2 (Get-Inv ('/api/inventory/movements?skuId=' + $s.Id + '&type=waste,receipt')).Body.totalItems 'theo loai'
        $cases = @(
            @('/api/inventory/stock?size=101', 'size'), @('/api/inventory/stock?page=-1', 'page'), @('/api/inventory/stock?hasStock=maybe', 'hasStock'),
            @('/api/inventory/stock?belowMin=1', 'belowMin'), @('/api/inventory/stock?supplierId=0', 'supplierId'), @('/api/inventory/stock?q=', 'q'),
            @('/api/inventory/lots?status=FRESH', 'status'), @('/api/inventory/lots?skuId=abc', 'skuId'), @('/api/inventory/lots?from=2027-13-01', 'from'),
            @('/api/inventory/lots?from=2027-01-02&to=2027-01-01', 'from'), @('/api/inventory/movements', 'filter'), @('/api/inventory/movements?type=ISSUE', 'filter'),
            @('/api/inventory/movements?skuId=0', 'skuId'), @('/api/inventory/movements?skuId=1&type=STOCKTAKE', 'type'), @('/api/inventory/movements?from=a', 'from')
        )
        foreach ($c in $cases) {
            $r = Invoke-Api GET $c[0] -Token (Get-Actor 'STAFF').Token
            Assert-Problem $r 422 'VALIDATION_FAILED' $c[0]
            Assert-FieldError $r $c[1]
        }
    }
}
