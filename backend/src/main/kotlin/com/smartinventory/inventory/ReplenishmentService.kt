package com.smartinventory.inventory

import com.smartinventory.common.PageResponse
import com.smartinventory.common.SqlSupport
import com.smartinventory.common.intOrNull
import com.smartinventory.common.longOrNull
import com.smartinventory.error.ApiException
import com.smartinventory.error.Problems
import org.springframework.beans.factory.annotation.Value
import org.springframework.http.HttpStatus
import org.springframework.jdbc.core.simple.JdbcClient
import org.springframework.stereotype.Component
import org.springframework.transaction.annotation.Isolation
import org.springframework.transaction.annotation.Transactional
import java.math.BigDecimal
import java.math.RoundingMode
import java.sql.ResultSet
import java.time.LocalDate
import java.time.OffsetDateTime

/** Thông tin SKU đã tính xong, dùng cho API gợi ý và cho cảnh báo `EXPIRY_RISK`, `REORDER`. */
class SkuComputation(
    val sku: SuggestionSku,
    val warnDays: Int,
    val params: ReplenishmentEngine.Params,
    val onOrderQty: Long,
    val shortageQty: Long,
    val result: ReplenishmentEngine.Result,
)

/**
 * Gợi ý nhập (3.5.2, chỉ đọc). Số truy vấn cố định (không N+1), chạy trong một giao dịch REPEATABLE READ để số dư, sổ cái và phiếu
 * cùng một ảnh chụp. Lịch sử đã hiệu chỉnh = phiếu `POSTED` và không phải `REVERSAL` (phiếu gốc bị đảo mang trạng thái `REVERSED`),
 * áp dụng cho MỌI mốc thời gian nên cặp phiếu nằm hai phía cửa sổ W vẫn bị bỏ cả hai. Sổ cái và số dư không bị thay đổi.
 */
@Component
class ReplenishmentService(
    private val jdbc: JdbcClient,
    private val inventory: InventoryQueryService,
    @Value("\${smartinventory.replenishment.window-days:28}") private val windowDays: Int,
) {
    init {
        require(windowDays >= 1) { "smartinventory.replenishment.window-days phải >= 1" }
    }

    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    fun list(q: ReplenishmentQuery): PageResponse<Suggestion> {
        val today = inventory.today()
        val w = arrayListOf("s.is_active")
        val p = LinkedHashMap<String, Any>()
        q.supplierId?.let { w.add("s.supplier_id = :supplierId"); p["supplierId"] = it }
        q.category?.let { w.add("lower(s.category) = lower(:category)"); p["category"] = it }
        q.q?.let {
            w.add("(s.code ILIKE :q ESCAPE '\\' OR s.name ILIKE :q ESCAPE '\\')")
            p["q"] = "%" + SqlSupport.escapeLike(it) + "%"
        }
        val all = load(today, w.joinToString(" AND "), p)
            .filter { q.needsOrder == null || it.result.needsOrder == q.needsOrder }
            .sortedWith(
                compareByDescending<SkuComputation> { it.result.needsOrder }
                    .thenBy(nullsLast<BigDecimal>()) { it.result.daysOfCover }
                    .thenBy { it.sku.code }
                    .thenBy { it.sku.id },
            )
        val from = minOf(q.page.toLong() * q.size, all.size.toLong()).toInt()
        val to = minOf(from + q.size, all.size)
        return PageResponse(all.subList(from, to).map { view(it, today) }, q.page, q.size, all.size.toLong())
    }

    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    fun detail(skuId: Long): SuggestionDetail {
        val today = inventory.today()
        val c = load(today, "s.id = :skuId", mapOf("skuId" to skuId)).firstOrNull() ?: throw Problems.notFound("SKU")
        if (!c.sku.active) {
            throw ApiException(HttpStatus.UNPROCESSABLE_CONTENT, "SKU_INACTIVE", "SKU đã bị vô hiệu", "Không gợi ý nhập cho SKU đã bị vô hiệu.")
        }
        val lots = c.result.lots.map {
            SuggestionLot(
                AlertLot(it.lot.id, it.lot.code), it.lot.expiry?.toString(), it.lot.qty, it.daysToUse,
                round3(it.usedQty), it.wasteRiskQty?.let(::round3), round3(it.usableAfter),
            )
        }
        val days = c.result.days.map { SuggestionDay(it.date.toString(), it.consumedQty, it.status.name) }
        return SuggestionDetail(view(c, today), lots, days)
    }

    /** Cho cảnh báo: mọi SKU (kể cả vô hiệu, vì cảnh báo hạn vẫn áp dụng), lọc theo SKU hoặc nhóm. */
    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    fun computeFor(today: LocalDate, skuId: Long?, category: String?): List<SkuComputation> {
        val w = arrayListOf("TRUE")
        val p = LinkedHashMap<String, Any>()
        skuId?.let { w.add("s.id = :skuId"); p["skuId"] = it }
        category?.let { w.add("lower(s.category) = lower(:category)"); p["category"] = it }
        return load(today, w.joinToString(" AND "), p)
    }

    // ------------------------------------------------------------ nạp dữ liệu

    private class SkuRow(val sku: SuggestionSku, val warnDays: Int, val params: ReplenishmentEngine.Params)

    private fun load(today: LocalDate, where: String, params: Map<String, Any>): List<SkuComputation> {
        val skus = SqlSupport.bind(
            jdbc.sql(
                "SELECT s.id, s.code, s.name, s.category, s.base_unit, s.is_active, s.supplier_id, s.expiry_warn_days, s.min_stock, " +
                    "coalesce(s.lead_time_days, sp.lead_time_days) AS lead_days, s.review_days, s.safety_days, s.shelf_life_days, " +
                    "s.manual_daily_usage, s.order_pack_qty, s.moq_qty " +
                    "FROM skus s LEFT JOIN suppliers sp ON sp.id = s.supplier_id WHERE $where ORDER BY s.id",
            ),
            params,
        ).query { rs, _ -> skuRow(rs) }.list()
        if (skus.isEmpty()) return emptyList()

        val start = today.minusDays(windowDays.toLong()).atStartOfDay(ExpiryRules.ZONE).toOffsetDateTime()
        val end = today.atStartOfDay(ExpiryRules.ZONE).toOffsetDateTime()
        val p = mapOf<String, Any>(
            "ids" to skus.map { it.sku.id }, "start" to start, "end" to end, "today" to today,
            "from" to today.minusDays(windowDays.toLong()), "to" to today.minusDays(1),
        )
        fun <T : Any> rows(sql: String, map: (ResultSet) -> T): List<T> = SqlSupport.bind(jdbc.sql(sql), p).query { rs, _ -> map(rs) }.list()

        val lots = rows(
            "SELECT b.sku_id, l.id, l.lot_code, l.expiry_date, l.created_at, CAST(sum(b.quantity) AS bigint) AS qty " +
                "FROM stock_balances b JOIN lots l ON l.id = b.lot_id WHERE b.sku_id IN (:ids) AND b.quantity > 0 " +
                "GROUP BY b.sku_id, l.id",
        ) { rs ->
            rs.getLong("sku_id") to ReplenishmentEngine.Lot(
                rs.getLong("id"), rs.getString("lot_code"), rs.getObject("expiry_date", LocalDate::class.java),
                rs.getObject("created_at", OffsetDateTime::class.java), rs.getLong("qty"),
            )
        }.groupBy({ it.first }, { it.second })

        val opening = rows(
            "SELECT m.sku_id, m.lot_id, l.expiry_date, CAST(sum(m.qty_delta) AS bigint) AS qty $CORRECTED " +
                "AND m.occurred_at < :start GROUP BY m.sku_id, m.lot_id, l.expiry_date HAVING sum(m.qty_delta) <> 0",
        ) { rs ->
            rs.getLong("sku_id") to ReplenishmentEngine.Opening(
                rs.getLong("lot_id"), rs.getObject("expiry_date", LocalDate::class.java), rs.getLong("qty"),
            )
        }.groupBy({ it.first }, { it.second })

        val entries = rows(
            "SELECT m.sku_id, m.lot_id, l.expiry_date, $LOCAL_DAY AS day, m.qty_delta $CORRECTED " +
                "AND m.occurred_at >= :start AND m.occurred_at < :end ORDER BY m.sku_id, m.occurred_at, m.id",
        ) { rs ->
            rs.getLong("sku_id") to ReplenishmentEngine.Entry(
                rs.getLong("lot_id"), rs.getObject("expiry_date", LocalDate::class.java),
                rs.getObject("day", LocalDate::class.java), rs.getLong("qty_delta"),
            )
        }.groupBy({ it.first }, { it.second })

        val firstReceipt = rows(
            "SELECT m.sku_id, min($LOCAL_DAY) AS day $CORRECTED AND d.doc_type IN ('OPENING', 'RECEIPT') GROUP BY m.sku_id",
        ) { rs -> rs.getLong("sku_id") to rs.getObject("day", LocalDate::class.java) }.toMap()

        val consumption = rows(
            "SELECT sku_id, usage_date, CAST(sum(qty) AS bigint) AS qty FROM v_daily_consumption " +
                "WHERE sku_id IN (:ids) AND usage_date >= :from AND usage_date <= :to GROUP BY sku_id, usage_date",
        ) { rs -> Triple(rs.getLong("sku_id"), rs.getObject("usage_date", LocalDate::class.java), rs.getLong("qty")) }
            .groupBy({ it.first }, { it.second to it.third })

        val shortage = rows(
            "SELECT m.sku_id, CAST(-sum(m.qty_delta) AS bigint) AS qty $CORRECTED AND d.doc_type = 'STOCKTAKE' AND m.qty_delta < 0 " +
                "AND m.occurred_at >= :start AND m.occurred_at < :end GROUP BY m.sku_id",
        ) { rs -> rs.getLong("sku_id") to rs.getLong("qty") }.toMap()

        val orders = rows(
            "SELECT sku_id, CAST(sum(greatest(ordered_qty - received_qty, 0)) AS bigint) AS qty, " +
                "bool_or(expected_date < :today AND ordered_qty > received_qty) AS overdue " +
                "FROM expected_orders WHERE status = 'OPEN' AND sku_id IN (:ids) GROUP BY sku_id",
        ) { rs -> rs.getLong("sku_id") to (rs.getLong("qty") to rs.getBoolean("overdue")) }.toMap()

        return skus.map { row ->
            val id = row.sku.id
            val short = shortage[id] ?: 0L
            val order = orders[id]
            val result = ReplenishmentEngine.compute(
                ReplenishmentEngine.Input(
                    today, windowDays, row.params, lots[id].orEmpty(), opening[id].orEmpty(), entries[id].orEmpty(),
                    firstReceipt[id], consumption[id].orEmpty().toMap(), short, order?.first ?: 0L, order?.second ?: false,
                ),
            )
            SkuComputation(row.sku, row.warnDays, row.params, order?.first ?: 0L, short, result)
        }
    }

    private fun skuRow(rs: ResultSet) = SkuRow(
        SuggestionSku(
            rs.getLong("id"), rs.getString("code"), rs.getString("name"), rs.getString("category"),
            rs.getString("base_unit"), rs.getBoolean("is_active"), rs.longOrNull("supplier_id"),
        ),
        rs.getInt("expiry_warn_days"),
        ReplenishmentEngine.Params(
            rs.getLong("min_stock"), rs.intOrNull("lead_days"), rs.getInt("review_days"), rs.getInt("safety_days"),
            rs.intOrNull("shelf_life_days"), rs.getBigDecimal("manual_daily_usage"),
            rs.longOrNull("order_pack_qty"), rs.longOrNull("moq_qty"),
        ),
    )

    private fun view(c: SkuComputation, today: LocalDate): Suggestion {
        val r = c.result
        val p = c.params
        fun count(vararg statuses: ReplenishmentEngine.DayStatus) = r.days.count { it.status in statuses }
        return Suggestion(
            c.sku, today.toString(), windowDays, r.validDays,
            ExcludedDays(
                count(ReplenishmentEngine.DayStatus.BEFORE_FIRST_RECEIPT), count(ReplenishmentEngine.DayStatus.NO_STOCK),
                count(ReplenishmentEngine.DayStatus.DEPLETED_EXCLUDED),
            ),
            r.consumedQty, r.dailyUsage?.let(::round3), r.usageSource, r.confidence,
            p.leadTimeDays, p.reviewDays, p.safetyDays, p.minStock, p.shelfLifeDays, p.orderPackQty, p.moqQty,
            r.availableQty, round3(r.usableQty), c.onOrderQty,
            r.safetyStock?.let(::round3), r.reorderPoint?.let(::round3), round3(r.inventoryPosition),
            r.needsOrder, r.rawOrderQty?.let(::round3), r.suggestedQty, r.maxOrderQty?.let(::round3),
            r.daysOfCover?.let(::round3), r.negativeHistoryDays, c.shortageQty,
            r.shortageRatio?.setScale(4, RoundingMode.HALF_UP), r.warnings,
        )
    }

    private fun round3(v: BigDecimal): BigDecimal = v.setScale(3, RoundingMode.HALF_UP)

    private companion object {
        /** Lịch sử đã hiệu chỉnh: bỏ cả phiếu gốc đã đảo (status REVERSED) và phiếu đảo (doc_type REVERSAL). */
        private const val CORRECTED =
            "FROM stock_movements m JOIN documents d ON d.id = m.document_id JOIN lots l ON l.id = m.lot_id " +
                "WHERE d.status = 'POSTED' AND d.doc_type <> 'REVERSAL' AND m.sku_id IN (:ids)"

        /** Cùng cách lấy ngày với `v_daily_consumption`. */
        private const val LOCAL_DAY = "CAST(m.occurred_at AT TIME ZONE 'Asia/Ho_Chi_Minh' AS date)"
    }
}
