package com.smartinventory.inventory

import com.smartinventory.common.PageResponse
import com.smartinventory.common.SqlSupport
import org.springframework.jdbc.core.simple.JdbcClient
import org.springframework.stereotype.Component
import org.springframework.transaction.annotation.Transactional
import java.time.LocalDate

/**
 * Cảnh báo tồn kho (3.5.1, chỉ đọc, không lưu bảng): tính tại thời điểm gọi. Đúng 2 truy vấn (COUNT và trang), cùng một WHERE và
 * một mốc `today` (Asia/Ho_Chi_Minh, lấy từ [InventoryQueryService.today]).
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
class AlertService(private val jdbc: JdbcClient, private val inventory: InventoryQueryService) {

    @Transactional(readOnly = true)
    fun list(q: AlertQuery): PageResponse<AlertItem> {
        // Không đưa `inventory.today()` vào tham số mặc định: hàm `$default` đọc thẳng field trên proxy CGLIB (field null).
        val today = inventory.today()
        val (clause, params) = where(q)
        val all = params + mapOf("today" to today)
        val total = SqlSupport.bind(jdbc.sql("$CTE SELECT count(*) FROM al$clause"), all).query { rs, _ -> rs.getLong(1) }.single()
        val items = SqlSupport.bind(
            jdbc.sql(
                "$CTE SELECT * FROM al$clause " +
                    "ORDER BY al.rank, al.expiry_date NULLS LAST, al.code, al.sku_id, al.lot_id LIMIT :limit OFFSET :offset",
            ),
            all + mapOf("limit" to q.size, "offset" to q.page.toLong() * q.size),
        ).query { rs, _ ->
            val expiry = rs.getObject("expiry_date", LocalDate::class.java)
            val lotId = rs.getLong("lot_id").takeUnless { rs.wasNull() }
            val qty = rs.getLong("qty").takeUnless { rs.wasNull() }
            AlertItem(
                AlertType.ofRank(rs.getInt("rank")),
                AlertSku(rs.getLong("sku_id"), rs.getString("code"), rs.getString("name"), rs.getString("base_unit"), rs.getBoolean("is_active")),
                rs.getLong("available_qty"), rs.getLong("min_stock"),
                lotId?.let { AlertLot(it, rs.getString("lot_code")) },
                qty, expiry?.toString(), ExpiryStatus.daysLeft(expiry, today),
            )
        }.list()
        return PageResponse(items, q.page, q.size, total)
    }

    private fun where(q: AlertQuery): Pair<String, Map<String, Any>> {
        val w = ArrayList<String>()
        val p = LinkedHashMap<String, Any>()
        if (q.types.isNotEmpty()) { w.add("al.rank IN (:ranks)"); p["ranks"] = q.types.map { AlertType.rank(it) } }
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
