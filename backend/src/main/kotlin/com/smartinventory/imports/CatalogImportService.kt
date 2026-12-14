package com.smartinventory.imports

import com.smartinventory.catalog.AddUnitRequest
import com.smartinventory.catalog.CreateSkuRequest
import com.smartinventory.catalog.SkuPolicy
import com.smartinventory.catalog.SkuService
import com.smartinventory.security.AuthenticatedUser
import org.springframework.jdbc.core.simple.JdbcClient
import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Transactional

private class PlannedSku(val request: CreateSkuRequest, val units: List<AddUnitRequest>)

private class CatalogCheck(val planned: List<PlannedSku>, val findings: List<Finding>)

/**
 * Import danh mục SKU (chỉ tạo mới). Quy tắc nghiệp vụ lấy nguyên từ [SkuService]; việc ghi đi qua `create` và `addUnit`
 * nên có cùng kiểm tra và cùng audit. Toàn bộ file nằm trong MỘT transaction: một lỗi bất kỳ thì không ghi gì.
 */
@Service
class CatalogImportService(private val skus: SkuService, private val jdbc: JdbcClient) {

    @Transactional(readOnly = true)
    fun preview(file: ByteArray): ImportResult {
        val rows = ImportParser.catalog(file)
        val errors = check(rows).findings.map { it.error }
        return ImportResult(rows.size, errors.isEmpty(), errors, 0, null)
    }

    @Transactional
    fun commit(actor: AuthenticatedUser, file: ByteArray): ImportResult {
        val rows = ImportParser.catalog(file)
        val checked = check(rows)
        if (checked.findings.isNotEmpty()) throw ImportProblems.rejected(checked.findings, "SKU_CODE_TAKEN", "Mã SKU đã tồn tại")
        for (p in checked.planned) {
            val id = skus.create(actor, p.request).id
            p.units.forEach { skus.addUnit(actor, id, it) }
        }
        return ImportResult(rows.size, true, emptyList(), checked.planned.size, null)
    }

    private fun check(rows: List<CatalogRow>): CatalogCheck {
        val codes = rows.map { SkuPolicy.normalizeSkuCode(it.code) }
        val taken = jdbc.sql("SELECT code FROM skus WHERE code IN (:codes)").param("codes", codes.distinct())
            .query { rs, _ -> rs.getString("code") }.list().toSet()
        val names = rows.mapNotNull { it.supplierName }.distinct()
        val supplierIds = if (names.isEmpty()) {
            emptyMap()
        } else {
            jdbc.sql("SELECT id, name FROM suppliers WHERE name IN (:names)").param("names", names)
                .query { rs, _ -> rs.getString("name") to rs.getLong("id") }.list().toMap()
        }

        val findings = ArrayList<Finding>()
        val planned = ArrayList<PlannedSku>(rows.size)
        val firstRow = HashMap<String, Int>()
        rows.forEachIndexed { i, r ->
            val own = ArrayList<Finding>(r.findings)
            fun fail(field: String, message: String, conflict: Boolean) {
                own.add(Finding(ImportError(r.row, field, message), conflict))
            }

            val supplierId = r.supplierName?.let { supplierIds[it] }
            if (r.supplierName != null && supplierId == null) fail("supplierName", "nhà cung cấp chưa có trong danh mục (khớp đúng tên)", false)

            val request = CreateSkuRequest().also {
                it.code = r.code
                it.name = r.name
                it.category = r.category
                it.baseUnit = r.baseUnit
                it.trackExpiry = r.trackExpiry
                it.minStock = r.minStock
                it.supplierId = supplierId
                it.leadTimeDays = r.leadTimeDays
                it.reviewDays = r.reviewDays
                it.safetyDays = r.safetyDays
                it.expiryWarnDays = r.expiryWarnDays
                it.shelfLifeDays = r.shelfLifeDays
                it.manualDailyUsage = r.manualDailyUsage
                it.orderPackQty = r.orderPackQty
                it.moqQty = r.moqQty
            }
            skus.violationsForNew(request).forEach {
                fail(if (it.field == "supplierId") "supplierName" else it.field, it.message, false)
            }

            val code = codes[i]
            val earlier = firstRow.putIfAbsent(code, r.row)
            if (earlier != null) fail("code", "trùng mã với dòng $earlier trong file", false)
            else if (code in taken) fail("code", "mã SKU đã tồn tại", true)

            val unitRequests = ArrayList<AddUnitRequest>()
            val seenUnits = hashSetOf(r.baseUnit)
            for (u in r.units) {
                val unitCode = SkuPolicy.normalizeUnitCode(u.code)
                SkuPolicy.unitViolations(unitCode, u.factor).forEach {
                    fail(if (it.field == "code") u.codeColumn else u.factorColumn, it.message, false)
                }
                if (!seenUnits.add(unitCode)) fail(u.codeColumn, "đơn vị bị trùng trong SKU (kể cả đơn vị gốc)", false)
                unitRequests.add(AddUnitRequest().also { it.code = u.code; it.factor = u.factor })
            }

            findings.addAll(own)
            planned.add(PlannedSku(request, unitRequests))
        }
        return CatalogCheck(planned, ImportProblems.tidy(findings))
    }
}
