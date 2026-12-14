package com.smartinventory.imports

import com.smartinventory.inventory.BaseQty
import com.smartinventory.inventory.ExistingLot
import com.smartinventory.inventory.ExpiryRules
import com.smartinventory.inventory.LotConflict
import com.smartinventory.inventory.LotPolicy
import com.smartinventory.inventory.LotSpec
import com.smartinventory.inventory.QuantityMath
import com.smartinventory.catalog.SkuPolicy
import com.smartinventory.user.Role
import org.springframework.jdbc.core.simple.JdbcClient
import org.springframework.stereotype.Component
import org.springframework.transaction.annotation.Propagation
import org.springframework.transaction.annotation.Transactional
import java.time.OffsetDateTime

class OpeningTarget(val skuId: Long, val unitId: Long)

/** [targets]: SKU và đơn vị tìm được theo số dòng; [unknownCodes]: có mã SKU hoặc đơn vị không tra được. */
class OpeningCheck(val findings: List<Finding>, val targets: Map<Int, OpeningTarget>, val unknownCodes: Boolean)

private class CsvSku(val id: Long, val code: String, val baseUnit: String, val trackExpiry: Boolean, val active: Boolean)

private class CsvUnit(val id: Long, val factor: Long)

/**
 * Kiểm tra mọi dòng tồn đầu với database và gom hết lỗi (preview và ghi dùng chung). Quy tắc như `POST /api/openings`
 * (SKU hoạt động, đơn vị thuộc SKU, quy đổi nguyên, hạn dùng, lô bất biến), thêm G1: SKU đã có phiếu tồn đầu chưa đảo thì từ chối.
 */
@Component
class OpeningImportChecker(private val jdbc: JdbcClient) {

    @Transactional(readOnly = true)
    fun check(rows: List<OpeningRow>, occurredAt: OffsetDateTime?, role: Role): OpeningCheck = run(rows, occurredAt, role, false)

    /** Gọi trong transaction ghi: khóa SKU theo id tăng dần trước khi đọc tồn đầu và lô, nên hai import song song không cùng lọt. */
    @Transactional(propagation = Propagation.MANDATORY)
    fun checkLocked(rows: List<OpeningRow>, occurredAt: OffsetDateTime?, role: Role): OpeningCheck = run(rows, occurredAt, role, true)

    private fun run(rows: List<OpeningRow>, occurredAt: OffsetDateTime?, role: Role, lock: Boolean): OpeningCheck {
        val at = occurredAt ?: jdbc.sql("SELECT clock_timestamp()").query { rs, _ -> rs.getObject(1, OffsetDateTime::class.java) }.single()
        val eventDate = ExpiryRules.dateOf(at)

        val codes = rows.map { SkuPolicy.normalizeSkuCode(it.skuCode) }.filter { it.isNotEmpty() }.distinct()
        val skus = if (codes.isEmpty()) {
            emptyMap()
        } else {
            val sql = "SELECT id, code, base_unit, track_expiry, is_active FROM skus WHERE code IN (:codes) ORDER BY id" +
                if (lock) " FOR NO KEY UPDATE" else ""
            jdbc.sql(sql).param("codes", codes)
                .query { rs, _ -> CsvSku(rs.getLong("id"), rs.getString("code"), rs.getString("base_unit"), rs.getBoolean("track_expiry"), rs.getBoolean("is_active")) }
                .list().associateBy { it.code }
        }
        val ids = skus.values.map { it.id }.sorted()
        val units = HashMap<Pair<Long, String>, CsvUnit>()
        val opened = HashSet<Long>()
        val lots = HashMap<Pair<Long, String>, ExistingLot>()
        if (ids.isNotEmpty()) {
            jdbc.sql("SELECT id, sku_id, code, factor FROM sku_units WHERE sku_id IN (:ids)").param("ids", ids)
                .query { rs, _ -> (rs.getLong("sku_id") to rs.getString("code")) to CsvUnit(rs.getLong("id"), rs.getLong("factor")) }
                .list().forEach { units[it.first] = it.second }
            jdbc.sql(
                "SELECT DISTINCT l.sku_id FROM document_lines l JOIN documents d ON d.id = l.document_id " +
                    "WHERE l.sku_id IN (:ids) AND d.doc_type = 'OPENING' AND d.status = 'POSTED' " +
                    "AND NOT EXISTS (SELECT 1 FROM documents r WHERE r.reverses_document_id = d.id AND r.status = 'POSTED')",
            ).param("ids", ids).query { rs, _ -> rs.getLong("sku_id") }.list().forEach { opened.add(it) }
            val lotCodes = rows.mapNotNull { it.lotCode }.distinct()
            if (lotCodes.isNotEmpty()) {
                jdbc.sql("SELECT id, sku_id, lot_code, expiry_date, unit_cost FROM lots WHERE sku_id IN (:ids) AND lot_code IN (:codes)")
                    .param("ids", ids).param("codes", lotCodes)
                    .query { rs, _ ->
                        (rs.getLong("sku_id") to rs.getString("lot_code")) to
                            ExistingLot(rs.getLong("id"), rs.getObject("expiry_date", java.time.LocalDate::class.java), rs.getBigDecimal("unit_cost"))
                    }
                    .list().forEach { lots[it.first] = it.second }
            }
        }

        val findings = ArrayList<Finding>()
        val targets = HashMap<Int, OpeningTarget>()
        val firstLots = HashMap<Pair<Long, String>, LotSpec>()
        val totals = HashMap<Long, Long>()
        var unknown = false
        for (r in rows) {
            findings.addAll(r.findings)
            fun fail(field: String, message: String, conflict: Boolean = false) {
                findings.add(Finding(ImportError(r.row, field, message), conflict))
            }
            if (r.skuCode.isEmpty()) continue
            val sku = skus[SkuPolicy.normalizeSkuCode(r.skuCode)]
            if (sku == null) {
                fail("skuCode", "SKU không tồn tại")
                unknown = true
                continue
            }
            if (sku.id in opened) fail("skuCode", "SKU đã có phiếu tồn đầu (đảo phiếu đó nếu muốn nhập lại)", true)
            if (!sku.active) fail("skuCode", "SKU đã bị vô hiệu, không nhập thêm được")

            if (sku.trackExpiry && r.expiryDate == null) fail("expiryDate", "bắt buộc với SKU theo dõi hạn dùng")
            if (!sku.trackExpiry && r.expiryDate != null) fail("expiryDate", "SKU không theo dõi hạn dùng, để trống")
            if (r.expiryDate != null && ExpiryRules.isExpired(r.expiryDate, eventDate)) fail("expiryDate", "lô đã hết hạn, không nhận vào kho")

            if (r.lotCode != null) {
                val key = sku.id to r.lotCode
                val spec = LotSpec(r.expiryDate, r.unitCost)
                val existing = lots[key]
                val first = firstLots[key]
                // Cùng thứ tự như khi ghi sổ: lô đã có thì so với lô đó; lô mới thì so với dòng đầu cùng mã trong file.
                val conflict = when {
                    existing != null -> LotPolicy.checkExisting(existing, spec, role)
                    first != null -> LotPolicy.checkWithinDocument(first, spec)
                    else -> null
                }
                if (first == null) firstLots[key] = spec
                when (conflict) {
                    LotConflict.EXPIRY_MISMATCH -> fail("expiryDate", "khác hạn dùng của lô đã có; lô không sửa được, dùng mã lô khác")
                    LotConflict.COST_MISMATCH -> fail("unitCost", "khác giá nhập của lô đã có; bỏ trống hoặc dùng mã lô khác")
                    LotConflict.COST_NOT_ALLOWED -> fail("unitCost", "không được gửi khi dùng lại lô đã có")
                    LotConflict.WITHIN_DOCUMENT_MISMATCH -> fail("lotCode", "cùng mã lô nhưng hạn dùng hoặc giá khác dòng đầu trong file")
                    null -> {}
                }
            }

            if (r.unitCode.isEmpty()) continue
            val unit = units[sku.id to SkuPolicy.normalizeUnitCode(r.unitCode)]
            if (unit == null) {
                fail("unitCode", "đơn vị không thuộc SKU")
                unknown = true
                continue
            }
            targets[r.row] = OpeningTarget(sku.id, unit.id)
            val quantity = r.quantity ?: continue
            when (val q = QuantityMath.toBaseQty(quantity, unit.factor)) {
                is BaseQty.Ok -> {
                    val total = totals[sku.id] ?: 0L
                    if (q.value > Long.MAX_VALUE - total) fail("quantity", "tổng số lượng của một SKU vượt phạm vi cho phép")
                    else totals[sku.id] = total + q.value
                }
                BaseQty.NotIntegral -> fail("quantity", "quy đổi ra số lẻ của đơn vị gốc ${sku.baseUnit}, không làm tròn")
                BaseQty.OutOfRange -> fail("quantity", "số lượng quy đổi vượt phạm vi cho phép")
            }
        }
        return OpeningCheck(ImportProblems.tidy(findings), targets, unknown)
    }
}
