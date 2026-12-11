package com.smartinventory.inventory

import org.junit.jupiter.api.Test
import java.time.Instant
import java.time.LocalDate
import kotlin.test.assertEquals
import kotlin.test.assertIs
import kotlin.test.assertTrue

/**
 * Hủy hàng dùng lại [ReductionAllocator] với mọi dòng chỉ định lô và có thể gồm lô hết hạn (bộ phân bổ không biết hạn dùng).
 * Các ca này khóa hành vi mà WASTE dựa vào: gộp nhiều dòng cùng lô, giới hạn lịch sử theo lô, phân loại thiếu hàng.
 */
class WasteAllocationTest {
    private val t0 = Instant.parse("2026-12-01T00:00:00Z")
    private fun lot(id: Long, sku: Long = 1, atTime: Long, now: Long, exp: LocalDate? = LocalDate.of(2026, 11, 1)) = StockLot(id, sku, exp, t0.plusSeconds(id), atTime, now)
    private fun d(i: Int, lot: Long, q: Long, sku: Long = 1) = Demand(i, sku, q, lot)

    @Test
    fun `an expired lot is wasted like any other lot`() {
        val r = ReductionAllocator.allocate(listOf(d(0, 1, 40)), listOf(lot(1, atTime = 100, now = 100)))
        val a = assertIs<AllocationResult.Allocated>(r)
        assertEquals(listOf(1L to 40L), a.pieces.map { it.lotId to it.baseQty })
    }

    @Test
    fun `several lines on one lot share its remaining stock`() {
        assertIs<AllocationResult.Allocated>(ReductionAllocator.allocate(listOf(d(0, 1, 60), d(1, 1, 40)), listOf(lot(1, atTime = 100, now = 100))))
        val s = assertIs<AllocationResult.Short>(ReductionAllocator.allocate(listOf(d(0, 1, 60), d(1, 1, 60)), listOf(lot(1, atTime = 100, now = 100))))
        assertEquals(1, s.shortages.size)
        assertEquals(1, s.shortages[0].index)
        assertEquals(40L, s.shortages[0].availableAtTime)
        assertEquals(ShortageKind.NOW, s.shortages[0].kind)
    }

    @Test
    fun `current stock enough but historical stock not enough is AT_TIME`() {
        val s = assertIs<AllocationResult.Short>(ReductionAllocator.allocate(listOf(d(0, 1, 80)), listOf(lot(1, atTime = 50, now = 500))))
        assertEquals(ShortageKind.AT_TIME, s.shortages[0].kind)
        assertEquals(1L, s.shortages[0].lotId)
        assertEquals(50L, s.shortages[0].availableAtTime)
        assertEquals(500L, s.shortages[0].availableNow)
    }

    @Test
    fun `waste never moves stock between lots and one short line rejects the whole document`() {
        val lots = listOf(lot(1, atTime = 100, now = 100), lot(2, atTime = 10, now = 10))
        val s = assertIs<AllocationResult.Short>(ReductionAllocator.allocate(listOf(d(0, 1, 100), d(1, 2, 20)), lots))
        assertEquals(listOf(1), s.shortages.map { it.index })
        assertTrue(s.shortages.all { it.lotId == 2L })
        val ok = assertIs<AllocationResult.Allocated>(ReductionAllocator.allocate(listOf(d(0, 1, 100), d(1, 2, 10)), lots))
        assertEquals(listOf(1L to 100L, 2L to 10L), ok.pieces.map { it.lotId to it.baseQty })
    }

    @Test
    fun `a lot of another sku or an unknown lot is never allocated`() {
        // Ở luồng thật, lô không thuộc SKU bị chặn sớm bằng 422 (OutboundSupport.plan); bộ phân bổ vẫn không cấp phát cho lô sai SKU.
        val s = assertIs<AllocationResult.Short>(ReductionAllocator.allocate(listOf(d(0, 5, 1), d(1, 1, 1, sku = 2)), listOf(lot(1, sku = 1, atTime = 10, now = 10))))
        assertEquals(listOf(0, 1), s.shortages.map { it.index })
        assertEquals(0L, s.shortages[0].availableAtTime)
    }
}
