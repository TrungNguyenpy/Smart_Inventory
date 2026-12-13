package com.smartinventory.inventory

import com.smartinventory.error.ApiException
import org.junit.jupiter.api.Test
import java.math.BigDecimal
import java.time.LocalDate
import java.util.UUID
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertNotEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue

/** Parser và payload_hash của đơn đã đặt (3.5.3a). Không cần Docker. */
class ExpectedOrderParserTest {
    private fun request(
        rid: String? = UUID.randomUUID().toString(), sku: Long? = 1, unit: Long? = 2, qty: String? = "3", date: String? = "2030-01-31",
    ) = ExpectedOrderRequest().apply {
        requestId = rid
        skuId = sku
        unitId = unit
        enteredQty = qty?.let { BigDecimal(it) }
        expectedDate = date
    }

    private fun fields(block: () -> Unit): List<String> {
        val e = assertFailsWith<ApiException> { block() }
        assertEquals("VALIDATION_FAILED", e.code)
        return e.violations.map { it.field }
    }

    @Test
    fun `a complete request is parsed`() {
        val rid = UUID.randomUUID()
        val c = ExpectedOrderParser.parseCreate(request(rid = " $rid ", qty = "1.5", date = " 2030-02-28 "))
        assertEquals(rid, c.requestId)
        assertEquals(1L, c.skuId)
        assertEquals(2L, c.unitId)
        assertEquals("1.5", QuantityMath.plain(c.enteredQty))
        assertEquals(LocalDate.of(2030, 2, 28), c.expectedDate)
    }

    @Test
    fun `every missing field is reported at once`() {
        val f = fields { ExpectedOrderParser.parseCreate(request(null, null, null, null, null)) }
        assertEquals(listOf("requestId", "skuId", "unitId", "enteredQty", "expectedDate"), f)
    }

    @Test
    fun `bad values are rejected per field`() {
        assertEquals(listOf("requestId"), fields { ExpectedOrderParser.parseCreate(request(rid = "1-2-3-4-5")) })
        assertEquals(listOf("skuId"), fields { ExpectedOrderParser.parseCreate(request(sku = 0)) })
        assertEquals(listOf("unitId"), fields { ExpectedOrderParser.parseCreate(request(unit = -1)) })
        for (q in listOf("0", "-1", "0.0000001", "1000000000000")) {
            assertEquals(listOf("enteredQty"), fields { ExpectedOrderParser.parseCreate(request(qty = q)) }, q)
        }
        for (d in listOf("", "31/01/2030", "2030-02-30", "2030-1-1", "+12030-01-01", "2030-01-01T00:00:00")) {
            assertEquals(listOf("expectedDate"), fields { ExpectedOrderParser.parseCreate(request(date = d)) }, d)
        }
    }

    @Test
    fun `reschedule needs a date`() {
        assertEquals(listOf("expectedDate"), fields { ExpectedOrderParser.parseReschedule(RescheduleRequest()) })
        val r = RescheduleRequest().apply { expectedDate = "2030-03-01" }
        assertEquals(LocalDate.of(2030, 3, 1), ExpectedOrderParser.parseReschedule(r))
    }

    @Test
    fun `list query defaults and filters`() {
        val d = ExpectedOrderParser.parseQuery(null, null, null, null, null)
        assertTrue(d.statuses.isEmpty())
        assertNull(d.skuId)
        assertNull(d.overdue)
        assertEquals(0, d.page)
        val q = ExpectedOrderParser.parseQuery("open,CLOSED", "7", "false", "2", "50")
        assertEquals(listOf("OPEN", "CLOSED"), q.statuses)
        assertEquals(7L, q.skuId)
        assertEquals(false, q.overdue)
        assertEquals(2, q.page)
        assertEquals(50, q.size)
        assertEquals(listOf("status", "skuId", "overdue", "size"), fields { ExpectedOrderParser.parseQuery("X", "a", "maybe", null, "0") })
    }

    @Test
    fun `payload hash ignores request id and number formatting but not content`() {
        fun hash(sku: Long = 1, unit: Long = 2, qty: String = "3", date: String = "2030-01-31") =
            ExpectedOrderPayload.hash(ExpectedOrderParser.parseCreate(request(sku = sku, unit = unit, qty = qty, date = date)))
        assertEquals(hash(), hash(qty = "3.000"))
        assertEquals(hash(qty = "10"), hash(qty = "1E+1"))
        assertTrue(hash().startsWith("v1:"))
        assertEquals(67, hash().length)
        for (other in listOf(hash(sku = 9), hash(unit = 9), hash(qty = "4"), hash(date = "2030-02-01"))) assertNotEquals(hash(), other)
    }
}
