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

class ResolvedIssueLine(val line: IssueLine, val sku: SkuRow, val unitCode: String, val factor: Long, val baseQty: Long)

class ResolvedIssue(
    val lines: List<ResolvedIssueLine>,
    val occurredAt: OffsetDateTime,
    val eventDate: LocalDate,
    /** SKU -> id đơn vị gốc (factor 1), dùng khi dòng tách không biểu diễn chính xác bằng đơn vị đã nhập. */
    val baseUnits: Map<Long, Pair<Long, String>>,
)

/** Một dòng phiếu sẽ được ghi (sau khi tách theo lô). */
class OutLine(
    val index: Int,
    val skuId: Long,
    val lotId: Long,
    val unitId: Long,
    val unitCode: String,
    val enteredQty: BigDecimal,
    val factor: Long,
    val baseQty: Long,
    val overrideReason: String?,
    val fefoFirstLotId: Long?,
)

/** Lô ứng viên của một SKU tại thời điểm nghiệp vụ (không có giá nhập). */
class Candidate(val meta: LotMeta, val atTime: Long, val now: Long, val expired: Boolean)

/** Kết quả tính toán dùng chung cho preview và ghi sổ. [result] chưa ném lỗi để preview có thể trả về cả trường hợp thiếu hàng. */
class IssuePlan(val resolved: ResolvedIssue, val candidates: List<Candidate>, val result: AllocationResult)

/**
 * Chuẩn bị phiếu xuất: kiểm tra SKU, đơn vị, lô chỉ định; tính tồn lịch sử; phân bổ FEFO. Dùng chung cho preview (không khóa) và ghi sổ
 * (đã khóa SKU). Với ghi sổ, phải tính lại ở đây SAU khi giữ khóa: kết quả của preview chỉ để tham khảo.
 */
@Component
class OutboundSupport(private val jdbc: JdbcClient, private val availability: LotAvailability) {

    @Transactional(propagation = Propagation.MANDATORY)
    fun locationId(): Long = jdbc.sql("SELECT id FROM locations WHERE code = 'MAIN'").query { rs, _ -> rs.getLong(1) }.single()

    /**
     * Thứ tự lỗi: 422 VALIDATION_FAILED (SKU/đơn vị/lô không có hoặc không khớp, quy đổi không nguyên) -> 422 LOT_EXPIRED (lô chỉ định đã hết hạn).
     * SKU bị vô hiệu VẪN được xuất phần tồn còn lại (quyết định đã chốt).
     *
     * [allowExpiredLots] dành riêng cho hủy hàng (WASTE, 3.3.3a): lô hết hạn vẫn được chỉ định và vẫn nằm trong tồn đưa vào bộ phân bổ
     * (hàng hết hạn chỉ được hủy). Mặc định false nên xuất kho (ISSUE) giữ nguyên hành vi đã nghiệm thu.
     */
    @Transactional(propagation = Propagation.MANDATORY)
    fun plan(cmd: IssueCommand, occurredAt: OffsetDateTime, lockSkus: Boolean, allowExpiredLots: Boolean = false): IssuePlan {
        val skuIds = cmd.lines.map { it.skuId }.distinct().sorted()
        val skuSql = "SELECT id, code, base_unit, track_expiry, is_active, expiry_warn_days FROM skus WHERE id IN (:ids) ORDER BY id" +
            if (lockSkus) " FOR NO KEY UPDATE" else ""
        val skus = jdbc.sql(skuSql).param("ids", skuIds)
            .query { rs, _ -> SkuRow(rs.getLong("id"), rs.getString("code"), rs.getString("base_unit"), rs.getBoolean("track_expiry"), rs.getBoolean("is_active"), rs.getInt("expiry_warn_days")) }
            .list().associateBy { it.id }
        val units = jdbc.sql("SELECT id, sku_id, code, factor FROM sku_units WHERE id IN (:ids)").param("ids", cmd.lines.map { it.unitId }.distinct().sorted())
            .query { rs, _ -> UnitRow(rs.getLong("id"), rs.getLong("sku_id"), rs.getString("code"), rs.getLong("factor")) }
            .list().associateBy { it.id }
        val explicitIds = cmd.lines.mapNotNull { it.lotId }.distinct()
        val explicit = availability.lots(explicitIds)

        val eventDate = ExpiryRules.dateOf(occurredAt)
        val bad = ArrayList<FieldViolation>()
        val expired = ArrayList<FieldViolation>()
        val resolved = ArrayList<ResolvedIssueLine>(cmd.lines.size)
        for (l in cmd.lines) {
            val p = "lines[${l.index}]"
            val sku = skus[l.skuId]
            if (sku == null) { bad.add(FieldViolation("$p.skuId", "SKU không tồn tại")); continue }
            val unit = units[l.unitId]
            if (unit == null || unit.skuId != sku.id) { bad.add(FieldViolation("$p.unitId", "đơn vị không tồn tại hoặc không thuộc SKU")); continue }
            if (l.lotId != null) {
                val lot = explicit[l.lotId]
                if (lot == null || lot.skuId != sku.id) {
                    bad.add(FieldViolation("$p.lotId", "lô không tồn tại hoặc không thuộc SKU"))
                } else if (!allowExpiredLots && lot.expiryDate != null && ExpiryRules.isExpired(lot.expiryDate, eventDate)) {
                    expired.add(FieldViolation("$p.lotId", "lô đã hết hạn, không xuất được (chỉ được hủy)"))
                }
            }
            when (val q = QuantityMath.toBaseQty(l.enteredQty, unit.factor)) {
                is BaseQty.Ok -> resolved.add(ResolvedIssueLine(l, sku, unit.code, unit.factor, q.value))
                BaseQty.NotIntegral -> bad.add(FieldViolation("$p.enteredQty", "quy đổi ra số lẻ của đơn vị gốc ${sku.baseUnit}, không làm tròn"))
                BaseQty.OutOfRange -> bad.add(FieldViolation("$p.enteredQty", "số lượng quy đổi vượt phạm vi cho phép"))
            }
        }
        if (bad.isNotEmpty()) throw Problems.validation(bad)
        if (expired.isNotEmpty()) {
            throw ApiException(HttpStatus.UNPROCESSABLE_CONTENT, "LOT_EXPIRED", "Lô đã hết hạn", "Không xuất lô đã hết hạn (hàng hết hạn chỉ được hủy).", expired)
        }
        try {
            resolved.groupBy { it.sku.id }.values.forEach { g -> g.fold(0L) { acc, r -> Math.addExact(acc, r.baseQty) } }
        } catch (e: ArithmeticException) {
            throw Problems.validation(listOf(FieldViolation("lines", "tổng số lượng của một SKU vượt phạm vi cho phép")))
        }

        val baseUnits = jdbc.sql("SELECT id, sku_id, code FROM sku_units WHERE sku_id IN (:ids) AND factor = 1").param("ids", skuIds)
            .query { rs, _ -> Triple(rs.getLong("sku_id"), rs.getLong("id"), rs.getString("code")) }.list()
            .associate { it.first to Pair(it.second, it.third) }
        val out = ResolvedIssue(resolved, occurredAt, eventDate, baseUnits)

        val caps = availability.caps(skuIds, locationId(), occurredAt)
        val capByLot = caps.associateBy { it.lotId }
        val meta = availability.lots(caps.map { it.lotId } + explicitIds)
        val candidates = ArrayList<Candidate>()
        val stocks = ArrayList<StockLot>()
        for (m in meta.values) {
            val c = capByLot[m.id]
            val atTime = c?.atTime ?: 0L
            val now = c?.now ?: 0L
            val isExpired = m.expiryDate != null && ExpiryRules.isExpired(m.expiryDate, eventDate)
            if (now > 0L || atTime > 0L) candidates.add(Candidate(m, atTime, now, isExpired))
            // Lô hết hạn tại ngày nghiệp vụ không được xuất (điều kiện hạn nằm ở đây, tách khỏi toán tồn lịch sử).
            if (!isExpired || allowExpiredLots) stocks.add(StockLot(m.id, m.skuId, m.expiryDate, m.createdAt, atTime, now))
        }
        val demands = resolved.map { Demand(it.line.index, it.sku.id, it.baseQty, it.line.lotId) }
        return IssuePlan(out, candidates.sortedWith(compareBy({ it.meta.skuId }, { it.meta.id })), ReductionAllocator.allocate(demands, stocks))
    }

    /** Chuyển các phần phân bổ thành dòng phiếu (tách dòng theo D10). Thứ tự: theo dòng yêu cầu rồi theo thứ tự phân bổ. */
    fun expand(plan: IssuePlan, pieces: List<Piece>): List<OutLine> {
        val byIndex = plan.resolved.lines.associateBy { it.line.index }
        return pieces.map { p ->
            val rl = byIndex.getValue(p.index)
            val q = SplitLines.qtyFor(p.baseQty, rl.baseQty, rl.line.enteredQty, rl.factor)
            val base = plan.resolved.baseUnits[rl.sku.id]
            val unitId = if (q.useBaseUnit) checkNotNull(base) { "SKU ${rl.sku.id} thiếu đơn vị gốc" }.first else rl.line.unitId
            val unitCode = if (q.useBaseUnit) base!!.second else rl.unitCode
            val factor = if (q.useBaseUnit) 1L else rl.factor
            OutLine(p.index, p.skuId, p.lotId, unitId, unitCode, q.enteredQty, factor, p.baseQty, if (p.override) rl.line.overrideReason else null, p.fefoFirstLotId)
        }
    }
}
