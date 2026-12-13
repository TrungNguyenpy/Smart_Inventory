package com.smartinventory.inventory

import com.smartinventory.error.ApiException
import org.junit.jupiter.api.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertNull

class AlertQueryParserTest {
    private fun parse(type: String? = null, skuId: String? = null, category: String? = null, page: String? = null, size: String? = null) =
        AlertQueryParser.parse(type, skuId, category, page, size)

    private fun fields(block: () -> Unit): List<String> =
        assertFailsWith<ApiException> { block() }.also { assertEquals("VALIDATION_FAILED", it.code) }.violations.map { it.field }

    @Test
    fun `defaults - no filter, page 0, size 20`() {
        val q = parse()
        assertEquals(emptyList<String>(), q.types)
        assertNull(q.skuId)
        assertNull(q.category)
        assertEquals(0, q.page)
        assertEquals(20, q.size)
    }

    @Test
    fun `type accepts a comma separated list in any case without duplicates`() {
        assertEquals(listOf("EXPIRED", "LOW_STOCK"), parse(type = " expired,LOW_STOCK,Expired ").types)
        assertEquals("ml", parse(category = " ml ").category)
        assertEquals(7L, parse(skuId = "7").skuId)
    }

    @Test
    fun `unknown or empty types are rejected, 3_5_2 types are accepted`() {
        assertEquals(listOf("EXPIRY_RISK", "REORDER"), parse(type = "expiry_risk,REORDER").types)
        for (bad in listOf("NEAR", "", "EXPIRED,,LOW_STOCK")) {
            assertEquals(listOf("type"), fields { parse(type = bad) }, bad)
        }
    }

    @Test
    fun `all invalid parameters are reported together`() {
        assertEquals(
            listOf("type", "skuId", "category", "page", "size"),
            fields { parse(type = "X", skuId = "0", category = " ", page = "a", size = "b") },
        )
        assertEquals(listOf("size"), fields { parse(size = "101") })
        assertEquals(listOf("page"), fields { parse(page = "-1") })
    }

    @Test
    fun `rank is the display order and is reversible`() {
        assertEquals(listOf("OUT_OF_STOCK", "EXPIRED", "LOW_STOCK", "NEAR_EXPIRY", "EXPIRY_RISK", "REORDER"), AlertType.ORDERED)
        assertEquals(listOf(1, 2, 3, 4, 5, 6), AlertType.ORDERED.map { AlertType.rank(it) })
        AlertType.ORDERED.forEach { assertEquals(it, AlertType.ofRank(AlertType.rank(it))) }
    }
}
