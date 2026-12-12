package com.smartinventory.inventory

import com.smartinventory.common.PageResponse
import com.smartinventory.common.SqlSupport
import org.springframework.jdbc.core.simple.JdbcClient
import org.springframework.stereotype.Component
import org.springframework.transaction.annotation.Transactional
import java.sql.ResultSet
import java.time.LocalDate
import java.time.OffsetDateTime

/**
 * Đọc đợt kiểm kê (chỉ đọc, không ghi gì). Ghi chú của từng lần đếm không có cột riêng nên lấy từ audit `STOCKTAKE_COUNT`
 * (khớp theo `request_id`), bằng MỘT truy vấn cho cả trang. `audit_log` chưa có index theo đối tượng (không V4), nên truy vấn này quét
 * bảng audit một lần mỗi trang; giới hạn ghi ở docs/04 mục 24.
 */
@Component
class StocktakeReader(private val jdbc: JdbcClient) {

    private class Head(
        val id: Long, val status: String, val reason: String?, val locationId: Long, val locationCode: String,
        val createdAt: OffsetDateTime, val createdBy: UserRef,
    )

    private class RawLine(
        val id: Long, val sku: StocktakeSkuRef, val lot: StocktakeLotRef, val system: Long?, val counted: Long?, val countedAt: String?,
        val countedBy: UserRef?, val countCount: Int, val currentQty: Long, val lastHistoryId: Long?,
    )

    private class RawCount(
        val id: Long, val lineId: Long, val stocktakeId: Long, val sku: StocktakeSkuRef, val lot: StocktakeLotRef, val counted: Long, val system: Long,
        val countedAt: String, val countedBy: UserRef, val source: String, val superseded: Boolean,
    )

    @Transactional(readOnly = true)
    fun exists(id: Long): Boolean =
        jdbc.sql("SELECT 1 FROM documents WHERE id = :id AND doc_type = 'STOCKTAKE'").param("id", id).query { _, _ -> 1 }.optional().isPresent

    /** Chi tiết đợt; null nếu không có phiếu kiểm kê với id này. */
    @Transactional(readOnly = true)
    fun view(id: Long, q: StocktakeViewQuery): StocktakeView? {
        val head = head(id) ?: return null

        val summary = jdbc.sql(
            "SELECT count(*) AS n, count(counted_qty) AS counted, " +
                "count(*) FILTER (WHERE counted_qty IS NOT NULL AND counted_qty <> system_qty) AS var_n FROM stocktake_lines WHERE document_id = :doc",
        ).param("doc", id).query { rs, _ ->
            val n = rs.getLong("n")
            val c = rs.getLong("counted")
            StocktakeSummary(n, c, n - c, rs.getLong("var_n"))
        }.single()

        val where = StringBuilder("l.document_id = :doc")
        val params = LinkedHashMap<String, Any>()
        params["doc"] = id
        when (q.counted) {
            true -> where.append(" AND l.counted_qty IS NOT NULL")
            false -> where.append(" AND l.counted_qty IS NULL")
            null -> Unit
        }
        q.skuId?.let { where.append(" AND l.sku_id = :skuId"); params["skuId"] = it }
        when (q.hasVariance) {
            true -> where.append(" AND l.counted_qty IS NOT NULL AND l.counted_qty <> l.system_qty")
            false -> where.append(" AND l.counted_qty IS NOT NULL AND l.counted_qty = l.system_qty")
            null -> Unit
        }
        val total = SqlSupport.bind(jdbc.sql("SELECT count(*) FROM stocktake_lines l WHERE $where"), params).query { rs, _ -> rs.getLong(1) }.single()
        val raw = SqlSupport.bind(
            jdbc.sql(
                "SELECT l.id, l.sku_id, s.code AS sku_code, s.name AS sku_name, s.base_unit, l.lot_id, lt.lot_code, lt.expiry_date, " +
                    "l.system_qty, l.counted_qty, l.counted_at, l.counted_by, cu.full_name AS counted_by_name, coalesce(b.quantity, 0) AS current_qty, " +
                    "(SELECT count(*) FROM stocktake_count_history h WHERE h.line_id = l.id) AS count_count, " +
                    "(SELECT max(h.id) FROM stocktake_count_history h WHERE h.line_id = l.id) AS last_hid " +
                    "FROM stocktake_lines l JOIN skus s ON s.id = l.sku_id JOIN lots lt ON lt.id = l.lot_id " +
                    "LEFT JOIN app_users cu ON cu.id = l.counted_by LEFT JOIN stock_balances b ON b.lot_id = l.lot_id AND b.location_id = :loc " +
                    "WHERE $where ORDER BY s.code, lt.expiry_date NULLS LAST, l.lot_id LIMIT :limit OFFSET :offset",
            ),
            params + mapOf("loc" to head.locationId, "limit" to q.size, "offset" to q.page.toLong() * q.size),
        ).query { rs, _ ->
            val countedBy = rs.getObject("counted_by") as Long?
            RawLine(
                rs.getLong("id"), skuRef(rs), lotRef(rs),
                rs.getObject("system_qty") as Long?, rs.getObject("counted_qty") as Long?,
                rs.getObject("counted_at", OffsetDateTime::class.java)?.toString(),
                countedBy?.let { UserRef(it, rs.getString("counted_by_name")) },
                rs.getInt("count_count"), rs.getLong("current_qty"), rs.getObject("last_hid") as Long?,
            )
        }.list()
        val notes = notesOf(raw.mapNotNull { it.lastHistoryId })
        val lines = raw.map { r ->
            val c = r.counted
            val s = r.system
            StocktakeLineView(
                r.id, r.sku, r.lot, s, c,
                if (c != null && s != null) StocktakeRules.variance(c, s) else null,
                if (c != null && s != null) StocktakeRules.variancePercent(c, s) else null,
                r.countedAt, r.countedBy, r.lastHistoryId?.let { notes[it] }, r.countCount, r.currentQty,
            )
        }

        var unlisted: List<UnlistedLotView> = emptyList()
        var unlistedTotal = 0L
        if (head.status == "DRAFT") {
            val cond =
                "FROM stock_balances b JOIN lots lt ON lt.id = b.lot_id JOIN skus s ON s.id = lt.sku_id " +
                    "WHERE b.location_id = :loc AND b.quantity > 0 AND lt.sku_id IN (SELECT sku_id FROM stocktake_lines WHERE document_id = :doc) " +
                    "AND NOT EXISTS (SELECT 1 FROM stocktake_lines x WHERE x.document_id = :doc AND x.lot_id = b.lot_id)"
            unlistedTotal = jdbc.sql("SELECT count(*) $cond").param("loc", head.locationId).param("doc", id).query { rs, _ -> rs.getLong(1) }.single()
            unlisted = jdbc.sql(
                "SELECT lt.sku_id, s.code AS sku_code, s.name AS sku_name, s.base_unit, b.lot_id, lt.lot_code, lt.expiry_date, b.quantity $cond " +
                    "ORDER BY s.code, b.lot_id LIMIT :limit",
            ).param("loc", head.locationId).param("doc", id).param("limit", StocktakeView.UNLISTED_LIMIT)
                .query { rs, _ -> UnlistedLotView(skuRef(rs), lotRef(rs), rs.getLong("quantity")) }.list()
        }
        return StocktakeView(
            head.id, head.status, head.reason, head.locationCode, head.createdAt.toString(), head.createdBy, summary,
            PageResponse(lines, q.page, q.size, total), unlisted, unlistedTotal, StocktakeView.UNLISTED_LIMIT,
            if (head.status == "POSTED") loadApproval(id)?.first else null,
        )
    }

    /** Kết quả duyệt của đợt POSTED, đọc từ dữ liệu đã ghi (không tính lại theo tồn hiện tại); null nếu không phải đợt POSTED. */
    @Transactional(readOnly = true)
    fun approval(id: Long): StocktakeApprovalView? {
        val (info, adjustments) = loadApproval(id) ?: return null
        return StocktakeApprovalView(id, "POSTED", info, adjustments)
    }

    private class RawAdj(val sku: StocktakeSkuRef, val lot: StocktakeLotRef, val system: Long, val counted: Long, val countedAt: String)

    private fun loadApproval(id: Long): Pair<StocktakeApproval, List<StocktakeAdjustmentView>>? {
        val posted = jdbc.sql(
            "SELECT d.posted_at, d.posted_by, u.full_name FROM documents d LEFT JOIN app_users u ON u.id = d.posted_by " +
                "WHERE d.id = :id AND d.doc_type = 'STOCKTAKE' AND d.status = 'POSTED'",
        ).param("id", id).query { rs, _ ->
            Triple(rs.getObject("posted_at", OffsetDateTime::class.java).toString(), (rs.getObject("posted_by") as Long?)?.let { UserRef(it, rs.getString("full_name")) }, 0)
        }.optional().orElse(null) ?: return null

        var total = 0L
        val adj = ArrayList<RawAdj>()
        jdbc.sql(
            "SELECT l.sku_id, s.code AS sku_code, s.name AS sku_name, s.base_unit, l.lot_id, lt.lot_code, lt.expiry_date, " +
                "l.system_qty, l.counted_qty, l.counted_at FROM stocktake_lines l JOIN skus s ON s.id = l.sku_id JOIN lots lt ON lt.id = l.lot_id " +
                "WHERE l.document_id = :doc ORDER BY s.code, lt.expiry_date NULLS LAST, l.lot_id",
        ).param("doc", id).query { rs, _ ->
            total++
            val c = rs.getObject("counted_qty") as Long?
            val sy = rs.getObject("system_qty") as Long?
            if (c != null && sy != null && c != sy) {
                adj.add(RawAdj(skuRef(rs), lotRef(rs), sy, c, rs.getObject("counted_at", OffsetDateTime::class.java).toString()))
            }
            0
        }.list()

        var reason: String? = null
        val pre = HashMap<Long, Long>()
        jdbc.sql(
            "SELECT a.detail ->> 'reason' AS reason, CAST(e ->> 'lotId' AS bigint) AS lot_id, CAST(e ->> 'preQty' AS bigint) AS pre " +
                "FROM audit_log a LEFT JOIN LATERAL jsonb_array_elements(coalesce(a.detail -> 'adjustments', CAST('[]' AS jsonb))) e ON true " +
                "WHERE a.action = :action AND a.entity_type = 'document' AND a.entity_id = :doc AND a.detail ->> 'type' = 'STOCKTAKE' " +
                "AND a.id = (SELECT min(x.id) FROM audit_log x WHERE x.action = :action AND x.entity_type = 'document' AND x.entity_id = :doc AND x.detail ->> 'type' = 'STOCKTAKE')",
        ).param("action", DocumentAudit.APPROVE).param("doc", id).query { rs, _ ->
            reason = rs.getString("reason")
            val lot = rs.getObject("lot_id") as Long?
            val p = rs.getObject("pre") as Long?
            if (lot != null && p != null) pre[lot] = p
            0
        }.list()

        val views = adj.map {
            val p = pre[it.lot.id]
            StocktakeAdjustmentView(it.sku, it.lot, it.system, it.counted, it.counted - it.system, it.countedAt, p, p?.let { v -> v - it.system })
        }
        val bySku = views.groupBy { it.sku.id }.values.map { g ->
            val ups = g.filter { it.delta > 0 }
            val downs = g.filter { it.delta < 0 }
            StocktakeSkuTotals(g.first().sku, g.size.toLong(), ups.size.toLong(), downs.size.toLong(), ups.sumOf { it.delta }, downs.sumOf { -it.delta })
        }.sortedBy { it.sku.code }
        val summary = StocktakeApprovalSummary(
            total, views.size.toLong(), total - views.size, views.count { it.delta > 0 }.toLong(), views.count { it.delta < 0 }.toLong(),
        )
        return Pair(StocktakeApproval(posted.first, posted.second, reason, summary, bySku), views)
    }

    /** Một lần đếm theo id lịch sử (bản chụp). */
    @Transactional(readOnly = true)
    fun count(historyId: Long): StocktakeCountView? =
        countViews("h.id = :hid", mapOf("hid" to historyId), 1, 0).firstOrNull()

    /** Lịch sử đếm của đợt (mới nhất trước); null nếu không có phiếu kiểm kê với id này. */
    @Transactional(readOnly = true)
    fun history(id: Long, q: StocktakeHistoryQuery): PageResponse<StocktakeCountView>? {
        if (!exists(id)) return null
        val where = StringBuilder("h.document_id = :doc")
        val params = LinkedHashMap<String, Any>()
        params["doc"] = id
        q.lotId?.let { where.append(" AND h.lot_id = :lot"); params["lot"] = it }
        val total = SqlSupport.bind(jdbc.sql("SELECT count(*) FROM stocktake_count_history h WHERE $where"), params).query { rs, _ -> rs.getLong(1) }.single()
        return PageResponse(countViews(where.toString(), params, q.size, q.page.toLong() * q.size), q.page, q.size, total)
    }

    private fun countViews(where: String, params: Map<String, Any>, limit: Int, offset: Long): List<StocktakeCountView> {
        val raw = SqlSupport.bind(
            jdbc.sql(
                "SELECT h.id, h.line_id, h.document_id, h.sku_id, s.code AS sku_code, s.name AS sku_name, s.base_unit, h.lot_id, lt.lot_code, lt.expiry_date, " +
                    "h.counted_qty, h.system_qty, h.counted_at, h.counted_by, u.full_name AS counted_by_name, h.source, " +
                    "EXISTS (SELECT 1 FROM stocktake_count_history n WHERE n.line_id = h.line_id AND n.id > h.id) AS superseded " +
                    "FROM stocktake_count_history h JOIN skus s ON s.id = h.sku_id JOIN lots lt ON lt.id = h.lot_id JOIN app_users u ON u.id = h.counted_by " +
                    "WHERE $where ORDER BY h.id DESC LIMIT :limit OFFSET :offset",
            ),
            params + mapOf("limit" to limit, "offset" to offset),
        ).query { rs, _ ->
            RawCount(
                rs.getLong("id"), rs.getLong("line_id"), rs.getLong("document_id"), skuRef(rs), lotRef(rs),
                rs.getLong("counted_qty"), rs.getLong("system_qty"), rs.getObject("counted_at", OffsetDateTime::class.java).toString(),
                UserRef(rs.getLong("counted_by"), rs.getString("counted_by_name")), rs.getString("source"), rs.getBoolean("superseded"),
            )
        }.list()
        val notes = notesOf(raw.map { it.id })
        return raw.map {
            StocktakeCountView(
                it.id, it.lineId, it.stocktakeId, it.sku, it.lot, it.counted, it.system,
                StocktakeRules.variance(it.counted, it.system), StocktakeRules.variancePercent(it.counted, it.system),
                it.countedAt, it.countedBy, notes[it.id], it.source, it.superseded,
            )
        }
    }

    /** Ghi chú của từng lần đếm (theo id lịch sử), lấy từ audit `STOCKTAKE_COUNT` cùng `request_id`. Lần đếm không gửi note: không có khóa. */
    private fun notesOf(historyIds: List<Long>): Map<Long, String> {
        if (historyIds.isEmpty()) return emptyMap()
        val out = HashMap<Long, String>()
        jdbc.sql(
            "SELECT h.id, a.detail ->> 'note' AS note FROM stocktake_count_history h " +
                "JOIN audit_log a ON a.action = :action AND a.entity_type = 'document' AND a.entity_id = h.document_id " +
                "AND a.detail ->> 'request_id' = CAST(h.request_id AS text) WHERE h.id IN (:ids)",
        ).param("action", StocktakeAudit.COUNT).param("ids", historyIds).query { rs, _ ->
            val n = rs.getString("note")
            if (n != null) out[rs.getLong("id")] = n
            0
        }.list()
        return out
    }

    private fun head(id: Long): Head? =
        jdbc.sql(
            "SELECT d.id, d.status, d.reason, d.location_id, l.code AS location_code, d.created_at, d.created_by, cu.full_name AS created_by_name " +
                "FROM documents d JOIN locations l ON l.id = d.location_id JOIN app_users cu ON cu.id = d.created_by " +
                "WHERE d.id = :id AND d.doc_type = 'STOCKTAKE'",
        ).param("id", id).query { rs, _ ->
            Head(
                rs.getLong("id"), rs.getString("status"), rs.getString("reason"), rs.getLong("location_id"), rs.getString("location_code"),
                rs.getObject("created_at", OffsetDateTime::class.java), UserRef(rs.getLong("created_by"), rs.getString("created_by_name")),
            )
        }.optional().orElse(null)

    private fun skuRef(rs: ResultSet) = StocktakeSkuRef(rs.getLong("sku_id"), rs.getString("sku_code"), rs.getString("sku_name"), rs.getString("base_unit"))
    private fun lotRef(rs: ResultSet) =
        StocktakeLotRef(rs.getLong("lot_id"), rs.getString("lot_code"), rs.getObject("expiry_date", LocalDate::class.java)?.toString())
}
