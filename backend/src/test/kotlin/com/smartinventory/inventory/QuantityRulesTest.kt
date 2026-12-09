package com.smartinventory.inventory

import org.junit.jupiter.api.Test
import java.time.LocalDate
import java.time.OffsetDateTime
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class QuantityRulesTest {
    @Test
    fun `needs at least three previous receipts`() {
        assertFalse(LargeQuantity.requiresConfirmation(1_000_000, listOf(10, 10)))
        assertTrue(LargeQuantity.requiresConfirmation(1_000_000, listOf(10, 10, 10)))
    }

    @Test
    fun `threshold is strictly greater than three times the median`() {
        val h = listOf(100L, 100L, 100L)
        assertFalse(LargeQuantity.requiresConfirmation(300, h))
        assertTrue(LargeQuantity.requiresConfirmation(301, h))
    }

    @Test
    fun `even history uses exact half sum with no rounding`() {
        assertEquals(90L, LargeQuantity.twiceMedian(listOf(10L, 20L, 70L, 80L)))
        // median 45 -> 3x = 135 : 135 is not large, 136 is
        val h = listOf(10L, 20L, 70L, 80L)
        assertFalse(LargeQuantity.requiresConfirmation(135, h))
        assertTrue(LargeQuantity.requiresConfirmation(136, h))
    }

    @Test
    fun `huge values do not overflow`() {
        assertTrue(LargeQuantity.requiresConfirmation(Long.MAX_VALUE, listOf(1L, 1L, 1L)))
    }

    @Test
    fun `expiry is judged by the Ho Chi Minh calendar date and counts to end of day`() {
        val d = LocalDate.of(2026, 12, 9)
        assertFalse(ExpiryRules.isExpired(d, d))
        assertTrue(ExpiryRules.isExpired(d.minusDays(1), d))
        assertEquals(0L, ExpiryRules.daysLeft(d, d))
        // 18:00 UTC ngày 8 = 01:00 ngày 9 giờ VN
        assertEquals(d, ExpiryRules.dateOf(OffsetDateTime.parse("2026-12-08T18:00:00Z")))
        assertEquals(LocalDate.of(2026, 12, 8), ExpiryRules.dateOf(OffsetDateTime.parse("2026-12-08T16:59:59Z")))
    }

    @Test
    fun `near expiry window is inclusive and excludes expired`() {
        val d = LocalDate.of(2026, 12, 9)
        assertTrue(ExpiryRules.isNearExpiry(d.plusDays(3), d, 3))
        assertFalse(ExpiryRules.isNearExpiry(d.plusDays(4), d, 3))
        assertFalse(ExpiryRules.isNearExpiry(d.minusDays(1), d, 3))
    }
}
