# Suite Migration (tinh, khong can Backend): hash V1/V2/V3/V4 chua bi sua. Goi lai ops\Verify-MigrationHashes.ps1, khong viet lai.
# Luu y: Test-All.ps1 chay lai kiem tra nay SAU khi chay xong (ke ca khi that bai) voi ten 'hash sau khi chay'.
Register-Suite -Name 'Migration' -Kind 'Static' -Order 10 -Description 'Hash migration V1/V2/V3/V4 (truoc khi chay)' -Body {
    Test-Case 'V1, V2, V3, V4 khop hash da khoa' {
        $global:LASTEXITCODE = 0
        $out = & (Join-Path $global:SiOpsRoot 'Verify-MigrationHashes.ps1') 6>&1
        $code = $LASTEXITCODE
        if ($code -ne 0) { throw ('Verify-MigrationHashes that bai: ' + ((@($out) | ForEach-Object { "$_" }) -join ' | ')) }
    }
    Test-Case 'du bon file migration ton tai' {
        $dir = Join-Path (Get-RepoRoot) 'backend/src/main/resources/db/migration'
        foreach ($n in @('V1__init.sql', 'V2__fix_approval_rules.sql', 'V3__app_role_and_grants.sql', 'V4__expected_orders_idempotency.sql')) {
            Assert-True (Test-Path -LiteralPath (Join-Path $dir $n)) ("thieu $n")
        }
    }
}
