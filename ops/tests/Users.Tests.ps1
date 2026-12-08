# Suite Users: quan ly nguoi dung (chi OWNER) va phan quyen theo vai tro. Quy tac OWNER cuoi cung nam o suite LastOwner.
Register-Suite -Name 'Users' -Kind 'Api' -Order 40 -Description 'User Management va Authorization' -Body {
    $ctx = $global:SiCtx
    $S = @{}

    Test-Case 'tao nguoi dung: 201, username chuan hoa chu thuong, khong tra mat khau' {
        $un = New-UniqueName 'newuser'
        $pw = New-TestPassword
        $r = Invoke-Api POST '/api/users' -Token (Get-OwnerToken) -Body @{ username = $un.ToUpperInvariant(); fullName = (Get-ViText 'nguyen'); role = 'MANAGER'; password = $pw }
        Assert-Status $r @(201) 'tao user'
        Assert-Equal $un $r.Body.username 'username (chu thuong)'
        Assert-Equal (Get-ViText 'nguyen') $r.Body.fullName 'fullName tieng Viet (UTF-8 hai chieu)'
        Assert-Equal 'MANAGER' $r.Body.role 'role'
        Assert-Equal 'True' $r.Body.active 'active'
        Assert-True ($r.Raw -notmatch '(?i)password|hash') 'response khong duoc chua mat khau/hash'
        $S.created = @{ Id = [long]$r.Body.id; Username = $un; Password = $pw }
    }

    Test-Case 'tao nguoi dung: trung username (ke ca khac hoa/thuong) -> 409 USERNAME_TAKEN' {
        $r = Invoke-Api POST '/api/users' -Token (Get-OwnerToken) -Body @{ username = $S.created.Username.ToUpperInvariant(); fullName = 'Trung'; role = 'STAFF'; password = (New-TestPassword) }
        Assert-Problem $r 409 'USERNAME_TAKEN' 'trung username'
    }

    Test-Case 'tao nguoi dung: truong rong -> 422 theo tung truong; du lieu sai -> 422' {
        $r1 = Invoke-Api POST '/api/users' -Token (Get-OwnerToken) -Body @{ username = ''; fullName = ''; role = ''; password = '' }
        Assert-Problem $r1 422 'VALIDATION_FAILED' 'truong rong'
        foreach ($f in @('username', 'fullName', 'role', 'password')) { Assert-FieldError $r1 $f }
        $r2 = Invoke-Api POST '/api/users' -Token (Get-OwnerToken) -Body @{ username = 'a b'; fullName = 'X'; role = 'ADMIN'; password = 'ngan' }
        Assert-Problem $r2 422 'VALIDATION_FAILED' 'du lieu sai'
        Assert-True ($r2.Raw -notmatch 'ngan') 'loi khong duoc lap lai mat khau da nhap'
    }

    Test-Case 'danh sach: loc q, role, phan trang, kich thuoc sai -> 422' {
        $r = Invoke-Api GET ('/api/users?q=' + [uri]::EscapeDataString($S.created.Username)) -Token (Get-OwnerToken)
        Assert-Status $r @(200) 'list q'
        Assert-Equal 1 $r.Body.totalItems 'totalItems'
        Assert-Equal $S.created.Username (@($r.Body.items)[0].username) 'item dau'
        $r2 = Invoke-Api GET '/api/users?role=MANAGER&size=1&page=0' -Token (Get-OwnerToken)
        Assert-Status $r2 @(200) 'list role'
        Assert-Equal 1 @($r2.Body.items).Count 'so item'
        Assert-Equal 'MANAGER' (@($r2.Body.items)[0].role) 'role loc'
        Assert-Equal 0 @((Invoke-Api GET '/api/users?page=9999&size=5' -Token (Get-OwnerToken)).Body.items).Count 'trang qua cuoi'
        Assert-Problem (Invoke-Api GET '/api/users?size=0' -Token (Get-OwnerToken)) 422 'VALIDATION_FAILED' 'size=0'
        Assert-Problem (Invoke-Api GET '/api/users?size=101' -Token (Get-OwnerToken)) 422 'VALIDATION_FAILED' 'size=101'
        Assert-True ($r.Raw -notmatch '(?i)password|hash') 'danh sach khong duoc chua mat khau/hash'
    }

    Test-Case 'xem theo id: 200; id khong ton tai -> 404 NOT_FOUND' {
        $r = Invoke-Api GET ('/api/users/' + $S.created.Id) -Token (Get-OwnerToken)
        Assert-Status $r @(200) 'get'
        Assert-Equal $S.created.Username $r.Body.username 'username'
        Assert-Problem (Invoke-Api GET '/api/users/999999999' -Token (Get-OwnerToken)) 404 'NOT_FOUND' 'id khong co'
    }

    Test-Case 'phan quyen: MANAGER va STAFF bi 403 tren toan bo /api/users; khong token 401' {
        foreach ($role in @('MANAGER', 'STAFF')) {
            $a = Get-Actor $role
            Assert-Problem (Invoke-Api GET '/api/users' -Token $a.Token) 403 'FORBIDDEN' ($role + ' list')
            Assert-Problem (Invoke-Api GET ('/api/users/' + $S.created.Id) -Token $a.Token) 403 'FORBIDDEN' ($role + ' get')
            Assert-Problem (Invoke-Api POST '/api/users' -Token $a.Token -Body @{ username = (New-UniqueName 'x'); fullName = 'X'; role = 'STAFF'; password = (New-TestPassword) }) 403 'FORBIDDEN' ($role + ' tao')
            Assert-Problem (Invoke-Api PATCH ('/api/users/' + $S.created.Id) -Token $a.Token -Body @{ fullName = 'Y' }) 403 'FORBIDDEN' ($role + ' patch')
            Assert-Problem (Invoke-Api PUT ('/api/users/' + $S.created.Id + '/role') -Token $a.Token -Body @{ role = 'STAFF' }) 403 'FORBIDDEN' ($role + ' doi vai tro')
            Assert-Problem (Invoke-Api POST ('/api/users/' + $S.created.Id + '/deactivate') -Token $a.Token) 403 'FORBIDDEN' ($role + ' khoa')
            Assert-Problem (Invoke-Api POST ('/api/users/' + $S.created.Id + '/reset-password') -Token $a.Token -Body @{ newPassword = (New-TestPassword) }) 403 'FORBIDDEN' ($role + ' reset')
        }
        Assert-Problem (Invoke-Api GET '/api/users') 401 'UNAUTHENTICATED' 'khong token'
    }

    Test-Case 'cap nhat ho ten (PATCH): 200; trong -> 422; id khong co -> 404; username khong doi' {
        $r = Invoke-Api PATCH ('/api/users/' + $S.created.Id) -Token (Get-OwnerToken) -Body @{ fullName = 'Ten Moi' }
        Assert-Status $r @(200) 'patch'
        Assert-Equal 'Ten Moi' $r.Body.fullName 'fullName'
        Assert-Equal $S.created.Username $r.Body.username 'username bat bien'
        Assert-Problem (Invoke-Api PATCH ('/api/users/' + $S.created.Id) -Token (Get-OwnerToken) -Body @{ fullName = '' }) 422 'VALIDATION_FAILED' 'ho ten rong'
        Assert-Problem (Invoke-Api PATCH '/api/users/999999999' -Token (Get-OwnerToken) -Body @{ fullName = 'X' }) 404 'NOT_FOUND' 'id khong co'
    }

    Test-Case 'doi vai tro: co hieu luc ngay voi token cu (role doc tu database moi request)' {
        $u = New-TestUser -Role 'STAFF' -Prefix 'role'
        $tok = Get-UserToken $u
        $body = @{ name = (New-UniqueName 'ncc-role') }
        Assert-Problem (Invoke-Api POST '/api/suppliers' -Token $tok -Body $body) 403 'FORBIDDEN' 'STAFF tao NCC'
        $up = Invoke-Api PUT ('/api/users/' + $u.Id + '/role') -Token (Get-OwnerToken) -Body @{ role = 'MANAGER' }
        Assert-Status $up @(200) 'nang MANAGER'
        Assert-Equal 'MANAGER' $up.Body.role 'role moi'
        Assert-Status (Invoke-Api POST '/api/suppliers' -Token $tok -Body $body) @(201) 'MANAGER tao NCC voi token cu'
        $down = Invoke-Api PUT ('/api/users/' + $u.Id + '/role') -Token (Get-OwnerToken) -Body @{ role = 'STAFF' }
        Assert-Status $down @(200) 'ha STAFF'
        Assert-Problem (Invoke-Api POST '/api/suppliers' -Token $tok -Body @{ name = (New-UniqueName 'ncc-role') }) 403 'FORBIDDEN' 'STAFF sau khi ha'
        Assert-Problem (Invoke-Api PUT ('/api/users/' + $u.Id + '/role') -Token (Get-OwnerToken) -Body @{ role = 'ADMIN' }) 422 'VALIDATION_FAILED' 'vai tro khong hop le'
        Assert-Problem (Invoke-Api PUT '/api/users/999999999/role' -Token (Get-OwnerToken) -Body @{ role = 'STAFF' }) 404 'NOT_FOUND' 'id khong co'
    }

    Test-Case 'khoa/mo: nguoi bi khoa mat dang nhap va token cu ngay lap tuc; khoa lap lai la no-op; mo lai dang nhap duoc' {
        $u = New-TestUser -Role 'STAFF' -Prefix 'lock'
        $tok = Get-UserToken $u
        Assert-Status (Invoke-Api GET '/api/auth/me' -Token $tok) @(200) 'truoc khi khoa'
        $d = Invoke-Api POST ('/api/users/' + $u.Id + '/deactivate') -Token (Get-OwnerToken)
        Assert-Status $d @(200) 'khoa'
        Assert-Equal 'False' $d.Body.active 'active sau khi khoa'
        Assert-Problem (Invoke-Api GET '/api/auth/me' -Token $tok) 401 'UNAUTHENTICATED' 'token cu cua tai khoan bi khoa'
        Assert-Problem (Invoke-Api POST '/api/auth/login' -Body @{ username = $u.Username; password = $u.Password }) 401 'INVALID_CREDENTIALS' 'dang nhap tai khoan bi khoa'
        Assert-Status (Invoke-Api POST ('/api/users/' + $u.Id + '/deactivate') -Token (Get-OwnerToken)) @(200) 'khoa lan hai (no-op)'
        $a = Invoke-Api POST ('/api/users/' + $u.Id + '/activate') -Token (Get-OwnerToken)
        Assert-Status $a @(200) 'mo'
        Assert-Equal 'True' $a.Body.active 'active sau khi mo'
        Assert-Status (Invoke-Api POST '/api/auth/login' -Body @{ username = $u.Username; password = $u.Password }) @(200) 'dang nhap lai'
        Assert-Problem (Invoke-Api POST '/api/users/999999999/deactivate' -Token (Get-OwnerToken)) 404 'NOT_FOUND' 'khoa id khong co'
    }

    Test-Case 'dat lai mat khau: 204; mat khau cu het hieu luc; tu dat lai chinh minh -> 422 SELF_RESET_NOT_ALLOWED' {
        $u = New-TestUser -Role 'STAFF' -Prefix 'reset'
        $new = New-TestPassword
        $r = Invoke-Api POST ('/api/users/' + $u.Id + '/reset-password') -Token (Get-OwnerToken) -Body @{ newPassword = $new }
        Assert-Status $r @(204) 'reset'
        Assert-Problem (Invoke-Api POST '/api/auth/login' -Body @{ username = $u.Username; password = $u.Password }) 401 'INVALID_CREDENTIALS' 'mat khau cu'
        Assert-Status (Invoke-Api POST '/api/auth/login' -Body @{ username = $u.Username; password = $new }) @(200) 'mat khau moi'
        $me = Invoke-Api GET '/api/auth/me' -Token (Get-OwnerToken)
        Assert-Status $me @(200) 'me OWNER'
        Assert-Problem (Invoke-Api POST ('/api/users/' + $me.Body.id + '/reset-password') -Token (Get-OwnerToken) -Body @{ newPassword = (New-TestPassword) }) 422 'SELF_RESET_NOT_ALLOWED' 'tu reset'
    }

    Test-Case 'dat lai mat khau: mat khau yeu -> 422; id khong co -> 404; tai khoan dang bi khoa van duoc dat lai nhung van bi khoa' {
        $u = New-TestUser -Role 'STAFF' -Prefix 'reset-lock'
        $weak = Invoke-Api POST ('/api/users/' + $u.Id + '/reset-password') -Token (Get-OwnerToken) -Body @{ newPassword = 'ngan1' }
        Assert-Problem $weak 422 'VALIDATION_FAILED' 'mat khau yeu'
        Assert-True ($weak.Raw -notmatch 'ngan1') 'loi khong duoc lap lai mat khau'
        Assert-Problem (Invoke-Api POST '/api/users/999999999/reset-password' -Token (Get-OwnerToken) -Body @{ newPassword = (New-TestPassword) }) 404 'NOT_FOUND' 'id khong co'
        Assert-Status (Invoke-Api POST ('/api/users/' + $u.Id + '/deactivate') -Token (Get-OwnerToken)) @(200) 'khoa'
        $new = New-TestPassword
        Assert-Status (Invoke-Api POST ('/api/users/' + $u.Id + '/reset-password') -Token (Get-OwnerToken) -Body @{ newPassword = $new }) @(204) 'reset tai khoan bi khoa'
        Assert-Problem (Invoke-Api POST '/api/auth/login' -Body @{ username = $u.Username; password = $new }) 401 'INVALID_CREDENTIALS' 'van bi khoa'
    }
}
