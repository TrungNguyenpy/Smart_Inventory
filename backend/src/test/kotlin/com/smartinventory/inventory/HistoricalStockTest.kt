package com.smartinventory.inventory

import org.junit.jupiter.api.Test
import java.time.Instant
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue

class HistoricalStockTest {
    private val t = Instant.parse("2026-12-10T10:00:00Z")
    private fun at(minutes: Long): Instant = t.plusSeconds(minutes * 60)
    private fun mv(minutes: Long, id: Long, delta: Long) = Movement(at(minutes), id, delta)

    @Test
    fun `no later movement gives the current balance`() {
        assertEquals(100L, HistoricalStock.cap(listOf(mv(-60, 1, 100)), t))
    }

    @Test
    fun `a lot that does not exist yet at the business time has cap 0`() {
        assertEquals(0L, HistoricalStock.cap(listOf(mv(30, 1, 100)), t))
    }

    @Test
    fun `current stock is enough but historical stock is not`() {
        // 40 co san luc t, nhap them 100 sau t: ton hien tai 140 nhung chi 40 xuat duoc lui ve t
        assertEquals(40L, HistoricalStock.cap(listOf(mv(-60, 1, 40), mv(30, 2, 100)), t))
    }

    @Test
    fun `minimum running stock in the middle of the period limits the cap`() {
        // 100 luc t, xuat 80 luc t+1, nhap 50 luc t+2: thap nhat giua ky la 20
        val m = listOf(mv(-60, 1, 100), mv(10, 2, -80), mv(20, 3, 50))
        assertEquals(20L, HistoricalStock.cap(m, t))
        assertEquals(70L, HistoricalStock.current(m))
    }

    @Test
    fun `a later issue lowers the cap to the current balance`() {
        assertEquals(0L, HistoricalStock.cap(listOf(mv(-60, 1, 100), mv(10, 2, -100)), t))
        assertEquals(30L, HistoricalStock.cap(listOf(mv(-60, 1, 100), mv(10, 2, -70)), t))
    }

    @Test
    fun `a movement exactly at t counts as already happened`() {
        assertEquals(100L, HistoricalStock.cap(listOf(mv(0, 1, 100)), t))
        assertEquals(60L, HistoricalStock.cap(listOf(mv(0, 1, 100), mv(0, 2, -40)), t))
    }

    @Test
    fun `movements with the same occurred_at are ordered by id`() {
        // cung thoi diem t+1: id2 = -100 roi id3 = +100 -> ton chay 0 roi 100, thap nhat 0
        assertEquals(0L, HistoricalStock.cap(listOf(mv(-60, 1, 100), mv(10, 2, -100), mv(10, 3, 100)), t))
        // dao thu tu id: +100 roi -100 -> ton chay 200 roi 100, thap nhat 100
        assertEquals(100L, HistoricalStock.cap(listOf(mv(-60, 1, 100), mv(10, 2, 100), mv(10, 3, -100)), t))
        // thu tu trong danh sach dau vao khong quan trong, chi id quyet dinh
        assertEquals(100L, HistoricalStock.cap(listOf(mv(10, 3, -100), mv(-60, 1, 100), mv(10, 2, 100)), t))
    }

    @Test
    fun `cap is never negative`() {
        assertEquals(0L, HistoricalStock.cap(listOf(mv(-60, 1, -5), mv(10, 2, 20)), t))
        assertEquals(0L, HistoricalStock.cap(emptyList(), t))
    }

    @Test
    fun `balanceAt and minRunningAfter are exposed separately`() {
        val m = listOf(mv(-60, 1, 100), mv(10, 2, -80), mv(20, 3, 50))
        assertEquals(100L, HistoricalStock.balanceAt(m, t))
        assertEquals(20L, HistoricalStock.minRunningAfter(m, t))
        assertNull(HistoricalStock.minRunningAfter(listOf(mv(-60, 1, 100)), t))
    }

    @Test
    fun `cap equals the largest quantity that keeps every running balance non-negative (random cross-check)`() {
        val rnd = java.util.Random(20261210)
        repeat(400) {
            // lich su hop le: moi ton chay >= 0 theo thu tu (occurred_at, id)
            val n = 1 + rnd.nextInt(8)
            val moves = ArrayList<Movement>()
            var id = 0L
            var running = 0L
            val times = (0 until n).map { rnd.nextInt(7) - 3L }.sorted()
            for (minute in times) {
                val delta = if (running == 0L || rnd.nextBoolean()) (1 + rnd.nextInt(50)).toLong() else -(1 + rnd.nextInt(running.toInt())).toLong()
                running += delta
                moves.add(mv(minute, ++id, delta))
            }
            val cap = HistoricalStock.cap(moves, t)
            fun feasible(x: Long): Boolean {
                val withNew = moves + Movement(t, id + 1, -x)
                var r = 0L
                for (m in withNew.sortedWith(compareBy({ it.occurredAt }, { it.id }))) {
                    r += m.delta
                    if (r < 0) return false
                }
                return true
            }
            assertTrue(feasible(cap), "cap=$cap phai kha thi, moves=${moves.map { it.occurredAt.epochSecond / 60 - t.epochSecond / 60 to it.delta }}")
            assertTrue(!feasible(cap + 1), "cap+1 phai khong kha thi, cap=$cap")
        }
    }
}
