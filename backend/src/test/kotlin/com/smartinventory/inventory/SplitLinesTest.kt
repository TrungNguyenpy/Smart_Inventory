package com.smartinventory.inventory

import org.junit.jupiter.api.Test
import java.math.BigDecimal
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class SplitLinesTest {
    @Test
    fun `an unsplit line keeps its entered quantity and unit`() {
        val q = SplitLines.qtyFor(24_000, 24_000, BigDecimal("2"), 12_000)
        assertEquals(BigDecimal("2"), q.enteredQty)
        assertFalse(q.useBaseUnit)
    }

    @Test
    fun `a piece that is an exact fraction of the entered unit keeps that unit`() {
        val q = SplitLines.qtyFor(6_000, 24_000, BigDecimal("2"), 12_000)
        assertEquals(0, BigDecimal("0.5").compareTo(q.enteredQty))
        assertFalse(q.useBaseUnit)
    }

    @Test
    fun `a piece not exact within 6 decimals falls back to the base unit`() {
        val q = SplitLines.qtyFor(5_000, 24_000, BigDecimal("2"), 12_000)
        assertTrue(q.useBaseUnit)
        assertEquals(BigDecimal("5000"), q.enteredQty)
    }

    @Test
    fun `base unit lines never need the fallback`() {
        val q = SplitLines.qtyFor(7, 20, BigDecimal("20"), 1)
        assertEquals(BigDecimal("7"), q.enteredQty)
        assertFalse(q.useBaseUnit)
    }

    @Test
    fun `entered times factor always equals the piece (conservation)`() {
        for ((piece, line, factor) in listOf(Triple(1L, 100L, 7L), Triple(3L, 100L, 8L), Triple(125L, 1000L, 1000L), Triple(333L, 1000L, 1000L))) {
            val q = SplitLines.qtyFor(piece, line, BigDecimal.ONE, factor)
            val f = if (q.useBaseUnit) 1L else factor
            assertEquals(0, BigDecimal(piece).compareTo(q.enteredQty.multiply(BigDecimal(f))), "piece=$piece factor=$factor")
        }
    }
}
