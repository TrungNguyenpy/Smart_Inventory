# Suite Validation: dinh dang loi RFC 9457, ma HTTP chung (401/403/404/405/415/400/422), requestId, khong lo chi tiet noi bo.
Register-Suite -Name 'Validation' -Kind 'Api' -Order 60 -Description 'Validation va ma loi HTTP' -Body {
    $ctx = $global:SiCtx
    $protected = @('/api/auth/me', '/api/users', '/api/suppliers', '/api/skus', '/api/locations')

    Test-Case '401: moi duong bao ve khong token -> UNAUTHENTICATED dung dinh dang problem+json' {
        foreach ($p in $protected) { Assert-Problem (Invoke-Api GET $p) 401 'UNAUTHENTICATED' ('GET ' + $p) }
    }

    Test-Case '403: STAFF vao /api/users -> FORBIDDEN dung dinh dang problem+json' {
        $st = Get-Actor 'STAFF'
        Assert-Problem (Invoke-Api GET '/api/users' -Token $st.Token) 403 'FORBIDDEN' 'STAFF /api/users'
    }

    Test-Case '404: duong khong ton tai (da dang nhap) -> NOT_FOUND; chua dang nhap -> 401' {
        Assert-Problem (Invoke-Api GET '/api/khong-co-duong-nay' -Token (Get-OwnerToken)) 404 'NOT_FOUND' 'duong la'
        Assert-Problem (Invoke-Api GET '/api/khong-co-duong-nay') 401 'UNAUTHENTICATED' 'duong la khong token'
    }

    Test-Case '405: phuong thuc khong ho tro -> METHOD_NOT_ALLOWED' {
        Assert-Problem (Invoke-Api DELETE '/api/skus/1' -Token (Get-OwnerToken)) 405 'METHOD_NOT_ALLOWED' 'DELETE /api/skus/1'
        Assert-Problem (Invoke-Api GET '/api/auth/login' -Token (Get-OwnerToken)) 405 'METHOD_NOT_ALLOWED' 'GET /api/auth/login'
    }

    Test-Case '400: JSON hong -> BAD_REQUEST, khong lap lai noi dung gui len' {
        $r = Invoke-Api POST '/api/suppliers' -Token (Get-OwnerToken) -RawBody '{"name": "bi-cat-giua-chung' -ContentType 'application/json'
        Assert-Problem $r 400 'BAD_REQUEST' 'JSON hong'
        Assert-True ($r.Raw -notmatch 'bi-cat-giua-chung') 'loi khong duoc lap lai noi dung gui len'
        $r2 = Invoke-Api POST '/api/auth/login' -RawBody '{"username": 123abc' -ContentType 'application/json'
        Assert-Problem $r2 400 'BAD_REQUEST' 'JSON hong khi dang nhap'
    }

    Test-Case '400: id khong phai so -> BAD_REQUEST' {
        Assert-Problem (Invoke-Api GET '/api/users/abc' -Token (Get-OwnerToken)) 400 'BAD_REQUEST' 'users/abc'
        Assert-Problem (Invoke-Api GET '/api/skus/abc' -Token (Get-OwnerToken)) 400 'BAD_REQUEST' 'skus/abc'
        Assert-Problem (Invoke-Api GET '/api/suppliers/1.5' -Token (Get-OwnerToken)) 400 'BAD_REQUEST' 'suppliers/1.5'
    }

    Test-Case '415: Content-Type khong ho tro -> UNSUPPORTED_MEDIA_TYPE' {
        Assert-Problem (Invoke-Api POST '/api/suppliers' -Token (Get-OwnerToken) -RawBody 'name=x' -ContentType 'text/plain') 415 'UNSUPPORTED_MEDIA_TYPE' 'text/plain'
    }

    Test-Case '422: cau truc errors la danh sach {field, message}, khong lap lai gia tri nhap' {
        $secretish = 'GiaTriNhayCam123'
        $r = Invoke-Api POST '/api/users' -Token (Get-OwnerToken) -Body @{ username = 'a b'; fullName = 'X'; role = $secretish; password = 'ngan' }
        Assert-Problem $r 422 'VALIDATION_FAILED' 'user sai'
        $errs = @($r.Body.errors)
        Assert-True ($errs.Count -ge 1) 'thieu danh sach errors'
        foreach ($e in $errs) {
            Assert-NotEmpty $e.field 'errors[].field'
            Assert-NotEmpty $e.message 'errors[].message'
        }
        Assert-True ($r.Raw -notmatch $secretish -and $r.Raw -notmatch 'ngan') 'loi khong duoc lap lai gia tri nhap'
    }

    Test-Case '422: phan trang sai tren users, suppliers, skus, locations (field page/size)' {
        foreach ($p in @('/api/users', '/api/suppliers', '/api/skus', '/api/locations')) {
            $r1 = Invoke-Api GET ($p + '?page=-1') -Token (Get-OwnerToken)
            Assert-Problem $r1 422 'VALIDATION_FAILED' ($p + ' page=-1')
            Assert-FieldError $r1 'page'
            $r2 = Invoke-Api GET ($p + '?size=101') -Token (Get-OwnerToken)
            Assert-Problem $r2 422 'VALIDATION_FAILED' ($p + ' size=101')
            Assert-FieldError $r2 'size'
        }
    }

    Test-Case 'requestId: gui X-Request-Id hop le thi duoc giu nguyen; khong hop le thi server tu sinh; co o ca phan hoi thanh cong' {
        $mine = 'e2e-req-' + (New-RandomText 10)
        $r = Invoke-Api GET '/api/auth/me' -Headers @{ 'X-Request-Id' = $mine }
        Assert-Problem $r 401 'UNAUTHENTICATED' 'loi voi X-Request-Id'
        Assert-Equal $mine $r.Body.requestId 'requestId trong body'
        Assert-Equal $mine $r.Headers['x-request-id'] 'header X-Request-Id'
        $bad = Invoke-Api GET '/api/auth/me' -Headers @{ 'X-Request-Id' = 'x y' }
        Assert-True ($bad.Body.requestId -ne 'x y' -and $bad.Body.requestId.Length -ge 8) 'X-Request-Id khong hop le phai bi thay'
        $ok = Invoke-Api GET '/api/locations' -Token (Get-OwnerToken)
        Assert-NotEmpty $ok.Headers['x-request-id'] 'header X-Request-Id o phan hoi thanh cong'
    }

    Test-Case 'khong lo thong tin noi bo trong moi loai loi (stack trace, ten lop, SQL)' {
        $bodies = @(
            (Invoke-Api GET '/api/users/abc' -Token (Get-OwnerToken)),
            (Invoke-Api POST '/api/skus' -Token (Get-OwnerToken) -RawBody '{' -ContentType 'application/json'),
            (Invoke-Api GET '/api/khong-co' -Token (Get-OwnerToken)),
            (Invoke-Api POST '/api/skus' -Token (Get-OwnerToken) -Body @{ code = 'a'; baseUnit = 'x' })
        )
        foreach ($b in $bodies) {
            Assert-True ($b.Raw -notmatch 'Exception|\bat com\.|\bat org\.|org\.springframework|org\.postgresql|org\.hibernate|java\.lang|SELECT |INSERT |smartinv_') ('body loi lo thong tin noi bo (HTTP ' + $b.Status + ')')
        }
    }

    Test-Case 'phan hoi thanh cong la application/json (khong lo Server/X-Powered-By chi tiet)' {
        $r = Invoke-Api GET '/api/locations' -Token (Get-OwnerToken)
        Assert-True ($r.ContentType -match 'application/json') ('Content-Type: ' + $r.ContentType)
        Assert-True (-not $r.Headers.ContainsKey('x-powered-by')) 'khong duoc co X-Powered-By'
    }
}
