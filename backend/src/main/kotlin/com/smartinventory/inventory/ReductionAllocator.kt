package com.smartinventory.inventory

import java.time.Instant
import java.time.LocalDate

/**
 * Một lô đủ điều kiện để giảm tồn. [atTime] là giới hạn lịch sử (xem [HistoricalStock.cap]); [now] là tồn hiện tại. Luôn có atTime <= now.
 * Bộ phân bổ không biết gì về hạn dùng: người gọi lọc lô theo điều kiện hạn của từng nghiệp vụ trước khi đưa vào.
 */
class StockLot(val lotId: Long, val skuId: Long, val expiry: LocalDate?, val createdAt: Instant, val atTime: Long, val now: Long) {
    init {
        require(atTime in 0..now) { "atTime phải nằm trong [0, now]" }
    }
}

/** Nhu cầu giảm tồn của một dòng. [lotId] != null: người dùng chỉ định lô (ghi đè FEFO). Số lượng theo đơn vị gốc. */
class Demand(val index: Int, val skuId: Long, val baseQty: Long, val lotId: Long?)

/** Phần phân bổ: [override] true khi lô do người dùng chỉ định; [fefoFirstLotId] là lô FEFO sẽ chọn đầu tiên lúc đó (để ghi audit). */
class Piece(val index: Int, val skuId: Long, val lotId: Long, val baseQty: Long, val override: Boolean, val fefoFirstLotId: Long?)

enum class ShortageKind(val code: String) {
    /** Tồn hiện tại không đủ. */
    NOW("INSUFFICIENT_STOCK"),

    /** Tồn hiện tại đủ nhưng tồn tại thời điểm nghiệp vụ (giới hạn lịch sử) không đủ. */
    AT_TIME("INSUFFICIENT_STOCK_AT_TIME"),
}

/** Thiếu hàng. [lotId] != null với dòng chỉ định lô (số liệu là của lô đó); ngược lại là số liệu cộng theo SKU. */
class Shortage(val index: Int?, val skuId: Long, val lotId: Long?, val requested: Long, val availableAtTime: Long, val availableNow: Long, val kind: ShortageKind)

sealed class AllocationResult {
    class Allocated(val pieces: List<Piece>) : AllocationResult()
    class Short(val shortages: List<Shortage>) : AllocationResult()
}

/** Thứ tự FEFO đã duyệt: expiry_date ASC NULLS LAST, created_at ASC, id ASC (SKU không hạn dùng chỉ còn created_at, id). */
object Fefo {
    val ORDER: Comparator<StockLot> = Comparator { a, b ->
        val ea = a.expiry
        val eb = b.expiry
        val byExpiry = when {
            ea == null && eb == null -> 0
            ea == null -> 1
            eb == null -> -1
            else -> ea.compareTo(eb)
        }
        if (byExpiry != 0) byExpiry else {
            val byCreated = a.createdAt.compareTo(b.createdAt)
            if (byCreated != 0) byCreated else a.lotId.compareTo(b.lotId)
        }
    }
}

/**
 * Phân bổ giảm tồn thuần (không đụng database), dùng chung cho xuất (3.3.2) và về sau cho hủy/các thao tác giảm tồn khác.
 *
 * - Trạng thái còn lại theo LÔ được giữ xuyên suốt cả phiếu, nên nhiều dòng cùng SKU không bao giờ lấy trùng lượng khả dụng.
 * - Thứ tự: các dòng chỉ định lô trước (theo thứ tự dòng), rồi các dòng tự động (FEFO, theo thứ tự dòng). Nhờ vậy dòng tự động không
 *   "ăn mất" lô mà một dòng khác đã chỉ định rõ.
 * - Dòng chỉ định lô bị chặn bởi giới hạn lịch sử còn lại của đúng lô đó (ghi đè không vượt tồn lịch sử).
 * - Thiếu ở bất kỳ dòng nào thì kết quả là [AllocationResult.Short] cho cả phiếu; không có phân bổ một phần.
 */
object ReductionAllocator {

    private class State(val lot: StockLot) {
        var atTime = lot.atTime
        var now = lot.now
    }

    fun allocate(demands: List<Demand>, lots: List<StockLot>): AllocationResult {
        val state = lots.associate { it.lotId to State(it) }
        val bySku = lots.groupBy { it.skuId }.mapValues { (_, v) -> v.sortedWith(Fefo.ORDER).map { state.getValue(it.lotId) } }
        val initial = bySku.mapValues { (_, v) -> Pair(v.sumOf { it.lot.atTime }, v.sumOf { it.lot.now }) }
        val requestedBySku = demands.groupBy { it.skuId }.mapValues { (_, v) -> v.sumOf { it.baseQty } }

        val pieces = ArrayList<Piece>()
        val shortages = ArrayList<Shortage>()
        val reportedSkus = HashSet<Long>()

        for (d in demands.filter { it.lotId != null }.sortedBy { it.index }) {
            val st = state[d.lotId!!]
            val firstFefo = bySku[d.skuId]?.firstOrNull { it.atTime > 0 }?.lot?.lotId
            if (st == null || st.lot.skuId != d.skuId || d.baseQty > st.atTime) {
                val availAt = st?.atTime ?: 0L
                val availNow = st?.now ?: 0L
                val kind = if (d.baseQty > availNow) ShortageKind.NOW else ShortageKind.AT_TIME
                shortages.add(Shortage(d.index, d.skuId, d.lotId, d.baseQty, availAt, availNow, kind))
                continue
            }
            st.atTime -= d.baseQty
            st.now -= d.baseQty
            pieces.add(Piece(d.index, d.skuId, st.lot.lotId, d.baseQty, true, firstFefo))
        }

        for (d in demands.filter { it.lotId == null }.sortedBy { it.index }) {
            val candidates = bySku[d.skuId].orEmpty()
            if (candidates.sumOf { it.atTime } < d.baseQty) {
                if (reportedSkus.add(d.skuId)) {
                    val (iAt, iNow) = initial[d.skuId] ?: Pair(0L, 0L)
                    val req = requestedBySku.getValue(d.skuId)
                    shortages.add(Shortage(d.index, d.skuId, null, req, iAt, iNow, if (req > iNow) ShortageKind.NOW else ShortageKind.AT_TIME))
                }
                continue
            }
            var left = d.baseQty
            for (c in candidates) {
                if (left == 0L) break
                val take = minOf(left, c.atTime)
                if (take <= 0L) continue
                c.atTime -= take
                c.now -= take
                left -= take
                pieces.add(Piece(d.index, d.skuId, c.lot.lotId, take, false, null))
            }
        }

        if (shortages.isNotEmpty()) return AllocationResult.Short(shortages.sortedBy { it.index })
        return AllocationResult.Allocated(pieces.sortedBy { it.index })
    }
}
