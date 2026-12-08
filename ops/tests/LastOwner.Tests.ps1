# Suite LastOwner: bao ve OWNER cuoi cung va tranh chap dong thoi. SUITE PHA HUY: khoa/ha OWNER khoi tao cua lan chay,
# nen chay cuoi cung va CHI duoc chay tren moi truong thu nghiem dung mot lan (Test-All.ps1 hoac Test-Api.ps1 -ConfirmDisposableTarget).
# Moi vong dua dung hai OWNER hoat dong tu khoa/ha nhau cung luc: dung mot yeu cau thanh cong, luon con dung mot OWNER hoat dong.
Register-Suite -Name 'LastOwner' -Kind 'Api' -Order 90 -Description 'Bao ve OWNER cuoi cung va dua dong thoi' -Body {
    $ctx = $global:SiCtx
    $S = @{ Rounds = 3 }

    Test-Case 'tien de: dung mot OWNER hoat dong (OWNER khoi tao)' {
        $r = Invoke-Api GET '/api/users?role=OWNER&active=true&size=100' -Token (Get-OwnerToken)
        Assert-Status $r @(200) 'liet ke OWNER'
        Assert-Equal 1 $r.Body.totalItems 'so OWNER hoat dong truoc khi thu'
        $S.firstOwnerId = [long](@($r.Body.items)[0].id)
    }

    Test-Case 'OWNER duy nhat khong tu khoa / tu ha vai tro duoc -> 409 LAST_OWNER, van la OWNER hoat dong' {
        Assert-Problem (Invoke-Api POST ('/api/users/' + $S.firstOwnerId + '/deactivate') -Token (Get-OwnerToken)) 409 'LAST_OWNER' 'tu khoa'
        Assert-Problem (Invoke-Api PUT ('/api/users/' + $S.firstOwnerId + '/role') -Token (Get-OwnerToken) -Body @{ role = 'MANAGER' }) 409 'LAST_OWNER' 'tu ha vai tro'
        $me = Invoke-Api GET ('/api/users/' + $S.firstOwnerId) -Token (Get-OwnerToken)
        Assert-Equal 'OWNER' $me.Body.role 'role'
        Assert-Equal 'True' $me.Body.active 'active'
    }

    Test-Case 'tao hai OWNER moi, OWNER moi ha OWNER khoi tao xuong MANAGER (con hai OWNER hoat dong)' {
        $S.a = New-TestUser -Role 'OWNER' -Prefix 'own-a'
        $S.b = New-TestUser -Role 'OWNER' -Prefix 'own-b'
        $S.a.Token = Get-UserToken $S.a
        $S.b.Token = Get-UserToken $S.b
        $r = Invoke-Api PUT ('/api/users/' + $S.firstOwnerId + '/role') -Token $S.a.Token -Body @{ role = 'MANAGER' }
        Assert-Status $r @(200) 'ha OWNER khoi tao'
        Assert-Problem (Invoke-Api GET '/api/users' -Token (Get-OwnerToken)) 403 'FORBIDDEN' 'OWNER khoi tao da la MANAGER'
        $cnt = Invoke-Api GET '/api/users?role=OWNER&active=true&size=100' -Token $S.a.Token
        Assert-Equal 2 $cnt.Body.totalItems 'so OWNER hoat dong'
    }

    Test-Case ('dua: hai OWNER cung khoa nhau ({0} vong) -> moi vong dung mot yeu cau 200, luon con dung mot OWNER hoat dong' -f $S.Rounds) {
        $pair = @($S.a, $S.b)
        for ($round = 1; $round -le $S.Rounds; $round++) {
            $x = $pair[0]; $y = $pair[1]
            $res = Invoke-ApiParallel @(
                @{ Method = 'POST'; Path = ('/api/users/' + $y.Id + '/deactivate'); Token = $x.Token },
                @{ Method = 'POST'; Path = ('/api/users/' + $x.Id + '/deactivate'); Token = $y.Token }
            )
            $ok = @($res | Where-Object { $_.Status -eq 200 })
            Assert-Equal 1 $ok.Count ('vong ' + $round + ': so yeu cau thanh cong')
            $bad = @($res | Where-Object { $_.Status -ne 200 })
            Assert-True (@(401, 403, 409) -contains $bad[0].Status) ('vong ' + $round + ': yeu cau thua phai la 401/403/409, thuc te ' + $bad[0].Status)
            if ($res[0].Status -eq 200) { $winner = $x; $loser = $y } else { $winner = $y; $loser = $x }
            $cnt = Invoke-Api GET '/api/users?role=OWNER&active=true&size=100' -Token $winner.Token
            Assert-Equal 1 $cnt.Body.totalItems ('vong ' + $round + ': so OWNER hoat dong')
            Assert-Problem (Invoke-Api POST ('/api/users/' + $winner.Id + '/deactivate') -Token $winner.Token) 409 'LAST_OWNER' ('vong ' + $round + ': nguoi thang tu khoa')
            Assert-Status (Invoke-Api POST ('/api/users/' + $loser.Id + '/activate') -Token $winner.Token) @(200) ('vong ' + $round + ': mo lai nguoi thua')
            $pair = @($loser, $winner)
        }
    }

    Test-Case ('dua: hai OWNER cung ha vai tro nhau ({0} vong) -> moi vong dung mot yeu cau 200, luon con dung mot OWNER' -f $S.Rounds) {
        $pair = @($S.a, $S.b)
        for ($round = 1; $round -le $S.Rounds; $round++) {
            $x = $pair[0]; $y = $pair[1]
            $res = Invoke-ApiParallel @(
                @{ Method = 'PUT'; Path = ('/api/users/' + $y.Id + '/role'); Token = $x.Token; Body = @{ role = 'MANAGER' } },
                @{ Method = 'PUT'; Path = ('/api/users/' + $x.Id + '/role'); Token = $y.Token; Body = @{ role = 'MANAGER' } }
            )
            $ok = @($res | Where-Object { $_.Status -eq 200 })
            Assert-Equal 1 $ok.Count ('vong ' + $round + ': so yeu cau thanh cong')
            $bad = @($res | Where-Object { $_.Status -ne 200 })
            Assert-True (@(401, 403, 409) -contains $bad[0].Status) ('vong ' + $round + ': yeu cau thua phai la 401/403/409, thuc te ' + $bad[0].Status)
            if ($res[0].Status -eq 200) { $winner = $x; $loser = $y } else { $winner = $y; $loser = $x }
            $cnt = Invoke-Api GET '/api/users?role=OWNER&active=true&size=100' -Token $winner.Token
            Assert-Equal 1 $cnt.Body.totalItems ('vong ' + $round + ': so OWNER hoat dong')
            Assert-Problem (Invoke-Api PUT ('/api/users/' + $winner.Id + '/role') -Token $winner.Token -Body @{ role = 'STAFF' }) 409 'LAST_OWNER' ('vong ' + $round + ': nguoi thang tu ha')
            Assert-Status (Invoke-Api PUT ('/api/users/' + $loser.Id + '/role') -Token $winner.Token -Body @{ role = 'OWNER' }) @(200) ('vong ' + $round + ': nang lai nguoi thua')
            $pair = @($loser, $winner)
        }
    }

    Test-Case 'sau tat ca cac vong: khong bao gio het OWNER hoat dong (kiem tra truc tiep database)' -NeedsDb {
        $n = [int](Get-DbScalar "SELECT count(*) FROM app_users WHERE role = 'OWNER' AND is_active")
        Assert-True ($n -ge 1) ('khong con OWNER hoat dong nao (dem = ' + $n + ')')
    }

    Test-Case 'moi yeu cau thanh cong ghi dung mot dong audit, yeu cau thua khong ghi' -NeedsDb {
        $ids = '(' + $S.a.Id + ',' + $S.b.Id + ')'
        $deact = [int](Get-DbScalar ("SELECT count(*) FROM audit_log WHERE action = 'DEACTIVATE' AND entity_type = 'USER' AND entity_id IN " + $ids))
        $role = [int](Get-DbScalar ("SELECT count(*) FROM audit_log WHERE action = 'CHANGE_ROLE' AND entity_type = 'USER' AND entity_id IN " + $ids))
        Assert-Equal $S.Rounds $deact 'so dong DEACTIVATE (moi vong dung mot)'
        # moi vong: 1 lan ha (thang) + 1 lan nang lai (nguoi thua) = 2 dong CHANGE_ROLE
        Assert-Equal ($S.Rounds * 2) $role 'so dong CHANGE_ROLE (moi vong: ha 1 + nang lai 1)'
    }
}
