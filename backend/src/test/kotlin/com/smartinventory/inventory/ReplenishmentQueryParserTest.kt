package com.smartinventory.inventory

import com.smartinventory.error.ApiException
import org.junit.jupiter.api.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertNull

class ReplenishmentQueryParserTest {
    private fun parse(
        needsOrder: String? = null, supplierId: String? = null, category: String? = null,
        q: String? = null, page: String? = null, size: String? = null,
    ) = ReplenishmentQueryParser.parse(needsOrder, supplierId, category, q, page, size)

    @Test
    fun `defaults and filters`() {
        val d = parse()
        assertNull(d.needsOrder)
        assertNull(d.supplierId)
        assertEquals(0, d.page)
        assertEquals(20, d.size)
        val f = parse(needsOrder = "true", supplierId = "3", category = " sua ", q = " tuoi ")
        assertEquals(true, f.needsOrder)
        assertEquals(3L, f.supplierId)
        assertEquals("sua", f.category)
        assertEquals("tuoi", f.q)
    }

    @Test
    fun `all invalid parameters are reported together`() {
        val e = assertFailsWith<ApiException> { parse(needsOrder = "yes", supplierId = "0", category = " ", q = " ", page = "-1", size = "101") }
        assertEquals("VALIDATION_FAILED", e.code)
        assertEquals(listOf("needsOrder", "supplierId", "category", "q", "page", "size"), e.violations.map { it.field })
    }
}
