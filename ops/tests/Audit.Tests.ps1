# Suite Audit: audit_log, no-op khong ghi them, toan ven du lieu, quyen DB cua ung dung. Doc DB bang psql trong container thu nghiem.
# Moi test tu tao du lieu va do so dong audit TRUOC/SAU nen khong phu thuoc thu tu va chay lap lai duoc.
Register-Suite -Name 'Audit' -Kind 'Api' -Order 70 -Description 'Audit log, no-op, toan ven du lieu' -Body {
    $ctx = $global:SiCtx

    Test-Case 'BOOTSTRAP: dung mot dong cho OWNER khoi tao, actor = doi tuong, khong chua mat khau' -NeedsDb {
        $n = [int](Get-DbScalar "SELECT count(*) FROM audit_log WHERE action = 'BOOTSTRAP'")
        Assert-Equal 1 $n 'so dong BOOTSTRAP'
        $uname = Get-DbScalar "SELECT detail->>'username' FROM audit_log WHERE action = 'BOOTSTRAP'"
        Assert-Equal $ctx.OwnerUsername $uname 'username trong detail'
        Assert-Equal 1 ([int](Get-DbScalar "SELECT count(*) FROM audit_log WHERE action = 'BOOTSTRAP' AND actor_id = entity_id AND entity_type = 'USER'")) 'actor_id = entity_id'
    }

    Test-Case 'user: tao +1 CREATE (detail username/role, actor = OWNER); PATCH doi ten +1 UPDATE, cung ten +0' -NeedsDb {
        $ownerId = [long](Get-DbScalar ("SELECT id FROM app_users WHERE username = '" + $ctx.OwnerUsername + "'"))
        $before = Get-AuditCount -Entity 'USER'
        $u = New-TestUser -Role 'STAFF' -Prefix 'aud-u'
        Assert-Equal ($before + 1) (Get-AuditCount -Entity 'USER') 'tong audit USER sau khi tao'
        Assert-Equal 1 (Get-AuditCount -Action 'CREATE' -Entity 'USER' -EntityId $u.Id -ActorId $ownerId) 'dong CREATE'
        Assert-Equal $u.Username (Get-DbScalar ("SELECT detail->>'username' FROM audit_log WHERE action = 'CREATE' AND entity_type = 'USER' AND entity_id = " + $u.Id)) 'detail.username'
        Assert-Equal 'STAFF' (Get-DbScalar ("SELECT detail->>'role' FROM audit_log WHERE action = 'CREATE' AND entity_type = 'USER' AND entity_id = " + $u.Id)) 'detail.role'
        $mid = Get-AuditCount -Entity 'USER'
        Assert-Status (Invoke-Api PATCH ('/api/users/' + $u.Id) -Token (Get-OwnerToken) -Body @{ fullName = 'Ten Audit Moi' }) @(200) 'doi ten'
        Assert-Equal ($mid + 1) (Get-AuditCount -Entity 'USER') 'audit sau khi doi ten that'
        Assert-Status (Invoke-Api PATCH ('/api/users/' + $u.Id) -Token (Get-OwnerToken) -Body @{ fullName = 'Ten Audit Moi' }) @(200) 'doi ten khong doi'
        Assert-Equal ($mid + 1) (Get-AuditCount -Entity 'USER') 'audit sau khi PATCH cung ten (no-op)'
    }

    Test-Case 'user: doi vai tro +1 CHANGE_ROLE (from/to); cung vai tro +0; khoa +1, khoa lai +0; mo +1, mo lai +0' -NeedsDb {
        $u = New-TestUser -Role 'STAFF' -Prefix 'aud-r'
        $n0 = Get-AuditCount -Entity 'USER' -EntityId $u.Id
        Assert-Status (Invoke-Api PUT ('/api/users/' + $u.Id + '/role') -Token (Get-OwnerToken) -Body @{ role = 'MANAGER' }) @(200) 'doi vai tro'
        Assert-Equal ($n0 + 1) (Get-AuditCount -Entity 'USER' -EntityId $u.Id) 'sau doi vai tro'
        Assert-Equal 'STAFF' (Get-DbScalar ("SELECT detail->>'from' FROM audit_log WHERE action = 'CHANGE_ROLE' AND entity_id = " + $u.Id)) 'detail.from'
        Assert-Equal 'MANAGER' (Get-DbScalar ("SELECT detail->>'to' FROM audit_log WHERE action = 'CHANGE_ROLE' AND entity_id = " + $u.Id)) 'detail.to'
        Assert-Status (Invoke-Api PUT ('/api/users/' + $u.Id + '/role') -Token (Get-OwnerToken) -Body @{ role = 'MANAGER' }) @(200) 'cung vai tro'
        Assert-Equal ($n0 + 1) (Get-AuditCount -Entity 'USER' -EntityId $u.Id) 'cung vai tro khong ghi them'
        Assert-Status (Invoke-Api POST ('/api/users/' + $u.Id + '/deactivate') -Token (Get-OwnerToken)) @(200) 'khoa'
        Assert-Status (Invoke-Api POST ('/api/users/' + $u.Id + '/deactivate') -Token (Get-OwnerToken)) @(200) 'khoa lai'
        Assert-Equal ($n0 + 2) (Get-AuditCount -Entity 'USER' -EntityId $u.Id) 'khoa hai lan chi ghi mot dong'
        Assert-Status (Invoke-Api POST ('/api/users/' + $u.Id + '/activate') -Token (Get-OwnerToken)) @(200) 'mo'
        Assert-Status (Invoke-Api POST ('/api/users/' + $u.Id + '/activate') -Token (Get-OwnerToken)) @(200) 'mo lai'
        Assert-Equal ($n0 + 3) (Get-AuditCount -Entity 'USER' -EntityId $u.Id) 'mo hai lan chi ghi mot dong'
    }

    Test-Case 'user: reset-password +1 RESET_PASSWORD, doi mat khau +1 CHANGE_PASSWORD, detail khong chua bi mat' -NeedsDb {
        $u = New-TestUser -Role 'STAFF' -Prefix 'aud-p'
        $n0 = Get-AuditCount -Entity 'USER' -EntityId $u.Id
        $newPw = New-TestPassword
        Assert-Status (Invoke-Api POST ('/api/users/' + $u.Id + '/reset-password') -Token (Get-OwnerToken) -Body @{ newPassword = $newPw }) @(204) 'reset'
        Assert-Equal 1 (Get-AuditCount -Action 'RESET_PASSWORD' -Entity 'USER' -EntityId $u.Id) 'dong RESET_PASSWORD'
        $u.Password = $newPw
        $tok = Get-UserToken $u
        Assert-Status (Invoke-Api POST '/api/auth/change-password' -Token $tok -Body @{ currentPassword = $newPw; newPassword = (New-TestPassword) }) @(204) 'doi mat khau'
        Assert-Equal 1 (Get-AuditCount -Action 'CHANGE_PASSWORD' -Entity 'USER' -EntityId $u.Id -ActorId $u.Id) 'dong CHANGE_PASSWORD (actor = chinh nguoi do)'
        Assert-Equal ($n0 + 2) (Get-AuditCount -Entity 'USER' -EntityId $u.Id) 'tong audit cua user'
    }

    Test-Case 'thao tac that bai (403, 404, 409, 422) khong ghi audit' -NeedsDb {
        $st = Get-Actor 'STAFF'   # tao truoc (viec tao tai khoan cung ghi audit)
        $total0 = Get-AuditCount
        [void](Invoke-Api POST '/api/suppliers' -Token $st.Token -Body @{ name = (New-UniqueName 'x') })
        [void](Invoke-Api POST '/api/users' -Token $st.Token -Body @{ username = (New-UniqueName 'x'); fullName = 'X'; role = 'STAFF'; password = (New-TestPassword) })
        [void](Invoke-Api POST '/api/skus' -Token (Get-OwnerToken) -Body @{ code = '!!'; baseUnit = 'kg' })
        [void](Invoke-Api POST '/api/skus/999999999/units' -Token (Get-OwnerToken) -Body @{ code = 'hop'; factor = 10 })
        [void](Invoke-Api PUT '/api/suppliers/999999999' -Token (Get-OwnerToken) -Body @{ name = 'X' })
        [void](Invoke-Api POST '/api/auth/login' -Body @{ username = (New-UniqueName 'khongco'); password = (New-TestPassword) })
        Assert-Equal $total0 (Get-AuditCount) 'tong audit sau cac thao tac that bai'
    }

    Test-Case 'supplier: tao +1 (detail name); sua that +1 UPDATE (changes.leadTimeDays tu/den); PUT cung gia tri +0; khoa/mo lap lai chi ghi mot dong' -NeedsDb {
        $s = New-TestSupplier -LeadTimeDays 3
        Assert-Equal 1 (Get-AuditCount -Action 'CREATE' -Entity 'SUPPLIER' -EntityId $s.Id) 'dong CREATE'
        Assert-Equal $s.Name (Get-DbScalar ("SELECT detail->>'name' FROM audit_log WHERE action = 'CREATE' AND entity_type = 'SUPPLIER' AND entity_id = " + $s.Id)) 'detail.name'
        $n0 = Get-AuditCount -Entity 'SUPPLIER' -EntityId $s.Id
        Assert-Status (Invoke-Api PUT ('/api/suppliers/' + $s.Id) -Token (Get-OwnerToken) -Body @{ name = $s.Name; leadTimeDays = 9 }) @(200) 'PUT doi'
        Assert-Equal ($n0 + 1) (Get-AuditCount -Entity 'SUPPLIER' -EntityId $s.Id) 'sau PUT doi'
        Assert-Equal '3' (Get-DbScalar ("SELECT detail->'changes'->'leadTimeDays'->>'from' FROM audit_log WHERE action = 'UPDATE' AND entity_type = 'SUPPLIER' AND entity_id = " + $s.Id)) 'changes.from'
        Assert-Equal '9' (Get-DbScalar ("SELECT detail->'changes'->'leadTimeDays'->>'to' FROM audit_log WHERE action = 'UPDATE' AND entity_type = 'SUPPLIER' AND entity_id = " + $s.Id)) 'changes.to'
        Assert-Status (Invoke-Api PUT ('/api/suppliers/' + $s.Id) -Token (Get-OwnerToken) -Body @{ name = $s.Name; leadTimeDays = 9 }) @(200) 'PUT cung gia tri'
        Assert-Equal ($n0 + 1) (Get-AuditCount -Entity 'SUPPLIER' -EntityId $s.Id) 'PUT cung gia tri khong ghi them'
        [void](Invoke-Api POST ('/api/suppliers/' + $s.Id + '/deactivate') -Token (Get-OwnerToken))
        [void](Invoke-Api POST ('/api/suppliers/' + $s.Id + '/deactivate') -Token (Get-OwnerToken))
        Assert-Equal ($n0 + 2) (Get-AuditCount -Entity 'SUPPLIER' -EntityId $s.Id) 'khoa hai lan chi ghi mot dong'
        [void](Invoke-Api POST ('/api/suppliers/' + $s.Id + '/activate') -Token (Get-OwnerToken))
        [void](Invoke-Api POST ('/api/suppliers/' + $s.Id + '/activate') -Token (Get-OwnerToken))
        Assert-Equal ($n0 + 3) (Get-AuditCount -Entity 'SUPPLIER' -EntityId $s.Id) 'mo hai lan chi ghi mot dong'
    }

    Test-Case 'SKU: tao +1 CREATE; sua that +1 UPDATE (changes.name tu/den); PUT cung gia tri +0; them don vi +1 ADD_UNIT; don vi trung 409 +0' -NeedsDb {
        $sk = New-TestSku @{ name = 'Ten cu' }
        Assert-Equal 1 (Get-AuditCount -Entity 'SKU' -EntityId $sk.Id) 'sau khi tao'
        Assert-Equal 'ml' (Get-DbScalar ("SELECT detail->>'baseUnit' FROM audit_log WHERE action = 'CREATE' AND entity_type = 'SKU' AND entity_id = " + $sk.Id)) 'detail.baseUnit'
        $put = @{ name = 'Ten moi'; minStock = 0; reviewDays = 7; safetyDays = 2; expiryWarnDays = 7 }
        Assert-Status (Invoke-Api PUT ('/api/skus/' + $sk.Id) -Token (Get-OwnerToken) -Body $put) @(200) 'PUT doi ten'
        Assert-Equal 2 (Get-AuditCount -Entity 'SKU' -EntityId $sk.Id) 'sau PUT doi'
        Assert-Equal 'Ten cu' (Get-DbScalar ("SELECT detail->'changes'->'name'->>'from' FROM audit_log WHERE action = 'UPDATE' AND entity_type = 'SKU' AND entity_id = " + $sk.Id)) 'changes.name.from'
        Assert-Equal 'Ten moi' (Get-DbScalar ("SELECT detail->'changes'->'name'->>'to' FROM audit_log WHERE action = 'UPDATE' AND entity_type = 'SKU' AND entity_id = " + $sk.Id)) 'changes.name.to'
        Assert-Status (Invoke-Api PUT ('/api/skus/' + $sk.Id) -Token (Get-OwnerToken) -Body $put) @(200) 'PUT cung gia tri'
        Assert-Equal 2 (Get-AuditCount -Entity 'SKU' -EntityId $sk.Id) 'PUT cung gia tri khong ghi them'
        Assert-Status (Invoke-Api POST ('/api/skus/' + $sk.Id + '/units') -Token (Get-OwnerToken) -Body @{ code = 'hop'; factor = 100 }) @(201) 'them don vi'
        Assert-Equal 3 (Get-AuditCount -Entity 'SKU' -EntityId $sk.Id) 'sau them don vi'
        Assert-Equal 'hop' (Get-DbScalar ("SELECT detail->>'unit' FROM audit_log WHERE action = 'ADD_UNIT' AND entity_type = 'SKU' AND entity_id = " + $sk.Id)) 'detail.unit'
        Assert-Problem (Invoke-Api POST ('/api/skus/' + $sk.Id + '/units') -Token (Get-OwnerToken) -Body @{ code = 'hop'; factor = 100 }) 409 'UNIT_CODE_TAKEN' 'don vi trung'
        Assert-Equal 3 (Get-AuditCount -Entity 'SKU' -EntityId $sk.Id) 'don vi trung khong ghi them'
        [void](Invoke-Api POST ('/api/skus/' + $sk.Id + '/deactivate') -Token (Get-OwnerToken))
        [void](Invoke-Api POST ('/api/skus/' + $sk.Id + '/deactivate') -Token (Get-OwnerToken))
        Assert-Equal 4 (Get-AuditCount -Entity 'SKU' -EntityId $sk.Id) 'khoa hai lan chi ghi mot dong'
    }

    Test-Case 'audit_log khong chua bi mat (mat khau, hash, token, secret) trong detail' -NeedsDb {
        $n = [int](Get-DbScalar @'
SELECT count(*) FROM audit_log WHERE detail::text ~* '(password|passwd|secret|token|hash|\$2[aby]\$|eyJ[A-Za-z0-9_-]{10,})'
'@)
        Assert-Equal 0 $n 'so dong audit chua tu khoa bi mat'
    }

    Test-Case 'moi dong audit co actor ton tai; entity_type/action thuoc tap da biet' -NeedsDb {
        Assert-Equal 0 ([int](Get-DbScalar 'SELECT count(*) FROM audit_log a LEFT JOIN app_users u ON u.id = a.actor_id WHERE u.id IS NULL')) 'audit mo coi'
        $known = "('USER','SUPPLIER','SKU')"
        Assert-Equal 0 ([int](Get-DbScalar ('SELECT count(*) FROM audit_log WHERE entity_type NOT IN ' + $known))) 'entity_type la'
        $actions = "('BOOTSTRAP','CHANGE_PASSWORD','CREATE','UPDATE','CHANGE_ROLE','DEACTIVATE','ACTIVATE','RESET_PASSWORD','ADD_UNIT')"
        Assert-Equal 0 ([int](Get-DbScalar ('SELECT count(*) FROM audit_log WHERE action NOT IN ' + $actions))) 'action la'
    }

    Test-Case 'audit API: OWNER va MANAGER xem duoc, STAFF 403, khong token 401' {
        Assert-Status (Invoke-Api GET '/api/audit-logs' -Token (Get-OwnerToken)) @(200) 'OWNER'
        Assert-Status (Invoke-Api GET '/api/audit-logs' -Token (Get-Actor 'MANAGER').Token) @(200) 'MANAGER'
        Assert-Problem (Invoke-Api GET '/api/audit-logs' -Token (Get-Actor 'STAFF').Token) 403 'FORBIDDEN' 'STAFF'
        Assert-Problem (Invoke-Api GET '/api/audit-logs') 401 'UNAUTHENTICATED' 'khong token'
    }

    Test-Case 'audit API: loc theo doi tuong tra dung dong CREATE cua NCC, detail la doi tuong JSON' {
        $s = New-TestSupplier -LeadTimeDays 4
        $r = Invoke-Api GET ('/api/audit-logs?entityType=SUPPLIER&action=CREATE&entityId=' + $s.Id) -Token (Get-OwnerToken)
        Assert-Status $r @(200) 'loc'
        Assert-Equal 1 $r.Body.totalItems 'totalItems'
        $item = $r.Body.items[0]
        Assert-Equal 'CREATE' $item.action 'action'
        Assert-Equal 'SUPPLIER' $item.entityType 'entityType'
        Assert-Equal $s.Id $item.entityId 'entityId'
        Assert-Equal $s.Name $item.detail.name 'detail.name'
        Assert-True ($item.actor.id -gt 0) 'actor.id'
    }

    Test-Case 'audit API: phan trang size=1 va tham so sai 422' {
        $r = Invoke-Api GET '/api/audit-logs?size=1' -Token (Get-OwnerToken)
        Assert-Status $r @(200) 'size=1'
        Assert-Equal 1 @($r.Body.items).Count 'so dong'
        Assert-Equal $r.Body.totalItems $r.Body.totalPages 'totalPages'
        Assert-Problem (Invoke-Api GET '/api/audit-logs?size=101' -Token (Get-OwnerToken)) 422 'VALIDATION_FAILED' 'size'
        Assert-Problem (Invoke-Api GET '/api/audit-logs?from=2026-12-02&to=2026-12-01' -Token (Get-OwnerToken)) 422 'VALIDATION_FAILED' 'from sau to'
    }

    Test-Case 'quyen DB cua ung dung: khong UPDATE/DELETE audit_log, khong sua don vi, khong xoa SKU, khong ghi locations' -NeedsDb {
        $cases = @(
            @{ What = 'UPDATE audit_log'; Sql = "UPDATE audit_log SET action = 'X';" },
            @{ What = 'DELETE audit_log'; Sql = 'DELETE FROM audit_log;' },
            @{ What = 'UPDATE sku_units'; Sql = 'UPDATE sku_units SET factor = factor + 1;' },
            @{ What = 'DELETE sku_units'; Sql = 'DELETE FROM sku_units;' },
            @{ What = 'DELETE skus'; Sql = 'DELETE FROM skus;' },
            @{ What = 'INSERT locations'; Sql = "INSERT INTO locations(code, name) VALUES ('E2E', 'E2E');" },
            @{ What = 'UPDATE locations'; Sql = "UPDATE locations SET name = 'X';" }
        )
        foreach ($c in $cases) {
            $r = Invoke-DbQuery $c.Sql -AsApp
            Assert-True ($r.ExitCode -ne 0) ($c.What + ': lenh duoc phep chay (phai bi tu choi)')
            Assert-True ($r.Err -match 'permission denied') ($c.What + ': phai bi tu choi bang permission denied')
        }
    }

    Test-Case 'toan ven: moi SKU co dung mot don vi goc (code = baseUnit, factor = 1); ma don vi khong trung trong SKU' -NeedsDb {
        Assert-Equal 0 ([int](Get-DbScalar 'SELECT count(*) FROM skus s WHERE (SELECT count(*) FROM sku_units u WHERE u.sku_id = s.id AND u.factor = 1 AND u.code = s.base_unit) <> 1')) 'SKU khong co dung mot don vi goc'
        Assert-Equal 0 ([int](Get-DbScalar 'SELECT count(*) FROM sku_units u JOIN skus s ON s.id = u.sku_id WHERE u.factor = 1 AND u.code <> s.base_unit')) 'don vi factor = 1 khong phai don vi goc'
        Assert-Equal 0 ([int](Get-DbScalar 'SELECT count(*) FROM sku_units u JOIN skus s ON s.id = u.sku_id WHERE u.code <> s.base_unit AND u.factor < 2')) 'don vi them co factor < 2'
        Assert-Equal 0 ([int](Get-DbScalar 'SELECT count(*) FROM (SELECT sku_id, code FROM sku_units GROUP BY sku_id, code HAVING count(*) > 1) d')) 'ma don vi trung'
        Assert-Equal 0 ([int](Get-DbScalar 'SELECT count(*) FROM skus WHERE base_unit NOT IN (''g'', ''ml'', ''piece'')')) 'baseUnit la'
    }

    Test-Case 'toan ven: mat khau luu dang BCrypt; username la chu thuong; vai tro hop le' -NeedsDb {
        Assert-Equal 0 ([int](Get-DbScalar @'
SELECT count(*) FROM app_users WHERE password_hash !~ '^\$2[aby]\$[0-9]{2}\$.{53}$'
'@)) 'password_hash khong phai BCrypt'
        Assert-Equal 0 ([int](Get-DbScalar 'SELECT count(*) FROM app_users WHERE username <> lower(username)')) 'username khong chu thuong'
        Assert-Equal 0 ([int](Get-DbScalar "SELECT count(*) FROM app_users WHERE role NOT IN ('OWNER','MANAGER','STAFF')")) 'vai tro la'
    }

    Test-Case 'toan ven: Flyway da ap dung V1, V2, V3, V4 thanh cong; khong co migration loi' -NeedsDb {
        Assert-Equal 0 ([int](Get-DbScalar 'SELECT count(*) FROM flyway_schema_history WHERE NOT success')) 'migration that bai'
        foreach ($v in @('1', '2', '3', '4')) {
            Assert-Equal 1 ([int](Get-DbScalar ("SELECT count(*) FROM flyway_schema_history WHERE version = '" + $v + "' AND success"))) ('migration V' + $v)
        }
    }

    Test-Case 'co lap: dung database thu nghiem rieng, ung dung khong phai superuser, kho (stock_movements) chua bi cham toi' -NeedsDb {
        Assert-Equal $ctx.DbName (Get-DbScalar 'SELECT current_database()') 'ten database'
        Assert-True ($ctx.DbName -ne 'smartinv_dev') 'khong duoc la smartinv_dev'
        Assert-Equal 'f' (Get-DbScalar "SELECT rolsuper FROM pg_roles WHERE rolname = 'smartinv_app'") 'smartinv_app la superuser'
        Assert-Equal 'f' (Get-DbScalar "SELECT rolcreaterole FROM pg_roles WHERE rolname = 'smartinv_app'") 'smartinv_app co CREATEROLE'
        Assert-Equal 0 ([int](Get-DbScalar 'SELECT count(*) FROM stock_movements')) 'stock_movements phai rong (3.2 khong ghi ton kho)'
    }
}
