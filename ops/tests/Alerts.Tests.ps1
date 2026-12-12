# Suite Alerts (3.5.1): canh bao ton kho GET /api/alerts. Chi dung ky tu ASCII (PowerShell 5.1).
# Ton thap / het hang (khong trung), can han / het han (ranh gioi ngay), SKU vo hieu, phan quyen, tham so sai.
Register-Suite -Name 'Alerts' -Kind 'Api' -Order 85 -Description 'Canh bao ton kho: ton thap, het hang, can han, het han; SKU vo hieu; phan quyen' -Body {
    $ctx = $global:SiCtx

    function Get-VnDate {
        param([int]$Days = 0)
        return [DateTime]::UtcNow.AddHours(7).AddDays($Days).ToString('yyyy-MM-dd')
    }
    function New-ASku {
        param([string]$Category, [long]$Min = 0)
        $sk = New-TestSku @{ trackExpiry = $true; minStock = $Min; category = $Category }
        $base = [long](Get-DbScalar ("SELECT id FROM sku_units WHERE sku_id = " + $sk.Id + " AND factor = 1"))
        return @{ Id = $sk.Id; Code = $sk.Code; Base = $base }
    }
    function Add-ALot {
        param($Sku, [long]$Qty, [string]$Lot, [int]$ExpDays = 60, [double]$AgoHours = 0)
        $l = @{ skuId = $Sku.Id; unitId = $Sku.Base; enteredQty = $Qty; lotCode = $Lot; expiryDate = (Get-VnDate $ExpDays); unitCost = 7777 }
        $b = @{ requestId = [guid]::NewGuid().ToString(); lines = @($l) }
        if ($AgoHours -gt 0) { $b.occurredAt = (Get-Date).ToUniversalTime().AddHours(-$AgoHours).ToString("yyyy-MM-dd'T'HH:mm:ss'Z'") }
        $r = Invoke-Api POST '/api/receipts' -Token (Get-Actor 'MANAGER').Token -Body $b
        Assert-Status $r @(201) ('nhap ' + $Lot)
    }
    function Get-Alerts {
        param([string]$Query, [string]$Role = 'STAFF')
        $tok = if ($Role -eq 'OWNER') { Get-OwnerToken } else { (Get-Actor $Role).Token }
        $r = Invoke-Api GET ('/api/alerts?size=100&' + $Query) -Token $tok
        Assert-Status $r @(200) ('alerts ' + $Query)
        return $r
    }
    function Get-Types { param($Resp, $Sku) return ((@($Resp.Body.items) | Where-Object { [long]$_.sku.id -eq [long]$Sku.Id } | ForEach-Object { [string]$_.type }) -join ',') }
    function New-Cat { return 'al' + [guid]::NewGuid().ToString('N').Substring(0, 8) }

    Test-Case 'alerts: moi vai tro doc duoc, khong token -> 401, khong co gia nhap' {
        $cat = New-Cat
        $s = New-ASku $cat 500
        Add-ALot $s 100 'A' 1
        foreach ($role in @('OWNER', 'MANAGER', 'STAFF')) {
            $r = Get-Alerts ('category=' + $cat) $role
            Assert-Equal 2 $r.Body.totalItems ('so canh bao ' + $role)
            Assert-True ($r.Raw -notmatch 'unitCost') ('khong co gia nhap ' + $role)
        }
        Assert-Problem (Invoke-Api GET '/api/alerts') 401 'UNAUTHENTICATED' 'khong token'
    }

    Test-Case 'alerts: ranh gioi han dung - hom qua EXPIRED, hom nay va +7 NEAR_EXPIRY, +8 khong bao' {
        $cat = New-Cat
        $s = New-ASku $cat
        Add-ALot $s 100 'OLD' (-1) 47
        Add-ALot $s 30 'T0' 0
        Add-ALot $s 20 'T7' 7
        Add-ALot $s 50 'T8' 8
        $r = Get-Alerts ('category=' + $cat)
        $items = @($r.Body.items)
        Assert-Equal 'EXPIRED,NEAR_EXPIRY,NEAR_EXPIRY' (($items | ForEach-Object { $_.type }) -join ',') 'loai'
        Assert-Equal 'OLD,T0,T7' (($items | ForEach-Object { $_.lot.code }) -join ',') 'lo'
        Assert-Equal '100,30,20' (($items | ForEach-Object { $_.qty }) -join ',') 'so luong'
        Assert-Equal '-1,0,7' (($items | ForEach-Object { $_.daysLeft }) -join ',') 'daysLeft'
        Assert-Equal 100 $items[0].availableQty 'ton kha dung bo lo het han'
    }

    Test-Case 'alerts: OUT_OF_STOCK va LOW_STOCK khong trung; SKU chua tung nhap va minStock 0 khong bao' {
        $cat = New-Cat
        $never = New-ASku $cat 0
        $neverMin = New-ASku $cat 10
        $atMin = New-ASku $cat 100
        $above = New-ASku $cat 100
        $used = New-ASku $cat 10
        Add-ALot $atMin 100 'A'
        Add-ALot $above 101 'A'
        Add-ALot $used 5 'A'
        Assert-Status (Invoke-Api POST '/api/issues' -Token (Get-Actor 'MANAGER').Token -Body @{ requestId = [guid]::NewGuid().ToString(); lines = @(@{ skuId = $used.Id; unitId = $used.Base; enteredQty = 5 }) }) @(201) 'xuat het'
        $r = Get-Alerts ('category=' + $cat)
        Assert-Equal '' (Get-Types $r $never) 'chua tung nhap, min 0'
        Assert-Equal 'OUT_OF_STOCK' (Get-Types $r $neverMin) 'chua nhap, co min'
        Assert-Equal 'LOW_STOCK' (Get-Types $r $atMin) 'bang muc toi thieu'
        Assert-Equal '' (Get-Types $r $above) 'tren muc toi thieu'
        Assert-Equal 'OUT_OF_STOCK' (Get-Types $r $used) 'xuat het'
        Assert-Equal 3 $r.Body.totalItems 'tong'
    }

    Test-Case 'alerts: SKU vo hieu van canh bao han dung, khong canh bao thieu hang' {
        $cat = New-Cat
        $s = New-ASku $cat 1000
        Add-ALot $s 30 'T1' 1
        Assert-Status (Invoke-Api POST ('/api/skus/' + $s.Id + '/deactivate') -Token (Get-Actor 'MANAGER').Token) @(200) 'vo hieu SKU'
        $r = Get-Alerts ('category=' + $cat)
        Assert-Equal 'NEAR_EXPIRY' (Get-Types $r $s) 'chi canh bao han'
        Assert-Equal 'False' ([string]$r.Body.items[0].sku.active) 'co active=false'
    }

    Test-Case 'alerts: loc theo type va skuId; tham so sai -> 422 theo tung truong' {
        $cat = New-Cat
        $s = New-ASku $cat 500
        Add-ALot $s 100 'A' 2
        Assert-Equal 1 (Get-Alerts ('category=' + $cat + '&type=low_stock')).Body.totalItems 'type=LOW_STOCK'
        Assert-Equal 1 (Get-Alerts ('skuId=' + $s.Id + '&type=NEAR_EXPIRY,EXPIRED')).Body.totalItems 'type nhieu gia tri'
        foreach ($c in @(@('type=REORDER', 'type'), @('skuId=0', 'skuId'), @('size=101', 'size'), @('page=-1', 'page'), @('category=', 'category'))) {
            $r = Invoke-Api GET ('/api/alerts?' + $c[0]) -Token (Get-Actor 'STAFF').Token
            Assert-Problem $r 422 'VALIDATION_FAILED' $c[0]
            Assert-FieldError $r $c[1]
        }
    }
}
