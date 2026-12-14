# Suite Unit (tinh): ket qua build + test Gradle. Khong chay lai Gradle o day (Test-All.ps1 chay Test-Backend.ps1 truoc),
# chi XAC THUC ket qua: dau build khop ma nguon, jar ton tai, so test toi thieu, khong fail/skip, du cac lop test bat buoc.
# Moi test Gradle duoc dua vao bao cao thanh mot dong rieng (suite 'Unit').
Register-Suite -Name 'Unit' -Kind 'Static' -Order 20 -Description 'Toan bo test Gradle (unit + integration Testcontainers)' -Body {
    $ctx = $global:SiCtx
    $required = @(
        'com.smartinventory.audit.MiniJsonTest', 'com.smartinventory.auth.ApiExceptionTest', 'com.smartinventory.auth.AuditFailureRollbackIT',
        'com.smartinventory.auth.AuthenticationIT', 'com.smartinventory.catalog.SkuApiIT', 'com.smartinventory.catalog.SkuPolicyTest',
        'com.smartinventory.catalog.SupplierApiIT', 'com.smartinventory.db.FlywayMigrationIT', 'com.smartinventory.db.MigrationLockTest',
        'com.smartinventory.db.RoleIsolationIT', 'com.smartinventory.db.V3ProvisioningIT', 'com.smartinventory.error.ApiExceptionHandlerTest',
        'com.smartinventory.error.RequestIdFilterTest', 'com.smartinventory.error.SqlErrorMapperTest', 'com.smartinventory.security.BearerTokenParsingTest',
        'com.smartinventory.security.JwtServiceTest', 'com.smartinventory.security.LoginThrottleTest', 'com.smartinventory.user.CredentialsTest',
        'com.smartinventory.user.LastOwnerRaceIT', 'com.smartinventory.user.OwnerBootstrapIT', 'com.smartinventory.user.UserAdminLockIT',
        'com.smartinventory.user.UserAdminServiceTest', 'com.smartinventory.user.UserManagementIT', 'com.smartinventory.web.ApplicationIT',
        'com.smartinventory.inventory.QuantityMathTest', 'com.smartinventory.inventory.InboundRequestParserTest', 'com.smartinventory.inventory.PayloadCanonicalizerTest',
        'com.smartinventory.inventory.LotPolicyTest', 'com.smartinventory.inventory.QuantityRulesTest', 'com.smartinventory.inventory.DeadlockRetryTest',
        'com.smartinventory.inventory.InboundApiIT', 'com.smartinventory.inventory.InboundIdempotencyIT', 'com.smartinventory.inventory.InboundGuardsIT',
        'com.smartinventory.inventory.InboundConcurrencyIT',
        'com.smartinventory.inventory.HistoricalStockTest', 'com.smartinventory.inventory.ReductionAllocatorTest', 'com.smartinventory.inventory.SplitLinesTest',
        'com.smartinventory.inventory.IssueRequestParserTest', 'com.smartinventory.inventory.IssuePayloadTest', 'com.smartinventory.inventory.LotAvailabilitySqlIT',
        'com.smartinventory.inventory.OutboundApiIT', 'com.smartinventory.inventory.OutboundIdempotencyIT', 'com.smartinventory.inventory.OutboundGuardsIT',
        'com.smartinventory.inventory.OutboundConcurrencyIT',
        'com.smartinventory.inventory.WasteRequestParserTest', 'com.smartinventory.inventory.WastePayloadTest', 'com.smartinventory.inventory.WasteAllocationTest',
        'com.smartinventory.inventory.WasteApiIT', 'com.smartinventory.inventory.WasteIdempotencyIT', 'com.smartinventory.inventory.WasteGuardsIT',
        'com.smartinventory.inventory.WasteConcurrencyIT',
        'com.smartinventory.inventory.DocumentListParserTest', 'com.smartinventory.inventory.DocumentListApiIT',
        'com.smartinventory.inventory.InventoryQueryParserTest', 'com.smartinventory.inventory.InventoryQueryApiIT',
        'com.smartinventory.inventory.Phase33IntegrationIT', 'com.smartinventory.inventory.Phase33RetryIT',
        'com.smartinventory.inventory.ReversalRequestParserTest', 'com.smartinventory.inventory.ReversalApiIT', 'com.smartinventory.inventory.ReversalLifecycleIT',
        'com.smartinventory.inventory.StocktakeRequestParserTest', 'com.smartinventory.inventory.StocktakeApiIT', 'com.smartinventory.inventory.StocktakeConcurrencyIT',
        'com.smartinventory.inventory.StocktakeApprovalParserTest', 'com.smartinventory.inventory.StocktakeApprovalIT', 'com.smartinventory.inventory.StocktakeApprovalConcurrencyIT',
        'com.smartinventory.inventory.Phase34IntegrationIT', 'com.smartinventory.inventory.Phase34ConcurrencyIT', 'com.smartinventory.inventory.Phase34RetryIT',
        'com.smartinventory.inventory.AlertQueryParserTest', 'com.smartinventory.inventory.AlertApiIT', 'com.smartinventory.inventory.ReplenishmentEngineTest', 'com.smartinventory.inventory.ReplenishmentQueryParserTest', 'com.smartinventory.inventory.ReplenishmentApiIT',
        'com.smartinventory.db.ExpectedOrderMigrationIT', 'com.smartinventory.inventory.ExpectedOrderParserTest', 'com.smartinventory.inventory.ExpectedOrderApiIT', 'com.smartinventory.inventory.ExpectedOrderIdempotencyIT',
        'com.smartinventory.inventory.ExpectedOrderLinkTest', 'com.smartinventory.inventory.ExpectedOrderReceiptIT',
        'com.smartinventory.audit.AuditLogParserTest', 'com.smartinventory.audit.AuditLogApiIT',
        'com.smartinventory.imports.ImportParserTest', 'com.smartinventory.imports.ImportApiIT'
    )
    Test-Case 'dau build hop le: khop ma nguon, jar va ket qua test (khong dung du lieu cu)' {
        $v = Test-BuildStamp
        Assert-True $v.Ok $v.Message
    }
    Test-Case 'build Gradle thanh cong (BUILD SUCCESSFUL)' {
        Assert-True ($ctx.BuildOk -eq $true) ('Build Gradle khong thanh cong hoac chua duoc xac thuc: ' + $ctx.BuildNote)
    }
    $unit = Read-UnitResults
    Test-Case ('co ket qua test va tong so >= {0} (muc toi thieu hien tai)' -f $ctx.MinUnitTests) {
        Assert-True ($unit.Total -ge $ctx.MinUnitTests) ('chi co {0} test, can it nhat {1}' -f $unit.Total, $ctx.MinUnitTests)
    }
    Test-Case 'khong co test that bai hoac loi' {
        Assert-Equal 0 $unit.Failed 'so test that bai'
    }
    Test-Case 'khong co test bi bo qua (skipped/@Disabled)' {
        Assert-Equal 0 $unit.Skipped 'so test bi bo qua'
    }
    Test-Case 'cac lop test bat buoc cua 3.1 - 3.3.1 con ton tai' {
        $missing = @($required | Where-Object { $unit.Classes -notcontains $_ })
        Assert-True ($missing.Count -eq 0) ('thieu lop test: ' + ($missing -join ', '))
    }
    foreach ($c in $unit.Cases) {
        Add-Result -Suite 'Unit' -Name ($c.Class + ' > ' + $c.Name) -Status $c.Status -DurationMs ([int]($c.Seconds * 1000)) -Message $c.Message -Quiet
    }
    Write-Host ('       (Gradle: {0} test, {1} fail, {2} skipped; chi tiet tung test nam trong bao cao)' -f $unit.Total, $unit.Failed, $unit.Skipped)
}
