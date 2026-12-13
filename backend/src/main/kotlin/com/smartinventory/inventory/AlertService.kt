package com.smartinventory.inventory

import com.smartinventory.common.PageResponse
import com.smartinventory.common.SqlSupport
import com.smartinventory.user.Role
import org.springframework.jdbc.core.simple.JdbcClient
import org.springframework.stereotype.Component
import org.springframework.transaction.annotation.Isolation
import org.springframework.transaction.annotation.Transactional
import java.math.RoundingMode
import java.time.LocalDate

/**
 * Cảnh báo tồn kho (chỉ đọc, không lưu bảng): tính tại thời điểm gọi, một mốc `today` (Asia/Ho_Chi_Minh). 4 loại của 3.5.1 dùng
 * COUNT và trang bằng SQL; `EXPIRY_RISK`, `REORDER` (3.5.2) tính bằng engine gợi ý nhập rồi nối vào cuối danh sách.
 *
 * Tồn khả dụng và `belowMin` lấy nguyên từ [InventoryQueryService.STOCK_CTE], nên không thể lệch với `/api/inventory/stock`.
 * Điều kiện hạn phản chiếu `ExpiryRules` (hết hạn `expiry < today`; cận hạn `today <= expiry <= today + expiry_warn_days`).
 *
 * - `OUT_OF_STOCK`: SKU hoạt động, tồn khả dụng 0, và (`minStock > 0` hoặc đã có phiếu OPENING/RECEIPT còn hiệu lực).
 *   SKU chưa từng nhập và không đặt mức tối thiểu thì không báo; phiếu nhập đã bị đảo không tính.
 * - `LOW_STOCK`: SKU hoạt động, `belowMin` và tồn khả dụng > 0.
 * - `EXPIRED`, `NEAR_EXPIRY`: mọi lô còn tồn có hạn, KỂ CẢ lô của SKU vô hiệu.
 */
@Component
class AlertService(
    private val jdbc: JdbcClient,
    private val inventory: InventoryQueryService,
    private val replenishment: ReplenishmentService,
) {

    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    fun list(q: AlertQuery, viewer: Role): PageResponse<AlertItem> {
        // Không đưa `inventory.today()` vào tham số mặc định: hàm `$default` đọc thẳng field trên proxy CGLIB (field null).
        val today = inventory.today()
        val requested = q.types.ifEmpty { AlertType.ORDERED }
        val stored = requested.filter { it in AlertType.STORED }
        // REORDER là gợi ý nhập nên chỉ OWNER, MANAGER thấy (QĐ9); STAFF lọc type=REORDER nhận trang rỗng.
        val computed = requested.filter { it !in AlertType.STORED && !(it == AlertType.REORDER && viewer == Role.STAFF) }
        val offset = q.page.toLong() * q.size

        var total = 0L
        val items = ArrayList<AlertItem>()
        if (stored.isNotEmpty()) {
            val (clause, params) = where(q, stored)
            val all = params + mapOf("today" to today)
            total = SqlSupport.bind(jdbc.sql("$CTE SELECT count(*) FROM al$clause"), all).query { rs, _ -> rs.getLong(1) }.single()
            if (offset < total) items.addAll(page(clause, all, q.size, offset, today))
        }
        if (computed.isNotEmpty()) {
            val extra = computedAlerts(q, computed, today)
            val from = minOf(maxOf(offset - total, 0L), extra.size.toLong()).toInt()
            items.addAll(extra.subList(from, minOf(from + q.size - items.size, extra.size)))
            total += extra.size
        }
        return PageResponse(items, q.page, q.size, total)
    }

    private fun page(clause: String, params: Map<String, Any>, limit: Int, offset: Long, today: LocalDate): List<AlertItem> =
        SqlSupport.bind(
            jdbc.sql(
                "$CTE SELECT * FROM al$clause " +
                    "ORDER BY al.rank, al.expiry_date NULLS LAST, al.code, al.sku_id, al.lot_id LIMIT :limit OFFSET :offset",
            ),
            params + mapOf("limit" to limit, "offset" to offset),
        ).query { rs, _ ->
            val expiry = rs.getObject("expiry_date", LocalDate::class.java)
            val lotId = rs.getLong("lot_id").takeUnless { rs.wasNull() }
            val qty = rs.getLong("qty").takeUnless { rs.wasNull() }
            AlertItem(
                AlertType.ofRank(rs.getInt("rank")),
                AlertSku(rs.getLong("sku_id"), rs.getString("code"), rs.getString("name"), rs.getString("base_unit"), rs.getBoolean("is_active")),
                rs.getLong("available_qty"), rs.getLong("min_stock"),
                lotId?.let { AlertLot(it, rs.getString("lot_code")) },
                qty, expiry?.toString(), ExpiryStatus.daysLeft(expiry, today), null,
            )
        }.list()

    /** `EXPIRY_RISK`: lô chưa cận hạn nhưng dự kiến không dùng kịp. `REORDER`: cần đặt theo ROP và chưa có cảnh báo thiếu hàng. */
    private fun computedAlerts(q: AlertQuery, types: List<String>, today: LocalDate): List<AlertItem> {
        val computations = replenishment.computeFor(today, q.skuId, q.category)
        val short: Set<Long> =
            if (AlertType.REORDER !in types) {
                emptySet()
            } else {
                jdbc.sql("$CTE SELECT sku_id FROM al WHERE rank IN (1, 3)").param("today", today)
                    .query { rs, _ -> rs.getLong(1) }.list().toSet()
            }
        val out = ArrayList<AlertItem>()
        for (c in computations) {
            val sku = AlertSku(c.sku.id, c.sku.code, c.sku.name, c.sku.baseUnit, c.sku.active)
            val r = c.result
            if (AlertType.EXPIRY_RISK in types) {
                for (use in r.lots) {
                    val risk = use.wasteRiskQty?.setScale(3, RoundingMode.HALF_UP) ?: continue
                    val expiry = use.lot.expiry ?: continue
                    if (risk.signum() <= 0 || ExpiryRules.isNearExpiry(expiry, today, c.warnDays)) continue
                    out.add(
                        AlertItem(
                            AlertType.EXPIRY_RISK, sku, r.availableQty, c.params.minStock, AlertLot(use.lot.id, use.lot.code),
                            use.lot.qty, expiry.toString(), ExpiryStatus.daysLeft(expiry, today), risk,
                        ),
                    )
                }
            }
            if (AlertType.REORDER in types && c.sku.active && r.reorderPoint != null && r.needsOrder && c.sku.id !in short) {
                out.add(AlertItem(AlertType.REORDER, sku, r.availableQty, c.params.minStock, null, null, null, null, null))
            }
        }
        return out.sortedWith(
            compareBy<AlertItem> { AlertType.rank(it.type) }
                .thenBy(nullsLast<String>()) { it.expiryDate }
                .thenBy { it.sku.code }
                .thenBy { it.sku.id }
                .thenBy { it.lot?.id ?: 0L },
        )
    }

    private fun where(q: AlertQuery, stored: List<String>): Pair<String, Map<String, Any>> {
        val w = ArrayList<String>()
        val p = LinkedHashMap<String, Any>()
        if (q.types.isNotEmpty()) { w.add("al.rank IN (:ranks)"); p["ranks"] = stored.map { AlertType.rank(it) } }
        q.skuId?.let { w.add("al.sku_id = :skuId"); p["skuId"] = it }
        q.category?.let { w.add("lower(al.category) = lower(:category)"); p["category"] = it }
        return Pair(if (w.isEmpty()) "" else " WHERE " + w.joinToString(" AND "), p)
    }

    private companion object {
        private const val SKU_COLUMNS = "t.id AS sku_id, t.code, t.name, t.category, t.base_unit, t.is_active, t.available_qty, t.min_stock"

        /** Đã từng nhập = có biến động của phiếu OPENING/RECEIPT còn POSTED (dùng `ix_mov_sku_occurred`). */
        private const val EVER_RECEIVED =
            "EXISTS (SELECT 1 FROM stock_movements m JOIN documents d ON d.id = m.document_id " +
                "WHERE m.sku_id = t.id AND d.doc_type IN ('OPENING', 'RECEIPT') AND d.status = 'POSTED')"

        /** Số ở cột `rank` = [AlertType.rank]: 1 OUT_OF_STOCK, 2 EXPIRED, 3 LOW_STOCK, 4 NEAR_EXPIRY (có test đối chiếu). */
        val CTE: String =
            InventoryQueryService.STOCK_CTE +
                ", al AS (" +
                "SELECT CASE WHEN t.available_qty = 0 THEN 1 ELSE 3 END AS rank, $SKU_COLUMNS, " +
                "CAST(NULL AS bigint) AS lot_id, CAST(NULL AS text) AS lot_code, CAST(NULL AS bigint) AS qty, CAST(NULL AS date) AS expiry_date " +
                "FROM t WHERE t.is_active AND (" +
                "(t.available_qty = 0 AND (t.min_stock > 0 OR $EVER_RECEIVED)) OR (t.available_qty > 0 AND t.below_min)) " +
                "UNION ALL " +
                "SELECT CASE WHEN l.expiry_date < CAST(:today AS date) THEN 2 ELSE 4 END AS rank, $SKU_COLUMNS, " +
                "l.id AS lot_id, l.lot_code, b.quantity AS qty, l.expiry_date " +
                "FROM t JOIN skus s ON s.id = t.id JOIN lots l ON l.sku_id = t.id JOIN stock_balances b ON b.lot_id = l.id " +
                "WHERE b.quantity > 0 AND l.expiry_date <= CAST(:today AS date) + s.expiry_warn_days) "
    }
}
