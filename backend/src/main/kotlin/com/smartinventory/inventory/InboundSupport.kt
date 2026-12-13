package com.smartinventory.inventory

import com.smartinventory.error.ApiException
import com.smartinventory.error.FieldViolation
import com.smartinventory.error.Problems
import org.springframework.http.HttpStatus
import org.springframework.jdbc.core.simple.JdbcClient
import org.springframework.stereotype.Component
import org.springframework.transaction.annotation.Propagation
import org.springframework.transaction.annotation.Transactional
import java.math.BigDecimal
import java.time.LocalDate
import java.time.OffsetDateTime

class SkuRow(val id: Long, val code: String, val baseUnit: String, val trackExpiry: Boolean, val active: Boolean, val expiryWarnDays: Int)

class ResolvedLine(val line: InboundLine, val sku: SkuRow, val unitCode: String, val factor: Long, val baseQty: Long)

class Resolved(val lines: List<ResolvedLine>, val occurredAt: OffsetDateTime, val eventDate: LocalDate) {
    /** Tổng đơn vị gốc theo SKU trong phiếu (nhiều dòng cùng SKU được cộng lại). */
    fun totalBySku(): Map<Long, Long> {
        val m = LinkedHashMap<Long, Long>()
        lines.forEach { m[it.sku.id] = Math.addExact(m[it.sku.id] ?: 0L, it.baseQty) }
        return m
    }
}

/**
 * Kiểm tra dữ liệu đầu vào với database (SKU, đơn vị, quy đổi, hạn dùng) và quy tắc số lượng bất thường.
 * Dùng chung cho ghi sổ (có khóa SKU) và preview (không khóa).
 */
@Component
class InboundSupport(private val jdbc: JdbcClient) {

    /**
     * @param lockSkus true: khóa SKU theo id tăng dần (`FOR NO KEY UPDATE`, cùng chế độ với `post_document`) TRƯỚC mọi lần đọc tồn/lô.
     * Thứ tự lỗi: 422 VALIDATION_FAILED (SKU không có, đơn vị không thuộc SKU, hạn sai dạng, quy đổi không nguyên) -> 422 SKU_INACTIVE
     * -> 422 LOT_EXPIRED
     * -> 422 EXPECTED_ORDER_MISMATCH -> 409 EXPECTED_ORDER_CLOSED.
     */
    @Transactional(propagation = Propagation.MANDATORY)
    fun resolve(cmd: InboundCommand, occurredAt: OffsetDateTime, lockSkus: Boolean): Resolved {
        val skuIds = cmd.lines.map { it.skuId }.distinct().sorted()
        val skuSql = "SELECT id, code, base_unit, track_expiry, is_active, expiry_warn_days FROM skus WHERE id IN (:ids) ORDER BY id" +
            if (lockSkus) " FOR NO KEY UPDATE" else ""
        val skus = jdbc.sql(skuSql).param("ids", skuIds)
            .query { rs, _ -> SkuRow(rs.getLong("id"), rs.getString("code"), rs.getString("base_unit"), rs.getBoolean("track_expiry"), rs.getBoolean("is_active"), rs.getInt("expiry_warn_days")) }
            .list().associateBy { it.id }
        val unitIds = cmd.lines.map { it.unitId }.distinct().sorted()
        val units = jdbc.sql("SELECT id, sku_id, code, factor FROM sku_units WHERE id IN (:ids)").param("ids", unitIds)
            .query { rs, _ -> UnitRow(rs.getLong("id"), rs.getLong("sku_id"), rs.getString("code"), rs.getLong("factor")) }
            .list().associateBy { it.id }

        val eventDate = ExpiryRules.dateOf(occurredAt)
        val bad = ArrayList<FieldViolation>()
        val inactive = ArrayList<FieldViolation>()
        val expired = ArrayList<FieldViolation>()
        val resolved = ArrayList<ResolvedLine>(cmd.lines.size)
        for (l in cmd.lines) {
            val p = "lines[${l.index}]"
            val sku = skus[l.skuId]
            if (sku == null) { bad.add(FieldViolation("$p.skuId", "SKU không tồn tại")); continue }
            if (!sku.active) inactive.add(FieldViolation("$p.skuId", "SKU đã bị vô hiệu, không nhập thêm được"))
            val unit = units[l.unitId]
            if (unit == null || unit.skuId != sku.id) { bad.add(FieldViolation("$p.unitId", "đơn vị không tồn tại hoặc không thuộc SKU")); continue }
            if (sku.trackExpiry && l.expiryDate == null) bad.add(FieldViolation("$p.expiryDate", "bắt buộc với SKU theo dõi hạn dùng"))
            if (!sku.trackExpiry && l.expiryDate != null) bad.add(FieldViolation("$p.expiryDate", "SKU không theo dõi hạn dùng, không được gửi hạn"))
            if (l.expiryDate != null && ExpiryRules.isExpired(l.expiryDate, eventDate)) expired.add(FieldViolation("$p.expiryDate", "lô đã hết hạn, chỉ được hủy"))
            when (val q = QuantityMath.toBaseQty(l.enteredQty, unit.factor)) {
                is BaseQty.Ok -> resolved.add(ResolvedLine(l, sku, unit.code, unit.factor, q.value))
                BaseQty.NotIntegral -> bad.add(FieldViolation("$p.enteredQty", "quy đổi ra số lẻ của đơn vị gốc ${sku.baseUnit}, không làm tròn"))
                BaseQty.OutOfRange -> bad.add(FieldViolation("$p.enteredQty", "số lượng quy đổi vượt phạm vi cho phép"))
            }
        }
        if (bad.isNotEmpty()) throw Problems.validation(bad)
        if (inactive.isNotEmpty()) {
            throw ApiException(HttpStatus.UNPROCESSABLE_CONTENT, "SKU_INACTIVE", "SKU đã bị vô hiệu", "Không nhập kho cho SKU đã bị vô hiệu.", inactive)
        }
        if (expired.isNotEmpty()) {
            throw ApiException(HttpStatus.UNPROCESSABLE_CONTENT, "LOT_EXPIRED", "Lô đã hết hạn", "Không nhận lô đã hết hạn (hàng hết hạn chỉ được hủy).", expired)
        }
        checkExpectedOrders(cmd.lines, lockSkus)
        val out = Resolved(resolved, occurredAt, eventDate)
        try {
            out.totalBySku()
        } catch (e: ArithmeticException) {
            throw Problems.validation(listOf(FieldViolation("lines", "tổng số lượng của một SKU vượt phạm vi cho phép")))
        }
        return out
    }

    /**
     * Đơn đặt được gắn (3.5.3b). Khi ghi sổ ([lock]) khóa dòng đơn theo id tăng dần SAU khóa SKU, nên lệnh đóng đơn chạy song song
     * phải chờ, và ngược lại lệnh nhập chờ rồi đọc trạng thái mới nhất. Nhận dư được phép (E1); không so `occurred_at` với đơn (E2).
     */
    private fun checkExpectedOrders(lines: List<InboundLine>, lock: Boolean) {
        val ids = lines.mapNotNull { it.expectedOrderId }.distinct().sorted()
        if (ids.isEmpty()) return
        val sql = "SELECT id, sku_id, status FROM expected_orders WHERE id IN (:ids) ORDER BY id" + if (lock) " FOR NO KEY UPDATE" else ""
        val orders = jdbc.sql(sql).param("ids", ids)
            .query { rs, _ -> OrderRow(rs.getLong("id"), rs.getLong("sku_id"), rs.getString("status")) }
            .list().associateBy { it.id }
        val mismatch = ArrayList<FieldViolation>()
        val closed = ArrayList<FieldViolation>()
        for (l in lines) {
            val id = l.expectedOrderId ?: continue
            val field = "lines[${l.index}].expectedOrderId"
            val order = orders[id]
            if (order == null || order.skuId != l.skuId) mismatch.add(FieldViolation(field, "đơn đặt không tồn tại hoặc không thuộc SKU của dòng"))
            else if (order.status != "OPEN") closed.add(FieldViolation(field, "đơn đặt đã đóng"))
        }
        if (mismatch.isNotEmpty()) {
            throw ApiException(HttpStatus.UNPROCESSABLE_CONTENT, "EXPECTED_ORDER_MISMATCH", "Đơn đặt không khớp", "Dòng nhập gắn đơn đặt không hợp lệ.", mismatch)
        }
        if (closed.isNotEmpty()) {
            throw ApiException(HttpStatus.CONFLICT, "EXPECTED_ORDER_CLOSED", "Đơn đặt đã đóng", "Không gắn được dòng nhập vào đơn đã đóng.", closed)
        }
    }

    private class OrderRow(val id: Long, val skuId: Long, val status: String)

    /** SKU có số lượng nhập vượt 3 lần trung vị các lần nhập trước (BA mục 3.1). Rỗng nếu không có gì cần xác nhận. */
    @Transactional(propagation = Propagation.MANDATORY)
    fun largeQuantities(resolved: Resolved): List<LargeItem> {
        val items = ArrayList<LargeItem>()
        for ((skuId, total) in resolved.totalBySku()) {
            val history = jdbc.sql(
                "SELECT sum(m.qty_delta) AS q FROM stock_movements m JOIN documents d ON d.id = m.document_id " +
                    "WHERE m.sku_id = :sku AND d.doc_type = 'RECEIPT' AND d.status = 'POSTED' " +
                    "AND NOT EXISTS (SELECT 1 FROM documents r WHERE r.reverses_document_id = d.id AND r.status = 'POSTED') GROUP BY m.document_id",
            ).param("sku", skuId).query { rs, _ -> rs.getLong("q") }.list()
            if (LargeQuantity.requiresConfirmation(total, history)) {
                val threshold = BigDecimal.valueOf(LargeQuantity.FACTOR).multiply(BigDecimal.valueOf(LargeQuantity.twiceMedian(history))).divide(BigDecimal(2))
                items.add(LargeItem(skuId, total, QuantityMath.plain(threshold), history.size))
            }
        }
        return items
    }
}

class UnitRow(val id: Long, val skuId: Long, val code: String, val factor: Long)

/** Một SKU cần xác nhận số lượng: tổng đơn vị gốc đang nhập, ngưỡng (3 x trung vị) và số lần nhập trước đã dùng để tính. */
class LargeItem(val skuId: Long, val requestedBaseQty: Long, val thresholdBaseQty: String, val previousReceipts: Int)
