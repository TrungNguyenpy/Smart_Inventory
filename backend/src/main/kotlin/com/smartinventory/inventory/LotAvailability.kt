package com.smartinventory.inventory

import org.springframework.jdbc.core.simple.JdbcClient
import org.springframework.stereotype.Component
import org.springframework.transaction.annotation.Propagation
import org.springframework.transaction.annotation.Transactional
import java.time.Instant
import java.time.LocalDate
import java.time.OffsetDateTime

/** Giới hạn giảm tồn của một lô tại thời điểm nghiệp vụ. [atTime] <= [now]. Không chứa thông tin hạn dùng. */
class LotCap(val lotId: Long, val skuId: Long, val atTime: Long, val now: Long)

/** Thông tin lô (không có giá nhập). */
class LotMeta(val id: Long, val skuId: Long, val lotCode: String, val expiryDate: LocalDate?, val createdAt: Instant)

/**
 * Tồn lịch sử theo lô, tính bằng MỘT câu SQL window (công thức ở [HistoricalStock]). Phải gọi SAU KHI đã khóa SKU trong cùng transaction,
 * để không có phiếu nào khác chèn biến động vào giữa lúc tính và lúc ghi. Tách khỏi mọi điều kiện hạn dùng để WASTE (3.3.3) dùng lại.
 */
@Component
class LotAvailability(private val jdbc: JdbcClient) {

    @Transactional(propagation = Propagation.MANDATORY)
    fun caps(skuIds: Collection<Long>, locationId: Long, at: OffsetDateTime): List<LotCap> {
        if (skuIds.isEmpty()) return emptyList()
        return jdbc.sql(CAPS_SQL).param("skus", skuIds).param("loc", locationId).param("t", at)
            .query { rs, _ -> LotCap(rs.getLong("lot_id"), rs.getLong("sku_id"), rs.getLong("cap"), rs.getLong("cur")) }.list()
    }

    @Transactional(propagation = Propagation.MANDATORY)
    fun lots(lotIds: Collection<Long>): Map<Long, LotMeta> {
        if (lotIds.isEmpty()) return emptyMap()
        return jdbc.sql("SELECT id, sku_id, lot_code, expiry_date, created_at FROM lots WHERE id IN (:ids)").param("ids", lotIds)
            .query { rs, _ ->
                LotMeta(
                    rs.getLong("id"), rs.getLong("sku_id"), rs.getString("lot_code"), rs.getObject("expiry_date", LocalDate::class.java),
                    rs.getObject("created_at", OffsetDateTime::class.java).toInstant(),
                )
            }.list().associateBy { it.id }
    }

    companion object {
        /**
         * Thứ tự biến động (occurred_at, id); `occurred_at <= :t` tính là đã xảy ra tại :t. cap = max(0, min(tồn tại t, tồn chạy sau t, tồn hiện tại)).
         * Tham số: :skus (danh sách SKU), :loc (location), :t (thời điểm nghiệp vụ).
         */
        const val CAPS_SQL: String =
            "SELECT lot_id, sku_id, cur, GREATEST(0, LEAST(at_t, COALESCE(min_after, at_t), cur)) AS cap FROM (" +
                "SELECT lot_id, sku_id, " +
                "COALESCE(sum(qty_delta) FILTER (WHERE occurred_at <= :t), 0) AS at_t, " +
                "min(running) FILTER (WHERE occurred_at > :t) AS min_after, " +
                "sum(qty_delta) AS cur " +
                "FROM (SELECT lot_id, sku_id, occurred_at, qty_delta, " +
                "sum(qty_delta) OVER (PARTITION BY lot_id ORDER BY occurred_at, id ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW) AS running " +
                "FROM stock_movements WHERE sku_id IN (:skus) AND location_id = :loc) m " +
                "GROUP BY lot_id, sku_id) x"
    }
}
