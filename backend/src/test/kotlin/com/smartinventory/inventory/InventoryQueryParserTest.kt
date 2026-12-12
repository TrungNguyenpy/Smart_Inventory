package com.smartinventory.inventory

import com.smartinventory.error.ApiException
import org.junit.jupiter.api.Test
import java.time.LocalDate
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertNull
import kotlin.test.assertTrue

class InventoryQueryParserTest {
    private fun stock(
        q: String? = null, category: String? = null, active: String? = null, belowMin: String? = null,
        hasStock: String? = null, supplierId: String? = null, page: String? = null, size: String? = null,
    ) = InventoryQueryParser.stock(q, category, active, belowMin, hasStock, supplierId, page, size)

    private fun lots(
        skuId: String? = null, status: String? = null, hasStock: String? = null, from: String? = null, to: String? = null,
        page: String? = null, size: String? = null,
    ) = InventoryQueryParser.lots(skuId, status, hasStock, from, to, page, size)

    private fun moves(
        skuId: String? = null, lotId: String? = null, documentId: String? = null, type: String? = null,
        from: String? = null, to: String? = null, page: String? = null, size: String? = null,
    ) = InventoryQueryParser.movements(skuId, lotId, documentId, type, from, to, page, size)

    private fun fields(block: () -> Unit): List<String> =
        assertFailsWith<ApiException> { block() }.also { assertEquals("VALIDATION_FAILED", it.code) }.violations.map { it.field }

    @Test
    fun `stock defaults - hasStock true, page 0, size 20, no other filter`() {
        val q = stock()
        assertTrue(q.hasStock)
        assertEquals(0, q.page)
        assertEquals(20, q.size)
        assertNull(q.q)
        assertNull(q.active)
        assertNull(q.belowMin)
        assertNull(q.supplierId)
    }

    @Test
    fun `stock booleans accept true and false in any case and reject anything else`() {
        val q = stock(active = "FALSE", belowMin = "True", hasStock = " false ")
        assertEquals(false, q.active)
        assertEquals(true, q.belowMin)
        assertEquals(false, q.hasStock)
        assertEquals(listOf("active"), fields { stock(active = "1") })
        assertEquals(listOf("belowMin"), fields { stock(belowMin = "yes") })
        assertEquals(listOf("hasStock"), fields { stock(hasStock = "") })
    }

    @Test
    fun `stock text, supplier and paging are validated together`() {
        assertEquals("sua", stock(q = " sua ").q)
        assertEquals(listOf("q"), fields { stock(q = "  ") })
        assertEquals(listOf("q"), fields { stock(q = "x".repeat(101)) })
        assertEquals(listOf("category"), fields { stock(category = "") })
        assertEquals(listOf("supplierId"), fields { stock(supplierId = "0") })
        assertEquals(listOf("supplierId"), fields { stock(supplierId = "abc") })
        assertEquals(listOf("page", "size"), fields { stock(page = "-1", size = "101") })
        assertEquals(listOf("q", "active", "supplierId", "size"), fields { stock(q = "", active = "x", supplierId = "-3", size = "0") })
        assertEquals(100, stock(size = "100").size)
    }

    @Test
    fun `lots defaults and multi-value status`() {
        val q = lots()
        assertTrue(q.hasStock)
        assertEquals(emptyList(), q.statuses)
        val s = lots(status = "expired, near,EXPIRED,no_expiry", skuId = "5", hasStock = "false")
        assertEquals(listOf("EXPIRED", "NEAR", "NO_EXPIRY"), s.statuses)
        assertEquals(5L, s.skuId)
        assertEquals(false, s.hasStock)
    }

    @Test
    fun `lots rejects unknown status, bad ids, bad dates and an inverted expiry range`() {
        assertEquals(listOf("status"), fields { lots(status = "FRESH") })
        assertEquals(listOf("status"), fields { lots(status = "OK,") })
        assertEquals(listOf("skuId"), fields { lots(skuId = "-1") })
        assertEquals(listOf("from"), fields { lots(from = "01/01/2027") })
        assertEquals(listOf("to"), fields { lots(to = "2027-02-30") })
        assertEquals(listOf("from"), fields { lots(from = "2027-01-02", to = "2027-01-01") })
        val q = lots(from = "2027-01-01", to = "2027-01-01")
        assertEquals(LocalDate.parse("2027-01-01"), q.expiryFrom)
        assertEquals(LocalDate.parse("2027-01-01"), q.expiryTo)
    }

    @Test
    fun `movements need at least one of skuId, lotId, documentId or a date, type alone is not enough`() {
        assertEquals(listOf("filter"), fields { moves() })
        assertEquals(listOf("filter"), fields { moves(type = "ISSUE") })
        assertEquals(listOf("filter"), fields { moves(page = "0", size = "10") })
        moves(skuId = "1")
        moves(lotId = "1")
        moves(documentId = "1")
        moves(from = "2026-12-01")
        moves(to = "2026-12-01")
        moves(skuId = "1", type = "RECEIPT,WASTE")
        moves(skuId = "1", type = "STOCKTAKE,REVERSAL") // 3.4.1
    }

    @Test
    fun `movements validate ids, types and the date range, and report no extra filter error`() {
        assertEquals(listOf("skuId"), fields { moves(skuId = "0") })
        assertEquals(listOf("lotId"), fields { moves(lotId = "x") })
        assertEquals(listOf("documentId"), fields { moves(documentId = "-2") })
        assertEquals(listOf("type"), fields { moves(skuId = "1", type = "TRANSFER") })
        assertEquals(listOf("type"), fields { moves(skuId = "1", type = "SALE") })
        assertEquals(listOf("from"), fields { moves(from = "2026-12-11", to = "2026-12-10") })
        assertEquals(listOf("from", "to"), fields { moves(from = "a", to = "b") })
        assertEquals(listOf("size"), fields { moves(skuId = "1", size = "101") })
        val q = moves(from = "2026-12-10", to = "2026-12-10")
        assertEquals("2026-12-10T00:00+07:00", q.from.toString())
        assertEquals("2026-12-11T00:00+07:00", q.toExclusive.toString())
        assertEquals(listOf("WASTE", "ISSUE"), moves(skuId = "1", type = "waste,issue,WASTE").types)
    }

    @Test
    fun `expiry status boundaries - expiry day is not expired, daysLeft 0, near edge is inclusive`() {
        val today = LocalDate.parse("2026-12-11")
        val warn = 7
        assertEquals("EXPIRED", ExpiryStatus.of(today.minusDays(1), today, warn))
        assertEquals(-1L, ExpiryStatus.daysLeft(today.minusDays(1), today))
        assertEquals("NEAR", ExpiryStatus.of(today, today, warn)) // đúng ngày hạn: chưa hết hạn
        assertEquals(0L, ExpiryStatus.daysLeft(today, today))
        assertEquals("NEAR", ExpiryStatus.of(today.plusDays(7), today, warn)) // daysLeft = warn: còn cận hạn
        assertEquals("OK", ExpiryStatus.of(today.plusDays(8), today, warn))
        assertEquals(8L, ExpiryStatus.daysLeft(today.plusDays(8), today))
    }

    @Test
    fun `expiry status with warn 0 and for lots without expiry`() {
        val today = LocalDate.parse("2026-12-11")
        assertEquals("NEAR", ExpiryStatus.of(today, today, 0))
        assertEquals("OK", ExpiryStatus.of(today.plusDays(1), today, 0))
        assertEquals("EXPIRED", ExpiryStatus.of(today.minusDays(1), today, 0))
        assertEquals("NO_EXPIRY", ExpiryStatus.of(null, today, 7))
        assertNull(ExpiryStatus.daysLeft(null, today))
    }
}
