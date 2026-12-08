# Suite Auth: health, dang nhap, JWT, /me, doi mat khau, gioi han dang nhap (429).
# Quy uoc: moi Test-Case tu tao du lieu rieng (hau to ngau nhien theo lan chay) nen chay lap lai khong trung.
Register-Suite -Name 'Auth' -Kind 'Api' -Order 30 -Description 'Authentication, JWT, /me, doi mat khau, throttle' -Body {
    $ctx = $global:SiCtx
    $S = @{}

    Test-Case 'health: /actuator/health tra UP, khong lo chi tiet' {
        $r = Invoke-Api GET '/actuator/health'
        Assert-Status $r @(200) 'health'
        Assert-Equal 'UP' $r.Body.status 'status'
        Assert-True ($null -eq $r.Body.components -and $null -eq $r.Body.details) 'health khong duoc lo components/details'
    }

    Test-Case 'login: body trong hoac thieu truong -> 422 VALIDATION_FAILED kem errors' {
        $r = Invoke-Api POST '/api/auth/login' -Body @{ username = ''; password = '' }
        Assert-Problem $r 422 'VALIDATION_FAILED' 'login rong'
        Assert-FieldError $r 'username'
        Assert-FieldError $r 'password'
    }

    Test-Case 'login: sai mat khau -> 401 INVALID_CREDENTIALS (problem+json, co requestId)' {
        $S.user = New-TestUser -Role 'STAFF' -Prefix 'auth'
        $r = Invoke-Api POST '/api/auth/login' -Body @{ username = $S.user.Username; password = (New-TestPassword) }
        Assert-Problem $r 401 'INVALID_CREDENTIALS' 'sai mat khau'
        $S.wrongDetail = [string]$r.Body.detail
    }

    Test-Case 'login: user khong ton tai tra cung 401 va cung noi dung (khong lo tai khoan co ton tai)' {
        $r = Invoke-Api POST '/api/auth/login' -Body @{ username = (New-UniqueName 'khongco'); password = (New-TestPassword) }
        Assert-Problem $r 401 'INVALID_CREDENTIALS' 'user khong ton tai'
        Assert-Equal $S.wrongDetail ([string]$r.Body.detail) 'detail phai giong truong hop sai mat khau'
    }

    Test-Case 'login: thanh cong -> 200, Bearer, expiresAt, user khong co mat khau/hash' {
        $r = Invoke-Api POST '/api/auth/login' -Body @{ username = $S.user.Username; password = $S.user.Password }
        Assert-Status $r @(200) 'login'
        Add-Secret $r.Body.accessToken
        $S.token = [string]$r.Body.accessToken
        Assert-Equal 'Bearer' $r.Body.tokenType 'tokenType'
        Assert-NotEmpty $r.Body.expiresAt 'expiresAt'
        Assert-Equal $S.user.Username $r.Body.user.username 'user.username'
        Assert-Equal 'STAFF' $r.Body.user.role 'user.role'
        Assert-True ($r.Raw -notmatch '(?i)password|\$2[aby]\$') 'response dang nhap khong duoc chua mat khau hoac hash'
    }

    Test-Case 'login: ten dang nhap duoc chuan hoa (khoang trang, chu hoa)' {
        $r = Invoke-Api POST '/api/auth/login' -Body @{ username = ('  ' + $S.user.Username.ToUpperInvariant() + ' '); password = $S.user.Password }
        Assert-Status $r @(200) 'login chu hoa'
        Add-Secret $r.Body.accessToken
    }

    Test-Case 'JWT: HS256, 3 phan, khong chua role, het han <= 8 gio' {
        $parts = $S.token.Split('.')
        Assert-Equal 3 $parts.Count 'so phan cua JWT'
        $hdr = (ConvertFrom-Base64Url $parts[0]) | ConvertFrom-Json
        $pl = (ConvertFrom-Base64Url $parts[1]) | ConvertFrom-Json
        Assert-Equal 'HS256' $hdr.alg 'alg'
        Assert-True ($null -eq $pl.role -and $null -eq $pl.roles -and $null -eq $pl.scope) 'JWT khong duoc chua vai tro (role doc tu database moi request)'
        Assert-True ($pl.exp -gt $pl.iat) 'exp phai sau iat'
        Assert-True (($pl.exp - $pl.iat) -le (8 * 3600)) 'thoi han toi da 8 gio'
        Assert-NotEmpty $pl.sub 'sub'
    }

    Test-Case 'me: co token -> 200 dung nguoi dung; khong co hash mat khau' {
        $r = Invoke-Api GET '/api/auth/me' -Token $S.token
        Assert-Status $r @(200) 'me'
        Assert-Equal $S.user.Username $r.Body.username 'username'
        Assert-Equal 'STAFF' $r.Body.role 'role'
        Assert-True ($r.Raw -notmatch '(?i)password|hash') 'me khong duoc chua mat khau'
    }

    Test-Case 'me: khong token / token rac -> 401 UNAUTHENTICATED' {
        Assert-Problem (Invoke-Api GET '/api/auth/me') 401 'UNAUTHENTICATED' 'khong token'
        Assert-Problem (Invoke-Api GET '/api/auth/me' -Token 'khong.phai.jwt') 401 'UNAUTHENTICATED' 'token rac'
        Assert-Problem (Invoke-Api GET '/api/auth/me' -Headers @{ Authorization = 'Basic dXNlcjpwYXNz' }) 401 'UNAUTHENTICATED' 'Basic'
    }

    Test-Case 'me: token bi sua payload (chu ky sai) va token alg=none -> 401' {
        $parts = $S.token.Split('.')
        $pl = ConvertFrom-Base64Url $parts[1]
        $evil = [regex]::Replace($pl, '"sub"\s*:\s*"(\d+)"', { param($m) if ($m.Groups[1].Value -eq '1') { '"sub":"2"' } else { '"sub":"1"' } })
        Assert-True ($evil -ne $pl) 'khong sua duoc payload de thu'
        $tampered = $parts[0] + '.' + (ConvertTo-Base64Url $evil) + '.' + $parts[2]
        Assert-Problem (Invoke-Api GET '/api/auth/me' -Token $tampered) 401 'UNAUTHENTICATED' 'payload bi sua'
        $none = (ConvertTo-Base64Url '{"alg":"none","typ":"JWT"}') + '.' + $parts[1] + '.'
        Assert-Problem (Invoke-Api GET '/api/auth/me' -Token $none) 401 'UNAUTHENTICATED' 'alg none'
    }

    Test-Case 'doi mat khau: mat khau moi qua ngan / trung mat khau cu / sai mat khau hien tai -> 422' {
        $u = New-TestUser -Role 'STAFF' -Prefix 'cpw'
        $tok = Get-UserToken $u
        $r1 = Invoke-Api POST '/api/auth/change-password' -Token $tok -Body @{ currentPassword = $u.Password; newPassword = 'ngan1' }
        Assert-Problem $r1 422 'VALIDATION_FAILED' 'mat khau qua ngan'
        Assert-FieldError $r1 'newPassword'
        Assert-True ($r1.Raw -notmatch 'ngan1') 'loi khong duoc lap lai mat khau nguoi dung nhap'
        $r2 = Invoke-Api POST '/api/auth/change-password' -Token $tok -Body @{ currentPassword = $u.Password; newPassword = $u.Password }
        Assert-Problem $r2 422 'VALIDATION_FAILED' 'trung mat khau cu'
        $r3 = Invoke-Api POST '/api/auth/change-password' -Token $tok -Body @{ currentPassword = (New-TestPassword); newPassword = (New-TestPassword) }
        Assert-Problem $r3 422 'INVALID_CURRENT_PASSWORD' 'sai mat khau hien tai'
        Assert-Problem (Invoke-Api POST '/api/auth/change-password' -Body @{ currentPassword = 'a'; newPassword = 'b' }) 401 'UNAUTHENTICATED' 'khong token'
    }

    Test-Case 'doi mat khau: thanh cong -> 204 khong body; mat khau cu het hieu luc, moi dang nhap duoc' {
        $u = New-TestUser -Role 'STAFF' -Prefix 'cpw'
        $tok = Get-UserToken $u
        $new = New-TestPassword
        $r = Invoke-Api POST '/api/auth/change-password' -Token $tok -Body @{ currentPassword = $u.Password; newPassword = $new }
        Assert-Status $r @(204) 'doi mat khau'
        Assert-Equal '' $r.Raw 'body 204'
        Assert-Problem (Invoke-Api POST '/api/auth/login' -Body @{ username = $u.Username; password = $u.Password }) 401 'INVALID_CREDENTIALS' 'mat khau cu'
        Assert-Status (Invoke-Api POST '/api/auth/login' -Body @{ username = $u.Username; password = $new }) @(200) 'mat khau moi'
    }

    Test-Case 'throttle: 5 lan sai lien tiep -> lan 6 bi 429 LOGIN_THROTTLED kem Retry-After, ke ca khi dung mat khau' {
        # Dung mot tai khoan rieng (khoa theo username + IP) nen khong anh huong cac suite khac; khong cho het han 15 phut.
        $u = New-TestUser -Role 'STAFF' -Prefix 'thr'
        for ($i = 1; $i -le 5; $i++) {
            $r = Invoke-Api POST '/api/auth/login' -Body @{ username = $u.Username; password = (New-TestPassword) }
            Assert-Problem $r 401 'INVALID_CREDENTIALS' ('lan sai ' + $i)
        }
        $blocked = Invoke-Api POST '/api/auth/login' -Body @{ username = $u.Username; password = $u.Password }
        Assert-Problem $blocked 429 'LOGIN_THROTTLED' 'lan 6 (mat khau dung)'
        $ra = 0
        Assert-True ([int]::TryParse([string]$blocked.Headers['retry-after'], [ref]$ra)) 'thieu header Retry-After dang so'
        Assert-True ($ra -ge 1 -and $ra -le 900) ('Retry-After ngoai khoang 1..900: ' + $ra)
        $S.throttledUser = $u
    }

    Test-Case 'throttle: tai khoan khac van dang nhap duoc (khong khoa lan sang suite khac)' {
        $other = New-TestUser -Role 'STAFF' -Prefix 'thr-ok'
        Assert-Status (Invoke-Api POST '/api/auth/login' -Body @{ username = $other.Username; password = $other.Password }) @(200) 'tai khoan khac'
        Assert-Status (Invoke-Api POST '/api/auth/login' -Body @{ username = $ctx.OwnerUsername; password = $ctx.OwnerPassword }) @(200) 'OWNER'
    }
}
