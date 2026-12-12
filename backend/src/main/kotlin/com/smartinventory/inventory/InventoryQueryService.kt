package com.smartinventory.inventory

import com.smartinventory.common.PageResponse
import com.smartinventory.common.SqlSupport
import com.smartinventory.user.Role
import org.springframework.jdbc.core.simple.JdbcClient
import org.springframework.stereotype.Component
import org.springframework.transaction.annotation.Transactional
import java.time.Clock
import java.time.LocalDate
import java.time.OffsetDateTime

/**
 * Tra cứu kho (chỉ đọc, 3.3.3c). Mỗi endpoint đúng 2 truy vấn (COUNT và trang), không N+1. COUNT và trang dùng chung một đoạn WHERE,
 * một bộ tham số và MỘT mốc ngày hiện hành `today` (Asia/Ho_Chi_Minh, tính một lần mỗi lần gọi qua `ExpiryRules`), cũng là mốc dùng để
 * tính `daysLeft` và trạng thái ở phía Kotlin. Một kho duy nhất (`MAIN`) nên không có tham số kho.
 */
@Component
class InventoryQueryService(private val jdbc: JdbcClient, private val clock: Clock) {

    fun today(): LocalDate = ExpiryRules.dateOf(OffsetDateTime.now(clock))

    // ------------------------------------------------------------ tồn theo SKU

    @Transactional(readOnly = true)
    fun stock(q: StockQuery, today: LocalDate = today()): PageResponse<StockItem> {
        val (clause, params) = stockWhere(q)
        val all = params + mapOf("today" to today)
        val total = SqlSupport.bind(jdbc.sql("$STOCK_CTE SELECT count(*) FROM t$clause"), all).query { rs, _ -> rs.getLong(1) }.single()
        val items = SqlSupport.bind(
            jdbc.sql("$STOCK_CTE SELECT * FROM t$clause ORDER BY t.code, t.id LIMIT :limit OFFSET :offset"),
            all + mapOf("limit" to q.size, "offset" to q.page.toLong() * q.size),
        ).query { rs, _ ->
            val nearest = rs.getObject("nearest_expiry", LocalDate::class.java)
            StockItem(
                rs.getLong("id"), rs.getString("code"), rs.getString("name"), rs.getString("category"), rs.getString("base_unit"),
                rs.getBoolean("is_active"), rs.getBoolean("track_expiry"), rs.getLong("min_stock"),
                rs.getLong("quantity"), rs.getLong("expired_qty"), rs.getLong("near_qty"), rs.getLong("available_qty"),
                rs.getInt("lot_count"), rs.getBoolean("below_min"),
                nearest?.toString(), ExpiryStatus.daysLeft(nearest, today),
            )
        }.list()
        return PageResponse(items, q.page, q.size, total)
    }

    internal fun stockWhere(q: StockQuery): Pair<String, Map<String, Any>> {
        val w = ArrayList<String>()
        val p = LinkedHashMap<String, Any>()
        q.q?.let {
            w.add("(t.code ILIKE :q ESCAPE '\\' OR t.name ILIKE :q ESCAPE '\\')")
            p["q"] = "%" + it.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%"
        }
        q.category?.let { w.add("lower(t.category) = lower(:category)"); p["category"] = it }
        q.active?.let { w.add("t.is_active = :active"); p["active"] = it }
        q.belowMin?.let { w.add(if (it) "t.below_min" else "NOT t.below_min") }
        if (q.hasStock) w.add("t.quantity > 0") // hasStock=false: không lọc, trả cả còn tồn và hết tồn
        q.supplierId?.let { w.add("t.supplier_id = :supplierId"); p["supplierId"] = it }
        return Pair(if (w.isEmpty()) "" else " WHERE " + w.joinToString(" AND "), p)
    }

    // ------------------------------------------------------------ lô và số dư

    @Transactional(readOnly = true)
    fun lots(q: LotQuery, viewer: Role, today: LocalDate = today()): PageResponse<LotItem> {
        val (clause, params) = lotWhere(q)
        val all = params + mapOf("today" to today)
        val total = SqlSupport.bind(jdbc.sql("SELECT count(*) FROM lots l JOIN skus s ON s.id = l.sku_id LEFT JOIN stock_balances b ON b.lot_id = l.id$clause"), all)
            .query { rs, _ -> rs.getLong(1) }.single()
        val canSeeCost = viewer == Role.OWNER || viewer == Role.MANAGER
        val items = SqlSupport.bind(
            jdbc.sql(
                "SELECT l.id, l.lot_code, l.sku_id, s.code AS sku_code, s.name AS sku_name, s.is_active, s.base_unit, s.expiry_warn_days, " +
                    "l.expiry_date, coalesce(b.quantity, 0) AS quantity, l.unit_cost " +
                    "FROM lots l JOIN skus s ON s.id = l.sku_id LEFT JOIN stock_balances b ON b.lot_id = l.id$clause " +
                    "ORDER BY l.expiry_date NULLS LAST, l.created_at, l.id LIMIT :limit OFFSET :offset",
            ),
            all + mapOf("limit" to q.size, "offset" to q.page.toLong() * q.size),
        ).query { rs, _ ->
            val expiry = rs.getObject("expiry_date", LocalDate::class.java)
            val cost = rs.getBigDecimal("unit_cost")
            LotItem(
                rs.getLong("id"), rs.getString("lot_code"), rs.getLong("sku_id"), rs.getString("sku_code"), rs.getString("sku_name"),
                rs.getBoolean("is_active"), rs.getString("base_unit"), expiry?.toString(), ExpiryStatus.daysLeft(expiry, today),
                ExpiryStatus.of(expiry, today, rs.getInt("expiry_warn_days")), rs.getLong("quantity"),
                if (canSeeCost && cost != null) QuantityMath.normalize(cost) else null,
            )
        }.list()
        return PageResponse(items, q.page, q.size, total)
    }

    /** Điều kiện trạng thái hạn trong SQL phản chiếu `ExpiryRules` / `ExpiryStatus.of` với cùng `:today` (có test ranh giới đối chiếu). */
    internal fun lotWhere(q: LotQuery): Pair<String, Map<String, Any>> {
        val w = ArrayList<String>()
        val p = LinkedHashMap<String, Any>()
        q.skuId?.let { w.add("l.sku_id = :skuId"); p["skuId"] = it }
        if (q.statuses.isNotEmpty()) {
            val parts = q.statuses.map {
                when (it) {
                    ExpiryStatus.EXPIRED -> "l.expiry_date < CAST(:today AS date)"
                    ExpiryStatus.NEAR -> "(l.expiry_date >= CAST(:today AS date) AND l.expiry_date <= CAST(:today AS date) + s.expiry_warn_days)"
                    ExpiryStatus.OK -> "l.expiry_date > CAST(:today AS date) + s.expiry_warn_days"
                    else -> "l.expiry_date IS NULL"
                }
            }
            w.add("(" + parts.joinToString(" OR ") + ")")
        }
        if (q.hasStock) w.add("coalesce(b.quantity, 0) > 0")
        q.expiryFrom?.let { w.add("l.expiry_date >= :expiryFrom"); p["expiryFrom"] = it }
        q.expiryTo?.let { w.add("l.expiry_date <= :expiryTo"); p["expiryTo"] = it }
        return Pair(if (w.isEmpty()) "" else " WHERE " + w.joinToString(" AND "), p)
    }

    // ------------------------------------------------------------ sổ cái

    @Transactional(readOnly = true)
    fun movements(q: MovementQuery): PageResponse<MovementItem> {
        val (clause, params) = movementWhere(q)
        val total = SqlSupport.bind(jdbc.sql("SELECT count(*) FROM stock_movements m JOIN documents d ON d.id = m.document_id$clause"), params)
            .query { rs, _ -> rs.getLong(1) }.single()
        val items = SqlSupport.bind(
            jdbc.sql(
                "SELECT m.id, m.document_id, d.doc_type, m.sku_id, m.lot_id, l.lot_code, m.qty_delta, m.occurred_at, m.created_at, m.created_by, cu.full_name " +
                    "FROM stock_movements m JOIN documents d ON d.id = m.document_id JOIN lots l ON l.id = m.lot_id JOIN app_users cu ON cu.id = m.created_by$clause " +
                    "ORDER BY m.occurred_at DESC, m.id DESC LIMIT :limit OFFSET :offset",
            ),
            params + mapOf("limit" to q.size, "offset" to q.page.toLong() * q.size),
        ).query { rs, _ ->
            MovementItem(
                rs.getLong("id"), rs.getLong("document_id"), rs.getString("doc_type"), rs.getLong("sku_id"), rs.getLong("lot_id"), rs.getString("lot_code"),
                rs.getLong("qty_delta"), rs.getObject("occurred_at", OffsetDateTime::class.java).toString(),
                rs.getObject("created_at", OffsetDateTime::class.java).toString(), UserRef(rs.getLong("created_by"), rs.getString("full_name")),
            )
        }.list()
        return PageResponse(items, q.page, q.size, total)
    }

    internal fun movementWhere(q: MovementQuery): Pair<String, Map<String, Any>> {
        val w = ArrayList<String>()
        val p = LinkedHashMap<String, Any>()
        q.skuId?.let { w.add("m.sku_id = :skuId"); p["skuId"] = it }
        q.lotId?.let { w.add("m.lot_id = :lotId"); p["lotId"] = it }
        q.documentId?.let { w.add("m.document_id = :documentId"); p["documentId"] = it }
        if (q.types.isNotEmpty()) { w.add("d.doc_type IN (:types)"); p["types"] = q.types }
        q.from?.let { w.add("m.occurred_at >= :from"); p["from"] = it }
        q.toExclusive?.let { w.add("m.occurred_at < :to"); p["to"] = it }
        return Pair(if (w.isEmpty()) "" else " WHERE " + w.joinToString(" AND "), p)
    }

    internal companion object {
        /**
         * Dùng chung với `AlertService` (3.5.1) để tồn khả dụng và `belowMin` có đúng một định nghĩa.
         * Gộp số dư theo SKU một lần (không N+1). Ba tập theo hạn của lô, tất cả theo cùng `:today`:
         * hết hạn `expiry < today`; cận hạn `today <= expiry <= today + expiry_warn_days`; hai tập rời nhau nên không tính trùng.
         */
        const val STOCK_CTE =
            "WITH agg AS (" +
                "SELECT b.sku_id, CAST(sum(b.quantity) AS bigint) AS quantity, CAST(count(*) FILTER (WHERE b.quantity > 0) AS int) AS lot_count, " +
                "CAST(coalesce(sum(b.quantity) FILTER (WHERE l.expiry_date < CAST(:today AS date)), 0) AS bigint) AS expired_qty, " +
                "CAST(coalesce(sum(b.quantity) FILTER (WHERE l.expiry_date >= CAST(:today AS date) AND l.expiry_date <= CAST(:today AS date) + s.expiry_warn_days), 0) AS bigint) AS near_qty, " +
                "min(l.expiry_date) FILTER (WHERE b.quantity > 0) AS nearest_expiry " +
                "FROM stock_balances b JOIN lots l ON l.id = b.lot_id JOIN skus s ON s.id = b.sku_id GROUP BY b.sku_id), " +
                "t AS (SELECT s.id, s.code, s.name, s.category, s.base_unit, s.is_active, s.track_expiry, s.min_stock, s.supplier_id, " +
                "coalesce(a.quantity, 0) AS quantity, coalesce(a.expired_qty, 0) AS expired_qty, coalesce(a.near_qty, 0) AS near_qty, " +
                "coalesce(a.quantity, 0) - coalesce(a.expired_qty, 0) AS available_qty, coalesce(a.lot_count, 0) AS lot_count, a.nearest_expiry, " +
                "(s.min_stock > 0 AND coalesce(a.quantity, 0) - coalesce(a.expired_qty, 0) <= s.min_stock) AS below_min " +
                "FROM skus s LEFT JOIN agg a ON a.sku_id = s.id) "
    }
}
