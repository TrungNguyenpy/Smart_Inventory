package com.smartinventory.catalog

import java.math.BigDecimal
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class SkuPolicyTest {
    @Test
    fun `sku code is trimmed, uppercased and pattern checked`() {
        assertEquals("BOT-001", SkuPolicy.normalizeSkuCode("  bot-001 "))
        listOf("AB", "A1.B_2-C", "0123456789012345678901234567890123456789").forEach { assertTrue(SkuPolicy.isValidSkuCode(it), it) }
        listOf("A", "-AB", "AB CD", "a!", "", "01234567890123456789012345678901234567890").forEach { assertFalse(SkuPolicy.isValidSkuCode(it), it) }
    }

    @Test
    fun `unit code is trimmed, lowercased and may contain letters with diacritics`() {
        assertEquals("kg", SkuPolicy.normalizeUnitCode("  KG "))
        listOf("kg", "hộp", "thùng 24", "g", "a.b-c_d").forEach { assertTrue(SkuPolicy.isValidUnitCode(it), it) }
        listOf("", " ", "-kg", "kg!", "x".repeat(21)).forEach { assertFalse(SkuPolicy.isValidUnitCode(it), it) }
    }

    @Test
    fun `change set compares decimals by value and records only real changes`() {
        val c = ChangeSet()
        var applied = 0
        c.track("a", BigDecimal("12.5"), BigDecimal("12.500")) { applied++ }
        c.track("b", "x", "x") { applied++ }
        c.track("c", null as Int?, null) { applied++ }
        assertTrue(c.isEmpty()); assertEquals(0, applied)
        c.track("d", 1, 2) { applied++ }
        c.track("e", null as String?, "y") { applied++ }
        assertEquals(2, applied)
        assertFalse(c.isEmpty())
        @Suppress("UNCHECKED_CAST")
        val changes = c.detail()["changes"] as Map<String, Any?>
        assertEquals(setOf("d", "e"), changes.keys)
    }
}
