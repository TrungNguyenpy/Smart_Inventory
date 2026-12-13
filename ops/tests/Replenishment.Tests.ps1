# Suite Replenishment (3.5.2): goi y nhap GET /api/replenishment/suggestions va canh bao EXPIRY_RISK, REORDER. Chi dung ky tu ASCII (PowerShell 5.1).
# Lich su nhieu ngay (D = C/D, phieu dao, ton am) duoc kiem o ReplenishmentApiIT; o day kiem tren moi truong chay that.
Register-Suite -Name 'Replenishment' -Kind 'Api' -Order 85 -Description 'Goi y nhap: uoc tinh thu cong, U va availableQty, canh bao moi, phan quyen, tham so sai' -Body {
    $ctx = $global:SiCtx

    function New-RSku {
        param([string]$Category, [hashtable]$Extra = @{})
        $o = @{ trackExpiry = $true; category = $Category; leadTimeDays = 2; manualDailyUsage = 100 }
        foreach ($k in $Extra.Keys) { $o[$k] = $Extra[$k] }
        $sk = New-TestSku $o
        $base = [long](Get-DbScalar ("SELECT id FROM sku_units WHERE sku_id = " + $sk.Id + " AND factor = 1"))
        return @{ Id = $sk.Id; Code = $sk.Code; Base = $base }
    }
    function Add-RLot {
        param($Sku, [long]$Qty, [int]$ExpDays)
        $exp = [DateTime]::UtcNow.AddHours(7).AddDays($ExpDays).ToString('yyyy-MM-dd')
        $l = @{ skuId = $Sku.Id; unitId = $Sku.Base; enteredQty = $Qty; lotCode = 'A'; expiryDate = $exp; unitCost = 7777 }
        $r = Invoke-Api POST '/api/receipts' -Token (Get-Actor 'MANAGER').Token -Body @{ requestId = [guid]::NewGuid().ToString(); lines = @($l) }
        Assert-Status $r @(201) 'nhap lo'
    }
    function Get-Suggestion {
        param($Sku)
        $r = Invoke-Api GET ('/api/replenishment/suggestions/' + $Sku.Id) -Token (Get-Actor 'MANAGER').Token
        Assert-Status $r @(200) 'goi y'
        return $r
    }
    function New-Cat { return 'rp' + [guid]::NewGuid().ToString('N').Substring(0, 8) }

    Test-Case 'replenishment: OWNER va MANAGER xem duoc, STAFF 403, khong token 401, khong co gia nhap' {
        $cat = New-Cat
        $s = New-RSku $cat
        Add-RLot $s 100 60
        $path = '/api/replenishment/suggestions?category=' + $cat
        foreach ($tok in @((Get-OwnerToken), (Get-Actor 'MANAGER').Token)) {
            $r = Invoke-Api GET $path -Token $tok
            Assert-Status $r @(200) 'danh sach'
            Assert-Equal 1 $r.Body.totalItems 'so SKU'
            Assert-True ($r.Raw -notmatch 'unitCost') 'khong co gia nhap'
        }
        Assert-Problem (Invoke-Api GET $path -Token (Get-Actor 'STAFF').Token) 403 'FORBIDDEN' 'STAFF'
        Assert-Problem (Invoke-Api GET $path) 401 'UNAUTHENTICATED' 'khong token'
    }

    Test-Case 'replenishment: uoc tinh thu cong lam tron theo quy cach va khong ghi gi vao so cai' {
        $s = New-RSku (New-Cat) @{ orderPackQty = 12000 }
        Add-RLot $s 100 60
        $sql = 'SELECT count(*) FROM stock_movements'
        $before = [long](Get-DbScalar $sql)
        $x = (Get-Suggestion $s).Body.suggestion
        Assert-Equal 'MANUAL' $x.usageSource 'nguon d'
        Assert-Equal 0 $x.validDays 'D'
        Assert-Equal 400 ([int]$x.reorderPoint) 'ROP'
        Assert-Equal 'True' ([string]$x.needsOrder) 'can dat'
        Assert-Equal 12000 $x.suggestedQty 'Q'
        Assert-Equal $before ([long](Get-DbScalar $sql)) 'so dong so cai'
    }

    Test-Case 'replenishment: U khac availableQty va co canh bao EXPIRY_RISK' {
        $cat = New-Cat
        $s = New-RSku $cat @{ expiryWarnDays = 2 }
        Add-RLot $s 5000 20
        $r = Get-Suggestion $s
        Assert-Equal 5000 $r.Body.suggestion.availableQty 'availableQty'
        Assert-Equal 2100 ([int]$r.Body.suggestion.usableQty) 'U'
        Assert-Equal 2900 ([int]$r.Body.lots[0].wasteRiskQty) 'khong dung kip'
        $a = Invoke-Api GET ('/api/alerts?category=' + $cat + '&type=EXPIRY_RISK') -Token (Get-Actor 'STAFF').Token
        Assert-Status $a @(200) 'canh bao'
        Assert-Equal 1 $a.Body.totalItems 'EXPIRY_RISK'
    }

    Test-Case 'replenishment: REORDER chi OWNER va MANAGER thay' {
        $cat = New-Cat
        $s = New-RSku $cat
        Add-RLot $s 100 60
        $path = '/api/alerts?category=' + $cat + '&type=REORDER'
        $m = Invoke-Api GET $path -Token (Get-Actor 'MANAGER').Token
        Assert-Status $m @(200) 'MANAGER'
        Assert-Equal 1 $m.Body.totalItems 'MANAGER thay REORDER'
        $t = Invoke-Api GET $path -Token (Get-Actor 'STAFF').Token
        Assert-Status $t @(200) 'STAFF'
        Assert-Equal 0 $t.Body.totalItems 'STAFF khong thay'
    }

    Test-Case 'replenishment: 404, SKU vo hieu 422 SKU_INACTIVE, tham so sai 422 theo tung truong' {
        $tok = (Get-Actor 'MANAGER').Token
        Assert-Problem (Invoke-Api GET '/api/replenishment/suggestions/999999999' -Token $tok) 404 'NOT_FOUND' 'khong co SKU'
        $s = New-RSku (New-Cat)
        Assert-Status (Invoke-Api POST ('/api/skus/' + $s.Id + '/deactivate') -Token $tok) @(200) 'vo hieu SKU'
        Assert-Problem (Invoke-Api GET ('/api/replenishment/suggestions/' + $s.Id) -Token $tok) 422 'SKU_INACTIVE' 'vo hieu'
        foreach ($c in @(@('needsOrder=co', 'needsOrder'), @('supplierId=0', 'supplierId'), @('size=101', 'size'), @('page=-1', 'page'))) {
            $r = Invoke-Api GET ('/api/replenishment/suggestions?' + $c[0]) -Token $tok
            Assert-Problem $r 422 'VALIDATION_FAILED' $c[0]
            Assert-FieldError $r $c[1]
        }
    }
}
