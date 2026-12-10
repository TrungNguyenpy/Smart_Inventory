package com.smartinventory.inventory

import org.junit.jupiter.api.Test
import java.time.Instant
import java.time.LocalDate
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

class ReductionAllocatorTest {
    private val c0 = Instant.parse("2026-12-01T00:00:00Z")
    private fun lot(id: Long, sku: Long = 1, expiry: String? = null, created: Long = 0, atTime: Long, now: Long = atTime) =
        StockLot(id, sku, expiry?.let { LocalDate.parse(it) }, c0.plusSeconds(created), atTime, now)

    private fun ok(r: AllocationResult) = (r as AllocationResult.Allocated).pieces
    private fun short(r: AllocationResult) = (r as AllocationResult.Short).shortages
    private fun auto(i: Int, qty: Long, sku: Long = 1) = Demand(i, sku, qty, null)
    private fun pick(i: Int, lot: Long, qty: Long, sku: Long = 1) = Demand(i, sku, qty, lot)

    @Test
    fun `fefo takes the earliest expiry first and splits across lots`() {
        val p = ok(ReductionAllocator.allocate(listOf(auto(0, 120)), listOf(lot(1, expiry = "2027-03-01", atTime = 100), lot(2, expiry = "2027-01-01", atTime = 100))))
        assertEquals(listOf(2L to 100L, 1L to 20L), p.map { it.lotId to it.baseQty })
        assertTrue(p.none { it.override })
    }

    @Test
    fun `skus without expiry order by created_at then id, expiring lots come before no-expiry lots`() {
        val lots = listOf(lot(5, created = 10, atTime = 10), lot(3, created = 10, atTime = 10), lot(4, created = 5, atTime = 10), lot(9, expiry = "2030-01-01", created = 99, atTime = 10))
        assertEquals(listOf(9L, 4L, 3L, 5L), lots.sortedWith(Fefo.ORDER).map { it.lotId })
    }

    @Test
    fun `lots with no historical stock are skipped`() {
        val p = ok(ReductionAllocator.allocate(listOf(auto(0, 30)), listOf(lot(1, expiry = "2027-01-01", atTime = 0, now = 500), lot(2, expiry = "2027-02-01", atTime = 40))))
        assertEquals(listOf(2L to 30L), p.map { it.lotId to it.baseQty })
    }

    @Test
    fun `several lines of one sku never take the same stock twice`() {
        val lots = listOf(lot(1, expiry = "2027-01-01", atTime = 100), lot(2, expiry = "2027-02-01", atTime = 50))
        val p = ok(ReductionAllocator.allocate(listOf(auto(0, 80), auto(1, 60)), lots))
        assertEquals(listOf(Triple(0, 1L, 80L), Triple(1, 1L, 20L), Triple(1, 2L, 40L)), p.map { Triple(it.index, it.lotId, it.baseQty) })
        assertEquals(140L, p.sumOf { it.baseQty })
        val over = ReductionAllocator.allocate(listOf(auto(0, 80), auto(1, 80)), lots)
        assertEquals(1, short(over).size)
    }

    @Test
    fun `explicit lot is processed first so an auto line cannot consume it`() {
        val lots = listOf(lot(1, expiry = "2027-01-01", atTime = 100), lot(2, expiry = "2027-02-01", atTime = 100))
        val p = ok(ReductionAllocator.allocate(listOf(auto(0, 100), pick(1, 1, 100)), lots))
        assertEquals(listOf(Triple(0, 2L, 100L), Triple(1, 1L, 100L)), p.map { Triple(it.index, it.lotId, it.baseQty) })
        assertFalse(p[0].override)
        assertTrue(p[1].override)
        assertEquals(1L, p[1].fefoFirstLotId)
    }

    @Test
    fun `explicit lot cannot exceed its historical cap even if current stock is larger`() {
        val r = ReductionAllocator.allocate(listOf(pick(0, 1, 60)), listOf(lot(1, atTime = 40, now = 500)))
        val s = short(r).single()
        assertEquals(ShortageKind.AT_TIME, s.kind)
        assertEquals(1L, s.lotId)
        assertEquals(40L, s.availableAtTime)
        assertEquals(500L, s.availableNow)
    }

    @Test
    fun `explicit lot beyond current stock is INSUFFICIENT_STOCK`() {
        val s = short(ReductionAllocator.allocate(listOf(pick(0, 1, 60)), listOf(lot(1, atTime = 40, now = 50)))).single()
        assertEquals(ShortageKind.NOW, s.kind)
        assertEquals("INSUFFICIENT_STOCK", s.kind.code)
    }

    @Test
    fun `explicit lines on one lot share its remaining cap`() {
        val r = ReductionAllocator.allocate(listOf(pick(0, 1, 60), pick(1, 1, 60)), listOf(lot(1, atTime = 100)))
        assertEquals(listOf(1), short(r).map { it.index })
    }

    @Test
    fun `current stock enough but historical stock not enough is INSUFFICIENT_STOCK_AT_TIME`() {
        val s = short(ReductionAllocator.allocate(listOf(auto(0, 100)), listOf(lot(1, atTime = 40, now = 140)))).single()
        assertEquals(ShortageKind.AT_TIME, s.kind)
        assertEquals("INSUFFICIENT_STOCK_AT_TIME", s.kind.code)
        assertEquals(Triple(100L, 40L, 140L), Triple(s.requested, s.availableAtTime, s.availableNow))
        assertNull(s.lotId)
    }

    @Test
    fun `current stock not enough is INSUFFICIENT_STOCK and a shortage allocates nothing`() {
        val r = ReductionAllocator.allocate(listOf(auto(0, 10), auto(1, 500)), listOf(lot(1, atTime = 100)))
        val s = short(r).single()
        assertEquals(ShortageKind.NOW, s.kind)
        assertEquals(1, s.index)
    }

    @Test
    fun `a missing explicit lot or a lot of another sku is a shortage`() {
        assertEquals(1, short(ReductionAllocator.allocate(listOf(pick(0, 99, 1)), listOf(lot(1, atTime = 10)))).size)
        assertEquals(1, short(ReductionAllocator.allocate(listOf(pick(0, 1, 1, sku = 2)), listOf(lot(1, sku = 1, atTime = 10)))).size)
    }

    @Test
    fun `two skus are allocated independently`() {
        val p = ok(ReductionAllocator.allocate(listOf(auto(0, 5, sku = 1), auto(1, 7, sku = 2)), listOf(lot(1, sku = 1, atTime = 5), lot(2, sku = 2, atTime = 9))))
        assertEquals(listOf(1L to 5L, 2L to 7L), p.map { it.lotId to it.baseQty })
    }

    @Test
    fun `atTime above now is rejected by StockLot`() {
        assertFailsWith<IllegalArgumentException> { lot(1, atTime = 10, now = 5) }
    }
}
