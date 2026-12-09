package com.smartinventory.inventory

import java.math.BigInteger
import java.time.LocalDate
import java.time.ZoneId
import java.time.OffsetDateTime
import java.time.temporal.ChronoUnit

/** Cảnh báo/xác nhận số lượng nhập bất thường (BA mục 3.1). */
object LargeQuantity {
    /** BA: cần ít nhất 3 lần nhập trước. */
    const val MIN_HISTORY = 3

    /** Lớn hơn 3 lần trung vị. */
    const val FACTOR = 3L

    /** 2 × trung vị (số nguyên chính xác, tránh làm tròn khi số lần chẵn). */
    fun twiceMedian(values: List<Long>): Long {
        require(values.isNotEmpty()) { "Cần ít nhất một giá trị" }
        val s = values.sorted()
        val n = s.size
        return if (n % 2 == 1) s[n / 2] * 2 else s[n / 2 - 1] + s[n / 2]
    }

    /**
     * [total]: tổng số lượng đơn vị gốc của SKU trong phiếu đang nhập. [history]: tổng đơn vị gốc của mỗi phiếu RECEIPT đã ghi sổ
     * trước đó của SKU (không tính phiếu đã đảo, không tính OPENING). Cần xác nhận khi có >= 3 lần và total > 3 × trung vị.
     */
    fun requiresConfirmation(total: Long, history: List<Long>): Boolean {
        if (history.size < MIN_HISTORY) return false
        val lhs = BigInteger.valueOf(total).multiply(BigInteger.TWO)
        val rhs = BigInteger.valueOf(FACTOR).multiply(BigInteger.valueOf(twiceMedian(history)))
        return lhs > rhs
    }
}

/** Quy tắc hạn dùng theo ngày Asia/Ho_Chi_Minh (BA mục 3.6): hạn tính đến hết ngày ghi trên lô. */
object ExpiryRules {
    val ZONE: ZoneId = ZoneId.of("Asia/Ho_Chi_Minh")

    fun dateOf(at: OffsetDateTime): LocalDate = at.atZoneSameInstant(ZONE).toLocalDate()

    /** Hết hạn: ngày hạn đã qua so với ngày của sự kiện. */
    fun isExpired(expiry: LocalDate, eventDate: LocalDate): Boolean = expiry.isBefore(eventDate)

    /** Số ngày còn lại tính đến hết ngày hạn (hết hạn hôm nay thì còn 0). */
    fun daysLeft(expiry: LocalDate, eventDate: LocalDate): Long = ChronoUnit.DAYS.between(eventDate, expiry)

    /** Cận hạn: chưa hết hạn và còn <= số ngày cảnh báo của SKU. */
    fun isNearExpiry(expiry: LocalDate, eventDate: LocalDate, warnDays: Int): Boolean =
        !isExpired(expiry, eventDate) && daysLeft(expiry, eventDate) <= warnDays
}
