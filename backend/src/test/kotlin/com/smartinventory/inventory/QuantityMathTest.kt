package com.smartinventory.inventory

import org.junit.jupiter.api.Test
import java.math.BigDecimal
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

class QuantityMathTest {
    private fun ok(q: BigDecimal, f: Long) = (QuantityMath.toBaseQty(q, f) as BaseQty.Ok).value

    @Test
    fun `whole and fractional entered quantities convert exactly`() {
        assertEquals(144_000L, ok(BigDecimal("12"), 12_000))
        assertEquals(500L, ok(BigDecimal("0.5"), 1000))
        assertEquals(1L, ok(BigDecimal("0.001"), 1000))
        assertEquals(7L, ok(BigDecimal("7.000000"), 1))
    }

    @Test
    fun `non integral base quantity is reported not rounded`() {
        assertTrue(QuantityMath.toBaseQty(BigDecimal("0.0005"), 1000) is BaseQty.NotIntegral)
        assertTrue(QuantityMath.toBaseQty(BigDecimal("1.5"), 1) is BaseQty.NotIntegral)
    }

    @Test
    fun `out of range quantity is reported`() {
        assertTrue(QuantityMath.toBaseQty(BigDecimal("999999999999"), 1_000_000_000_000L) is BaseQty.OutOfRange)
    }

    @Test
    fun `precision problem flags more than 6 decimals and more than 12 integer digits`() {
        assertNull(QuantityMath.precisionProblem(BigDecimal("1.123456")))
        assertNotNull(QuantityMath.precisionProblem(BigDecimal("1.1234567")))
        assertNotNull(QuantityMath.precisionProblem(BigDecimal("1234567890123")))
        assertNull(QuantityMath.precisionProblem(BigDecimal("1.1000000")))
    }

    @Test
    fun `plain strips trailing zeros without exponent`() {
        assertEquals("12", QuantityMath.plain(BigDecimal("12.000")))
        assertEquals("100", QuantityMath.plain(BigDecimal("1E+2")))
        assertEquals("0.5", QuantityMath.plain(BigDecimal("0.50")))
    }
}
