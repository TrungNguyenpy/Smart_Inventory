package com.smartinventory.inventory

import java.time.Instant

/** Một biến động sổ cái của một lô (chỉ các trường cần cho tính tồn lịch sử). */
class Movement(val occurredAt: Instant, val id: Long, val delta: Long)

/**
 * Tồn lịch sử của MỘT lô tại thời điểm nghiệp vụ `t` (đợt 3.3.2, phương án A đã duyệt).
 *
 * Thứ tự biến động là (`occurred_at`, `id`). Biến động có `occurred_at <= t` được coi là đã xảy ra tại `t`; phiếu đang tạo luôn nằm SAU chúng
 * (nó có id lớn nhất và `occurred_at = t`).
 *
 * Lượng được phép giảm từ lô = max(0, min(tồn tại t, tồn chạy sau từng biến động có `occurred_at > t`, tồn hiện tại)).
 * Tồn hiện tại là điểm chạy cuối cùng nên luôn nằm trong phép min. Phần này KHÔNG xét hạn dùng: hạn dùng là điều kiện riêng của từng
 * nghiệp vụ (xuất bị chặn khi hết hạn, hủy WASTE thì không), nên tách khỏi toán tồn để dùng lại.
 */
object HistoricalStock {

    /** Tồn tại `t`: tổng biến động có `occurred_at <= t`. */
    fun balanceAt(movements: List<Movement>, t: Instant): Long = movements.filter { !it.occurredAt.isAfter(t) }.sumOf { it.delta }

    fun current(movements: List<Movement>): Long = movements.sumOf { it.delta }

    /** Tồn chạy nhỏ nhất sau `t` (null nếu không có biến động nào sau `t`). */
    fun minRunningAfter(movements: List<Movement>, t: Instant): Long? {
        val sorted = movements.sortedWith(compareBy({ it.occurredAt }, { it.id }))
        var running = 0L
        var min: Long? = null
        for (m in sorted) {
            running += m.delta
            if (m.occurredAt.isAfter(t)) min = if (min == null) running else minOf(min, running)
        }
        return min
    }

    /** Lượng tối đa được giảm khỏi lô tại `t` (>= 0). Lô chưa tồn tại tại `t` cho 0. */
    fun cap(movements: List<Movement>, t: Instant): Long {
        val atT = balanceAt(movements, t)
        val minAfter = minRunningAfter(movements, t) ?: atT
        return maxOf(0L, minOf(atT, minAfter, current(movements)))
    }
}
