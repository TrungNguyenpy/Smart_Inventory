package com.smartinventory.inventory

import java.math.BigDecimal
import java.math.MathContext
import java.math.RoundingMode
import java.time.LocalDate
import java.time.OffsetDateTime
import java.time.temporal.ChronoUnit

/**
 * Engine gợi ý nhập (3.5.2, BA mục 4). Thuần Kotlin, không truy cập DB; mọi số lượng theo đơn vị gốc, BigDecimal DECIMAL128.
 *
 * Dữ liệu lịch sử đưa vào là LỊCH SỬ ĐÃ HIỆU CHỈNH: đã bỏ cả phiếu gốc bị đảo và phiếu REVERSAL (QĐ5, phương án B).
 * REVERSAL được coi là sửa sai dữ liệu khi tính nhu cầu tiêu thụ, KHÔNG phải cơ chế trả hàng nhà cung cấp.
 */
object ReplenishmentEngine {
    const val MIN_DAYS_FOR_HISTORY = 7
    const val MIN_DAYS_FOR_NORMAL_CONFIDENCE = 14

    class Params(
        val minStock: Long,
        val leadTimeDays: Int?,
        val reviewDays: Int,
        val safetyDays: Int,
        val shelfLifeDays: Int?,
        val manualDailyUsage: BigDecimal?,
        val orderPackQty: Long?,
        val moqQty: Long?,
    )

    /** Lô còn tồn hiện tại. */
    class Lot(val id: Long, val code: String, val expiry: LocalDate?, val createdAt: OffsetDateTime, val qty: Long)

    /** Tồn của một lô tại đầu cửa sổ (tổng mọi biến động đã hiệu chỉnh trước đó; có thể âm). */
    class Opening(val lotId: Long, val expiry: LocalDate?, val qty: Long)

    /** Một biến động đã hiệu chỉnh trong cửa sổ. Danh sách phải theo thứ tự (occurred_at, id). */
    class Entry(val lotId: Long, val expiry: LocalDate?, val day: LocalDate, val delta: Long)

    class Input(
        val today: LocalDate,
        val windowDays: Int,
        val params: Params,
        val lots: List<Lot>,
        val opening: List<Opening>,
        val entries: List<Entry>,
        val firstReceiptDay: LocalDate?,
        /** Tổng ISSUE theo ngày (từ `v_daily_consumption`). */
        val consumption: Map<LocalDate, Long>,
        val shortageQty: Long,
        val onOrderQty: Long,
        val hasOverdueOrder: Boolean,
    )

    enum class DayStatus { BEFORE_FIRST_RECEIPT, NO_STOCK, DEPLETED_EXCLUDED, DEPLETED_COUNTED, COUNTED }

    class Day(val date: LocalDate, val consumedQty: Long, val status: DayStatus)

    /** Phân bổ FEFO của một lô chưa hết hạn. `daysToUse` = k; `wasteRiskQty` null khi chưa có d hoặc d = 0. */
    class LotUse(val lot: Lot, val daysToUse: Long?, val usedQty: BigDecimal, val wasteRiskQty: BigDecimal?, val usableAfter: BigDecimal)

    class Result(
        val days: List<Day>,
        val validDays: Int,
        val consumedQty: Long,
        val dailyUsage: BigDecimal?,
        val usageSource: String,
        val confidence: String,
        val negativeHistoryDays: Int,
        val availableQty: Long,
        val lots: List<LotUse>,
        val usableQty: BigDecimal,
        val safetyStock: BigDecimal?,
        val reorderPoint: BigDecimal?,
        val inventoryPosition: BigDecimal,
        val needsOrder: Boolean,
        val rawOrderQty: BigDecimal?,
        val suggestedQty: Long?,
        val maxOrderQty: BigDecimal?,
        val daysOfCover: BigDecimal?,
        val shortageRatio: BigDecimal?,
        val warnings: List<String>,
    )

    private val MC = MathContext.DECIMAL128
    private val ZERO = BigDecimal.ZERO

    private fun big(v: Long) = BigDecimal.valueOf(v)

    /** Lô không hạn luôn còn dùng được; lô có hạn theo `ExpiryRules` (đúng ngày hạn vẫn dùng được). */
    private fun notExpired(expiry: LocalDate?, on: LocalDate): Boolean = expiry == null || !ExpiryRules.isExpired(expiry, on)

    /** Khử sai số chữ số thứ 34 của phép chia trước khi so sánh hoặc làm tròn lên. */
    private fun snap(v: BigDecimal): BigDecimal = v.setScale(6, RoundingMode.HALF_UP)

    fun compute(input: Input): Result {
        val p = input.params
        val history = reconstruct(input)
        val valid = history.days.filter { it.status == DayStatus.COUNTED || it.status == DayStatus.DEPLETED_COUNTED }
        val validDays = valid.size
        val consumed = valid.sumOf { it.consumedQty }

        val d: BigDecimal?
        val source: String
        var confidence = "NONE"
        if (validDays >= MIN_DAYS_FOR_HISTORY) {
            d = big(consumed).divide(big(validDays.toLong()), MC)
            source = "HISTORY"
            confidence = if (validDays < MIN_DAYS_FOR_NORMAL_CONFIDENCE) "LOW" else "NORMAL"
        } else if (p.manualDailyUsage != null) {
            d = p.manualDailyUsage
            source = "MANUAL"
        } else {
            d = null
            source = "NONE"
        }

        val lots = allocate(input, d)
        val available = lots.sumOf { it.lot.qty }
        val u = lots.lastOrNull()?.usableAfter ?: ZERO
        val m = big(p.minStock)
        val ss = d?.let { m.max(it.multiply(big(p.safetyDays.toLong()), MC)) }
        val lead = p.leadTimeDays
        val rop = if (d != null && ss != null && lead != null) d.multiply(big(lead.toLong()), MC).add(ss, MC) else null
        val ip = u.add(big(input.onOrderQty), MC)
        // Không tính được ROP (thiếu d hoặc L): chỉ cảnh báo khi U <= M (BA 4.6).
        val needsOrder = if (rop != null) snap(ip) <= snap(rop) && snap(rop).signum() > 0 else p.minStock > 0 && snap(u) <= m
        val qRaw = if (rop != null) {
            ZERO.max(snap(d!!.multiply(big((lead!! + p.reviewDays).toLong()), MC).add(ss!!, MC).subtract(ip, MC)))
        } else {
            null
        }
        val q = qRaw?.let { if (!needsOrder || it.signum() == 0) 0L else roundOrder(it, p.orderPackQty, p.moqQty) }
        val h = p.shelfLifeDays
        val qMax = if (rop != null && h != null) {
            ZERO.max(snap(d!!.multiply(big((lead!! + h).toLong()), MC).subtract(ip, MC)))
        } else {
            null
        }
        val cover = if (d != null && d.signum() > 0) u.divide(d, MC) else null
        val issued = input.consumption.values.sum()
        val ratio = (input.shortageQty + issued).takeIf { it > 0 }?.let { big(input.shortageQty).divide(big(it), MC) }

        val warnings = ArrayList<String>()
        if (history.negativeDays > 0) warnings.add("NEGATIVE_HISTORY")
        when (source) {
            "NONE" -> warnings.add("NO_USAGE_DATA")
            "MANUAL" -> warnings.add("MANUAL_USAGE")
            else -> if (confidence == "LOW") warnings.add("LOW_CONFIDENCE")
        }
        if (d != null && d.signum() == 0) warnings.add("NO_CONSUMPTION")
        if (lead == null) warnings.add("LEAD_TIME_MISSING")
        if (rop == null && needsOrder) warnings.add("BELOW_MIN")
        if (h == null) warnings.add("SHELF_LIFE_MISSING")
        if (q != null && qMax != null && big(q) > qMax) warnings.add("EXCEEDS_SHELF_LIFE_LIMIT")
        if (lots.any { it.wasteRiskQty != null && snap(it.wasteRiskQty).signum() > 0 }) warnings.add("EXPIRY_RISK")
        if (input.hasOverdueOrder) warnings.add("ORDER_OVERDUE")

        return Result(
            history.days, validDays, consumed, d, source, confidence, history.negativeDays, available, lots, u,
            ss, rop, ip, needsOrder, qRaw, q, qMax, cover, ratio, warnings,
        )
    }

    /** QĐ6: Q = ceil(max(Q_thô, MOQ) / pack) x pack; không có pack thì làm tròn lên đơn vị gốc. Chỉ gọi khi Q_thô > 0. */
    fun roundOrder(qRaw: BigDecimal, pack: Long?, moq: Long?): Long {
        val base = if (moq != null) qRaw.max(big(moq)) else qRaw
        return if (pack != null) {
            base.divide(big(pack), 0, RoundingMode.CEILING).multiply(big(pack)).longValueExact()
        } else {
            base.setScale(0, RoundingMode.CEILING).longValueExact()
        }
    }

    /** BA 4.3: chỉ lô còn tồn, chưa hết hạn; FEFO (hạn, created_at, id); lô không hạn xếp cuối và dùng hết. */
    private fun allocate(input: Input, d: BigDecimal?): List<LotUse> {
        val estimate = d != null && d.signum() > 0
        var u = ZERO
        return input.lots
            .filter { it.qty > 0 && notExpired(it.expiry, input.today) }
            .sortedWith(compareBy<Lot, LocalDate?>(nullsLast()) { it.expiry }.thenBy { it.createdAt.toInstant() }.thenBy { it.id })
            .map { lot ->
                val k = lot.expiry?.let { ChronoUnit.DAYS.between(input.today, it) + 1 }
                val qty = big(lot.qty)
                val used = if (!estimate || k == null) qty else qty.min(ZERO.max(d!!.multiply(big(k), MC).subtract(u, MC)))
                u = u.add(used, MC)
                LotUse(lot, k, used, if (estimate) qty.subtract(used, MC) else null, u)
            }
    }

    private class History(val days: List<Day>, val negativeDays: Int)

    /**
     * BA 4.2. Tổng chạy theo từng lô giữ nguyên giá trị âm; chỉ khi ĐÁNH GIÁ mới coi lô âm là 0 (không đặt lại tổng chạy).
     * Lô tính là khả dụng trong ngày t nếu không hạn hoặc hạn >= t.
     */
    private fun reconstruct(input: Input): History {
        val running = HashMap<Long, Long>()
        val expiry = HashMap<Long, LocalDate?>()
        input.opening.forEach { running[it.lotId] = it.qty; expiry[it.lotId] = it.expiry }
        val byDay = input.entries.groupBy { it.day }

        class Raw(val date: LocalDate, val consumed: Long, val hadStock: Boolean, val endsEmpty: Boolean)

        var negativeDays = 0
        val raws = (input.windowDays downTo 1).map { back ->
            val date = input.today.minusDays(back.toLong())
            var negative = false
            fun available(): Long {
                var sum = 0L
                for ((lot, qty) in running) {
                    if (qty < 0) negative = true
                    if (qty > 0 && notExpired(expiry[lot], date)) sum += qty
                }
                return sum
            }
            var end = available()
            var max = end
            byDay[date]?.forEach { e ->
                expiry[e.lotId] = e.expiry
                running[e.lotId] = (running[e.lotId] ?: 0L) + e.delta
                end = available()
                if (end > max) max = end
            }
            if (negative) negativeDays++
            Raw(date, input.consumption[date] ?: 0L, max > 0, end == 0L)
        }

        val first = input.firstReceiptDay
        fun started(r: Raw) = first != null && !r.date.isBefore(first)
        val normal = raws.filter { started(it) && it.hadStock && !it.endsEmpty }
        val normalSum = normal.sumOf { it.consumed }
        val days = raws.map { r ->
            val status = when {
                !started(r) -> DayStatus.BEFORE_FIRST_RECEIPT
                !r.hadStock -> DayStatus.NO_STOCK
                !r.endsEmpty -> DayStatus.COUNTED
                // Ngày cạn: giữ khi lượng xuất >= d_tạm (so bằng phép nhân để không làm tròn).
                normal.isNotEmpty() && big(r.consumed) * big(normal.size.toLong()) >= big(normalSum) -> DayStatus.DEPLETED_COUNTED
                else -> DayStatus.DEPLETED_EXCLUDED
            }
            Day(r.date, r.consumed, status)
        }
        return History(days, negativeDays)
    }
}
