# Suite Catalog: dia diem (chi doc), nha cung cap, SKU, don vi. Quyen: moi vai tro doc, OWNER va MANAGER ghi (D5).
Register-Suite -Name 'Catalog' -Kind 'Api' -Order 50 -Description 'Locations, Suppliers, SKUs, SKU Units' -Body {
    $ctx = $global:SiCtx
    $S = @{}

    # ---------------------------------------------------------------- locations
    Test-Case 'locations: danh sach co kho MAIN, ten tieng Viet dung UTF-8; xem theo id; id khong co -> 404' {
        $r = Invoke-Api GET '/api/locations' -Token (Get-OwnerToken)
        Assert-Status $r @(200) 'list locations'
        $main = @($r.Body.items | Where-Object { $_.code -ceq 'MAIN' })
        Assert-Equal 1 $main.Count 'so kho MAIN'
        Assert-Equal (Get-ViText 'kho-chinh') $main[0].name 'ten kho MAIN'
        $one = Invoke-Api GET ('/api/locations/' + $main[0].id) -Token (Get-OwnerToken)
        Assert-Status $one @(200) 'get location'
        Assert-Equal 'MAIN' $one.Body.code 'code'
        Assert-Problem (Invoke-Api GET '/api/locations/999999999' -Token (Get-OwnerToken)) 404 'NOT_FOUND' 'id khong co'
    }

    Test-Case 'locations: STAFF doc duoc; khong co API ghi (POST/PUT/DELETE -> 404 hoac 405); khong token 401' {
        $st = Get-Actor 'STAFF'
        Assert-Status (Invoke-Api GET '/api/locations' -Token $st.Token) @(200) 'STAFF doc'
        foreach ($m in @('POST', 'PUT', 'DELETE')) {
            $r = Invoke-Api $m '/api/locations' -Token (Get-OwnerToken) -Body @{ code = 'X'; name = 'X' }
            Assert-True (@(404, 405) -contains $r.Status) ($m + ' /api/locations phai la 404/405, thuc te ' + $r.Status)
        }
        Assert-Problem (Invoke-Api GET '/api/locations') 401 'UNAUTHENTICATED' 'khong token'
    }

    # ---------------------------------------------------------------- suppliers
    Test-Case 'suppliers: tao 201 (tuy chon leadTimeDays), ten duoc cat khoang trang, mac dinh active' {
        $nm = New-UniqueName 'ncc'
        $r = Invoke-Api POST '/api/suppliers' -Token (Get-OwnerToken) -Body @{ name = ('  ' + $nm + '  ') }
        Assert-Status $r @(201) 'tao NCC'
        Assert-Equal $nm $r.Body.name 'ten da cat khoang trang'
        Assert-True ($null -eq $r.Body.leadTimeDays) 'leadTimeDays mac dinh null'
        Assert-Equal 'True' $r.Body.active 'active'
        $S.sup = @{ Id = [long]$r.Body.id; Name = $nm }
    }

    Test-Case 'suppliers: trung ten (ke ca khac khoang trang) -> 409 SUPPLIER_NAME_TAKEN' {
        Assert-Problem (Invoke-Api POST '/api/suppliers' -Token (Get-OwnerToken) -Body @{ name = (' ' + $S.sup.Name) }) 409 'SUPPLIER_NAME_TAKEN' 'trung ten'
    }

    Test-Case 'suppliers: du lieu sai -> 422 theo tung truong (ten rong, qua dai, leadTimeDays am)' {
        $r1 = Invoke-Api POST '/api/suppliers' -Token (Get-OwnerToken) -Body @{ name = '   ' }
        Assert-Problem $r1 422 'VALIDATION_FAILED' 'ten rong'
        Assert-FieldError $r1 'name'
        Assert-Problem (Invoke-Api POST '/api/suppliers' -Token (Get-OwnerToken) -Body @{ name = ('a' * 101) }) 422 'VALIDATION_FAILED' 'ten 101 ky tu'
        $r3 = Invoke-Api POST '/api/suppliers' -Token (Get-OwnerToken) -Body @{ name = (New-UniqueName 'ncc'); leadTimeDays = -1 }
        Assert-Problem $r3 422 'VALIDATION_FAILED' 'leadTimeDays am'
        Assert-FieldError $r3 'leadTimeDays'
    }

    Test-Case 'suppliers: PUT thay toan bo (leadTimeDays vang = xoa), cung gia tri la no-op, doi sang ten da co -> 409, 404' {
        $r1 = Invoke-Api PUT ('/api/suppliers/' + $S.sup.Id) -Token (Get-OwnerToken) -Body @{ name = $S.sup.Name; leadTimeDays = 5 }
        Assert-Status $r1 @(200) 'PUT dat 5'
        Assert-Equal 5 $r1.Body.leadTimeDays 'leadTimeDays'
        $r2 = Invoke-Api PUT ('/api/suppliers/' + $S.sup.Id) -Token (Get-OwnerToken) -Body @{ name = $S.sup.Name; leadTimeDays = 5 }
        Assert-Status $r2 @(200) 'PUT khong doi'
        $r3 = Invoke-Api PUT ('/api/suppliers/' + $S.sup.Id) -Token (Get-OwnerToken) -Body @{ name = $S.sup.Name }
        Assert-Status $r3 @(200) 'PUT thieu leadTimeDays'
        Assert-True ($null -eq $r3.Body.leadTimeDays) 'leadTimeDays phai bi xoa (null)'
        $other = New-TestSupplier
        Assert-Problem (Invoke-Api PUT ('/api/suppliers/' + $S.sup.Id) -Token (Get-OwnerToken) -Body @{ name = $other.Name }) 409 'SUPPLIER_NAME_TAKEN' 'doi sang ten da co'
        Assert-Problem (Invoke-Api PUT '/api/suppliers/999999999' -Token (Get-OwnerToken) -Body @{ name = 'X' }) 404 'NOT_FOUND' 'id khong co'
        Assert-Problem (Invoke-Api PUT ('/api/suppliers/' + $S.sup.Id) -Token (Get-OwnerToken) -Body @{ name = '' }) 422 'VALIDATION_FAILED' 'ten rong'
    }

    Test-Case 'suppliers: khoa/mo, lap lai la no-op, loc active va q, phan trang' {
        $d = Invoke-Api POST ('/api/suppliers/' + $S.sup.Id + '/deactivate') -Token (Get-OwnerToken)
        Assert-Status $d @(200) 'khoa'
        Assert-Equal 'False' $d.Body.active 'active=false'
        Assert-Status (Invoke-Api POST ('/api/suppliers/' + $S.sup.Id + '/deactivate') -Token (Get-OwnerToken)) @(200) 'khoa lan hai'
        $q = [uri]::EscapeDataString($S.sup.Name)
        Assert-Equal 1 (Invoke-Api GET ('/api/suppliers?active=false&q=' + $q) -Token (Get-OwnerToken)).Body.totalItems 'loc active=false'
        Assert-Equal 0 (Invoke-Api GET ('/api/suppliers?active=true&q=' + $q) -Token (Get-OwnerToken)).Body.totalItems 'loc active=true'
        $a = Invoke-Api POST ('/api/suppliers/' + $S.sup.Id + '/activate') -Token (Get-OwnerToken)
        Assert-Equal 'True' $a.Body.active 'active=true'
        Assert-Status (Invoke-Api POST ('/api/suppliers/' + $S.sup.Id + '/activate') -Token (Get-OwnerToken)) @(200) 'mo lan hai'
        $page = Invoke-Api GET '/api/suppliers?size=1&page=0' -Token (Get-OwnerToken)
        Assert-Equal 1 @($page.Body.items).Count 'size=1'
        Assert-True ($page.Body.totalItems -ge 1) 'totalItems'
        Assert-Problem (Invoke-Api POST '/api/suppliers/999999999/deactivate' -Token (Get-OwnerToken)) 404 'NOT_FOUND' 'khoa id khong co'
        Assert-Problem (Invoke-Api GET '/api/suppliers/999999999' -Token (Get-OwnerToken)) 404 'NOT_FOUND' 'get id khong co'
    }

    Test-Case 'suppliers: phan quyen - STAFF doc duoc, ghi bi 403; MANAGER ghi duoc; khong token 401' {
        $st = Get-Actor 'STAFF'
        $mg = Get-Actor 'MANAGER'
        Assert-Status (Invoke-Api GET '/api/suppliers' -Token $st.Token) @(200) 'STAFF doc'
        Assert-Status (Invoke-Api GET ('/api/suppliers/' + $S.sup.Id) -Token $st.Token) @(200) 'STAFF xem'
        Assert-Problem (Invoke-Api POST '/api/suppliers' -Token $st.Token -Body @{ name = (New-UniqueName 'ncc') }) 403 'FORBIDDEN' 'STAFF tao'
        Assert-Problem (Invoke-Api PUT ('/api/suppliers/' + $S.sup.Id) -Token $st.Token -Body @{ name = $S.sup.Name }) 403 'FORBIDDEN' 'STAFF sua'
        Assert-Problem (Invoke-Api POST ('/api/suppliers/' + $S.sup.Id + '/deactivate') -Token $st.Token) 403 'FORBIDDEN' 'STAFF khoa'
        Assert-Status (Invoke-Api POST '/api/suppliers' -Token $mg.Token -Body @{ name = (New-UniqueName 'ncc-mg') }) @(201) 'MANAGER tao'
        Assert-Problem (Invoke-Api GET '/api/suppliers') 401 'UNAUTHENTICATED' 'khong token'
    }

    # ---------------------------------------------------------------- SKUs
    Test-Case 'skus: tao 201 - ma duoc chuan hoa chu hoa, sinh don vi goc factor=1 (D1), gia tri mac dinh, tieng Viet UTF-8' {
        $code = (New-UniqueName 'sku').ToUpperInvariant()
        $r = Invoke-Api POST '/api/skus' -Token (Get-OwnerToken) -Body @{ code = $code.ToLowerInvariant(); name = (Get-ViText 'sua-tuoi'); category = 'Sua'; baseUnit = 'ml'; trackExpiry = $true }
        Assert-Status $r @(201) 'tao SKU'
        Assert-Equal $code $r.Body.code 'code chu hoa'
        Assert-Equal (Get-ViText 'sua-tuoi') $r.Body.name 'ten tieng Viet'
        Assert-Equal 'ml' $r.Body.baseUnit 'baseUnit'
        Assert-Equal 'True' $r.Body.trackExpiry 'trackExpiry'
        Assert-Equal 0 $r.Body.minStock 'minStock mac dinh'
        Assert-Equal 7 $r.Body.reviewDays 'reviewDays mac dinh'
        Assert-Equal 2 $r.Body.safetyDays 'safetyDays mac dinh'
        Assert-Equal 7 $r.Body.expiryWarnDays 'expiryWarnDays mac dinh'
        Assert-Equal 'True' $r.Body.active 'active'
        $u = @($r.Body.units)
        Assert-Equal 1 $u.Count 'so don vi sau khi tao'
        Assert-Equal 'ml' $u[0].code 'don vi goc'
        Assert-Equal 1 $u[0].factor 'factor don vi goc'
        $S.sku = @{ Id = [long]$r.Body.id; Code = $code }
    }

    Test-Case 'skus: trung ma (ke ca khac hoa/thuong) -> 409 SKU_CODE_TAKEN' {
        Assert-Problem (Invoke-Api POST '/api/skus' -Token (Get-OwnerToken) -Body @{ code = $S.sku.Code.ToLowerInvariant(); name = 'X'; baseUnit = 'g'; trackExpiry = $false }) 409 'SKU_CODE_TAKEN' 'trung ma'
    }

    Test-Case 'skus: du lieu sai -> 422 theo tung truong (ma, baseUnit, thieu trackExpiry, so am, shelfLifeDays=0, nhieu chu so thap phan)' {
        $r = Invoke-Api POST '/api/skus' -Token (Get-OwnerToken) -Body @{ code = '!!'; name = ''; baseUnit = 'kg'; minStock = -1; shelfLifeDays = 0; reviewDays = 0; manualDailyUsage = 0.12345 }
        Assert-Problem $r 422 'VALIDATION_FAILED' 'nhieu loi'
        foreach ($f in @('code', 'name', 'baseUnit', 'trackExpiry', 'minStock', 'shelfLifeDays', 'reviewDays', 'manualDailyUsage')) { Assert-FieldError $r $f }
        $r2 = Invoke-Api POST '/api/skus' -Token (Get-OwnerToken) -Body @{ code = (New-UniqueName 'sku'); name = ('n' * 151); baseUnit = 'g'; trackExpiry = $false }
        Assert-Problem $r2 422 'VALIDATION_FAILED' 'ten 151 ky tu'
    }

    Test-Case 'skus: NCC khong ton tai hoac dang bi khoa khong duoc gan moi -> 422; NCC hoat dong duoc gan' {
        $sup = New-TestSupplier
        $ok = Invoke-Api POST '/api/skus' -Token (Get-OwnerToken) -Body @{ code = (New-UniqueName 'sku').ToUpperInvariant(); name = 'Co NCC'; baseUnit = 'g'; trackExpiry = $false; supplierId = $sup.Id }
        Assert-Status $ok @(201) 'gan NCC hoat dong'
        Assert-Equal $sup.Id $ok.Body.supplierId 'supplierId'
        $S.skuWithSup = @{ Id = [long]$ok.Body.id; SupplierId = $sup.Id }
        $r0 = Invoke-Api POST '/api/skus' -Token (Get-OwnerToken) -Body @{ code = (New-UniqueName 'sku').ToUpperInvariant(); name = 'X'; baseUnit = 'g'; trackExpiry = $false; supplierId = 999999999 }
        Assert-Problem $r0 422 'VALIDATION_FAILED' 'NCC khong ton tai'
        Assert-FieldError $r0 'supplierId'
        Assert-Status (Invoke-Api POST ('/api/suppliers/' + $sup.Id + '/deactivate') -Token (Get-OwnerToken)) @(200) 'khoa NCC'
        $r1 = Invoke-Api POST '/api/skus' -Token (Get-OwnerToken) -Body @{ code = (New-UniqueName 'sku').ToUpperInvariant(); name = 'X'; baseUnit = 'g'; trackExpiry = $false; supplierId = $sup.Id }
        Assert-Problem $r1 422 'VALIDATION_FAILED' 'NCC bi khoa'
        Assert-FieldError $r1 'supplierId'
    }

    Test-Case 'skus: SKU dang giu NCC da bi khoa van sua duoc (giu nguyen NCC), gan NCC khoa cho SKU khac bi 422' {
        # skuWithSup da duoc gan NCC o test truoc; NCC do da bi khoa
        $detail = Invoke-Api GET ('/api/skus/' + $S.skuWithSup.Id) -Token (Get-OwnerToken)
        Assert-Status $detail @(200) 'get'
        $r = Invoke-Api PUT ('/api/skus/' + $S.skuWithSup.Id) -Token (Get-OwnerToken) -Body @{ name = 'Doi ten'; minStock = 1; reviewDays = 7; safetyDays = 2; expiryWarnDays = 7; supplierId = $S.skuWithSup.SupplierId }
        Assert-Status $r @(200) 'PUT giu NCC da khoa'
        Assert-Equal $S.skuWithSup.SupplierId $r.Body.supplierId 'supplierId giu nguyen'
        $other = New-TestSku
        $bad = Invoke-Api PUT ('/api/skus/' + $other.Id) -Token (Get-OwnerToken) -Body @{ name = 'X'; minStock = 0; reviewDays = 7; safetyDays = 2; expiryWarnDays = 7; supplierId = $S.skuWithSup.SupplierId }
        Assert-Problem $bad 422 'VALIDATION_FAILED' 'gan NCC khoa cho SKU khac'
    }

    Test-Case 'skus: PUT thay toan bo - bat buoc name/minStock/reviewDays/safetyDays/expiryWarnDays; truong tuy chon vang = xoa; khong doi code/baseUnit/trackExpiry' {
        $sk = New-TestSku @{ category = 'Ban dau'; leadTimeDays = 4; shelfLifeDays = 30; orderPackQty = 12; moqQty = 24 }
        $miss = Invoke-Api PUT ('/api/skus/' + $sk.Id) -Token (Get-OwnerToken) -Body @{ name = 'X' }
        Assert-Problem $miss 422 'VALIDATION_FAILED' 'thieu truong bat buoc'
        foreach ($f in @('minStock', 'reviewDays', 'safetyDays', 'expiryWarnDays')) { Assert-FieldError $miss $f }
        $r = Invoke-Api PUT ('/api/skus/' + $sk.Id) -Token (Get-OwnerToken) -Body @{ code = 'KHAC-MA'; baseUnit = 'g'; trackExpiry = $true; name = 'Ten moi'; minStock = 10; reviewDays = 5; safetyDays = 1; expiryWarnDays = 3 }
        Assert-Status $r @(200) 'PUT'
        Assert-Equal $sk.Code $r.Body.code 'code khong doi'
        Assert-Equal 'ml' $r.Body.baseUnit 'baseUnit khong doi'
        Assert-Equal 'False' $r.Body.trackExpiry 'trackExpiry khong doi'
        Assert-Equal 'Ten moi' $r.Body.name 'name'
        Assert-Equal 10 $r.Body.minStock 'minStock'
        Assert-True ($null -eq $r.Body.category) 'category vang -> null'
        Assert-True ($null -eq $r.Body.leadTimeDays -and $null -eq $r.Body.shelfLifeDays -and $null -eq $r.Body.orderPackQty -and $null -eq $r.Body.moqQty) 'cac truong tuy chon vang -> null'
        $same = Invoke-Api PUT ('/api/skus/' + $sk.Id) -Token (Get-OwnerToken) -Body @{ name = 'Ten moi'; minStock = 10; reviewDays = 5; safetyDays = 1; expiryWarnDays = 3 }
        Assert-Status $same @(200) 'PUT khong doi (no-op)'
        Assert-Problem (Invoke-Api PUT '/api/skus/999999999' -Token (Get-OwnerToken) -Body @{ name = 'X'; minStock = 0; reviewDays = 7; safetyDays = 2; expiryWarnDays = 7 }) 404 'NOT_FOUND' 'id khong co'
    }

    Test-Case 'skus: danh sach - loc q/category/active/supplierId, phan trang, size sai -> 422, id khong co -> 404' {
        $sup = New-TestSupplier
        $sk = New-TestSku @{ category = 'LocThu'; supplierId = $sup.Id; name = 'Loc thu SKU' }
        Assert-Equal 1 (Invoke-Api GET ('/api/skus?q=' + [uri]::EscapeDataString($sk.Code)) -Token (Get-OwnerToken)).Body.totalItems 'loc q theo ma'
        Assert-Equal 1 (Invoke-Api GET ('/api/skus?supplierId=' + $sup.Id) -Token (Get-OwnerToken)).Body.totalItems 'loc supplierId'
        Assert-Equal 1 (Invoke-Api GET ('/api/skus?category=locthu&supplierId=' + $sup.Id) -Token (Get-OwnerToken)).Body.totalItems 'loc category (khong phan biet hoa thuong)'
        Assert-Status (Invoke-Api POST ('/api/skus/' + $sk.Id + '/deactivate') -Token (Get-OwnerToken)) @(200) 'khoa'
        Assert-Equal 0 (Invoke-Api GET ('/api/skus?active=true&supplierId=' + $sup.Id) -Token (Get-OwnerToken)).Body.totalItems 'active=true sau khi khoa'
        Assert-Equal 1 (Invoke-Api GET ('/api/skus?active=false&supplierId=' + $sup.Id) -Token (Get-OwnerToken)).Body.totalItems 'active=false'
        $page = Invoke-Api GET '/api/skus?size=1&page=0' -Token (Get-OwnerToken)
        Assert-Equal 1 @($page.Body.items).Count 'size=1'
        Assert-Problem (Invoke-Api GET '/api/skus?size=101' -Token (Get-OwnerToken)) 422 'VALIDATION_FAILED' 'size=101'
        Assert-Problem (Invoke-Api GET '/api/skus?page=-1' -Token (Get-OwnerToken)) 422 'VALIDATION_FAILED' 'page=-1'
        Assert-Problem (Invoke-Api GET '/api/skus/999999999' -Token (Get-OwnerToken)) 404 'NOT_FOUND' 'id khong co'
    }

    Test-Case 'skus: khoa/mo, lap lai la no-op; 404 cho id khong co' {
        $sk = New-TestSku
        $d = Invoke-Api POST ('/api/skus/' + $sk.Id + '/deactivate') -Token (Get-OwnerToken)
        Assert-Status $d @(200) 'khoa'
        Assert-Equal 'False' $d.Body.active 'active=false'
        Assert-Status (Invoke-Api POST ('/api/skus/' + $sk.Id + '/deactivate') -Token (Get-OwnerToken)) @(200) 'khoa lan hai'
        $a = Invoke-Api POST ('/api/skus/' + $sk.Id + '/activate') -Token (Get-OwnerToken)
        Assert-Equal 'True' $a.Body.active 'active=true'
        Assert-Status (Invoke-Api POST ('/api/skus/' + $sk.Id + '/activate') -Token (Get-OwnerToken)) @(200) 'mo lan hai'
        Assert-Problem (Invoke-Api POST '/api/skus/999999999/deactivate' -Token (Get-OwnerToken)) 404 'NOT_FOUND' 'khoa id khong co'
    }

    # ---------------------------------------------------------------- SKU units
    Test-Case 'units: them don vi 201 (tra chi tiet SKU), danh sach don vi, ma duoc chuan hoa chu thuong' {
        $sk = New-TestSku @{ baseUnit = 'ml' }
        $r = Invoke-Api POST ('/api/skus/' + $sk.Id + '/units') -Token (Get-OwnerToken) -Body @{ code = 'Hop'; factor = 1000 }
        Assert-Status $r @(201) 'them don vi'
        $u = @($r.Body.units)
        Assert-Equal 2 $u.Count 'so don vi'
        $hop = @($u | Where-Object { $_.code -ceq 'hop' })
        Assert-Equal 1 $hop.Count 'don vi hop (chu thuong)'
        Assert-Equal 1000 $hop[0].factor 'factor'
        $list = Invoke-Api GET ('/api/skus/' + $sk.Id + '/units') -Token (Get-OwnerToken)
        Assert-Status $list @(200) 'GET units'
        Assert-Equal 2 @($list.Body).Count 'so don vi trong danh sach'
        $S.unitSku = $sk
    }

    Test-Case 'units: trung ma (ke ca don vi goc va khac hoa/thuong) -> 409 UNIT_CODE_TAKEN' {
        Assert-Problem (Invoke-Api POST ('/api/skus/' + $S.unitSku.Id + '/units') -Token (Get-OwnerToken) -Body @{ code = 'HOP'; factor = 500 }) 409 'UNIT_CODE_TAKEN' 'trung hop'
        Assert-Problem (Invoke-Api POST ('/api/skus/' + $S.unitSku.Id + '/units') -Token (Get-OwnerToken) -Body @{ code = 'ml'; factor = 500 }) 409 'UNIT_CODE_TAKEN' 'trung don vi goc'
    }

    Test-Case 'units: factor = 1 (hoac <= 0), thieu ma, ma sai ky tu -> 422; SKU khong co -> 404' {
        foreach ($f in @(1, 0, -5)) {
            $r = Invoke-Api POST ('/api/skus/' + $S.unitSku.Id + '/units') -Token (Get-OwnerToken) -Body @{ code = ('dv' + [math]::Abs($f)); factor = $f }
            Assert-Problem $r 422 'VALIDATION_FAILED' ('factor ' + $f)
            Assert-FieldError $r 'factor'
        }
        $r2 = Invoke-Api POST ('/api/skus/' + $S.unitSku.Id + '/units') -Token (Get-OwnerToken) -Body @{ factor = 10 }
        Assert-Problem $r2 422 'VALIDATION_FAILED' 'thieu ma'
        Assert-FieldError $r2 'code'
        Assert-Problem (Invoke-Api POST ('/api/skus/' + $S.unitSku.Id + '/units') -Token (Get-OwnerToken) -Body @{ code = '!!'; factor = 10 }) 422 'VALIDATION_FAILED' 'ma sai ky tu'
        Assert-Problem (Invoke-Api POST '/api/skus/999999999/units' -Token (Get-OwnerToken) -Body @{ code = 'x1'; factor = 10 }) 404 'NOT_FOUND' 'SKU khong co'
        Assert-Problem (Invoke-Api GET '/api/skus/999999999/units' -Token (Get-OwnerToken)) 404 'NOT_FOUND' 'GET units SKU khong co'
    }

    Test-Case 'units: them don vi cho SKU dang bi khoa van duoc phep' {
        $sk = New-TestSku
        Assert-Status (Invoke-Api POST ('/api/skus/' + $sk.Id + '/deactivate') -Token (Get-OwnerToken)) @(200) 'khoa SKU'
        Assert-Status (Invoke-Api POST ('/api/skus/' + $sk.Id + '/units') -Token (Get-OwnerToken) -Body @{ code = 'thung'; factor = 24 }) @(201) 'them don vi cho SKU bi khoa'
    }

    # ---------------------------------------------------------------- phan quyen
    Test-Case 'skus/units: STAFF doc duoc, ghi bi 403; MANAGER ghi duoc; khong token 401' {
        $st = Get-Actor 'STAFF'
        $mg = Get-Actor 'MANAGER'
        $sk = New-TestSku
        Assert-Status (Invoke-Api GET '/api/skus' -Token $st.Token) @(200) 'STAFF doc'
        Assert-Status (Invoke-Api GET ('/api/skus/' + $sk.Id) -Token $st.Token) @(200) 'STAFF xem'
        Assert-Status (Invoke-Api GET ('/api/skus/' + $sk.Id + '/units') -Token $st.Token) @(200) 'STAFF xem don vi'
        $body = @{ code = (New-UniqueName 'sku').ToUpperInvariant(); name = 'X'; baseUnit = 'g'; trackExpiry = $false }
        Assert-Problem (Invoke-Api POST '/api/skus' -Token $st.Token -Body $body) 403 'FORBIDDEN' 'STAFF tao'
        Assert-Problem (Invoke-Api PUT ('/api/skus/' + $sk.Id) -Token $st.Token -Body @{ name = 'X'; minStock = 0; reviewDays = 7; safetyDays = 2; expiryWarnDays = 7 }) 403 'FORBIDDEN' 'STAFF sua'
        Assert-Problem (Invoke-Api POST ('/api/skus/' + $sk.Id + '/deactivate') -Token $st.Token) 403 'FORBIDDEN' 'STAFF khoa'
        Assert-Problem (Invoke-Api POST ('/api/skus/' + $sk.Id + '/units') -Token $st.Token -Body @{ code = 'hop'; factor = 10 }) 403 'FORBIDDEN' 'STAFF them don vi'
        Assert-Status (Invoke-Api POST '/api/skus' -Token $mg.Token -Body $body) @(201) 'MANAGER tao'
        Assert-Status (Invoke-Api POST ('/api/skus/' + $sk.Id + '/units') -Token $mg.Token -Body @{ code = 'hop'; factor = 10 }) @(201) 'MANAGER them don vi'
        Assert-Problem (Invoke-Api GET '/api/skus') 401 'UNAUTHENTICATED' 'khong token'
    }

    # ---------------------------------------------------------------- dong thoi, tan cong don gian
    Test-Case 'skus: 5 vong tao song song cung ma -> moi vong dung mot 201 va mot 409, chi mot SKU' {
        for ($i = 1; $i -le 5; $i++) {
            $code = (New-UniqueName 'race').ToUpperInvariant()
            $b = @{ code = $code; name = 'Race'; baseUnit = 'g'; trackExpiry = $false }
            $res = Invoke-ApiParallel @(
                @{ Method = 'POST'; Path = '/api/skus'; Token = (Get-OwnerToken); Body = $b },
                @{ Method = 'POST'; Path = '/api/skus'; Token = (Get-OwnerToken); Body = $b }
            )
            Assert-Equal 1 @($res | Where-Object { $_.Status -eq 201 }).Count ('vong ' + $i + ': so 201')
            Assert-Equal 1 @($res | Where-Object { $_.Status -eq 409 }).Count ('vong ' + $i + ': so 409')
            Assert-Equal 1 (Invoke-Api GET ('/api/skus?q=' + [uri]::EscapeDataString($code)) -Token (Get-OwnerToken)).Body.totalItems ('vong ' + $i + ': so SKU')
            $S.lastRaceCode = $code
        }
    }

    Test-Case 'skus: dem trong database sau dua - mot SKU, mot don vi goc, mot dong audit CREATE' -NeedsDb {
        $c = $S.lastRaceCode
        Assert-Equal 1 ([int](Get-DbScalar ("SELECT count(*) FROM skus WHERE code = '" + $c + "'"))) 'so SKU'
        Assert-Equal 1 ([int](Get-DbScalar ("SELECT count(*) FROM sku_units u JOIN skus s ON s.id = u.sku_id WHERE s.code = '" + $c + "'"))) 'so don vi'
        Assert-Equal 1 ([int](Get-DbScalar ("SELECT count(*) FROM audit_log a JOIN skus s ON s.id = a.entity_id WHERE a.entity_type = 'SKU' AND a.action = 'CREATE' AND s.code = '" + $c + "'"))) 'so dong audit CREATE'
    }

    Test-Case 'tim kiem: ky tu dac biet (%, _, dau nhay, SQL) duoc coi la chu thuong, khong loi 500' {
        foreach ($needle in @('%', '_', "'", "x'; DROP TABLE skus; --", '\')) {
            $q = [uri]::EscapeDataString($needle)
            foreach ($path in @('/api/skus?q=', '/api/suppliers?q=', '/api/users?q=')) {
                $r = Invoke-Api GET ($path + $q) -Token (Get-OwnerToken)
                Assert-Status $r @(200) ($path + ' voi ky tu dac biet')
                Assert-Equal 0 $r.Body.totalItems ($path + ' ket qua')
            }
        }
        Assert-Status (Invoke-Api GET '/api/skus?size=1' -Token (Get-OwnerToken)) @(200) 'bang skus van con'
    }
}
