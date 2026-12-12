package com.smartinventory.inventory

import com.smartinventory.error.ApiException
import org.junit.jupiter.api.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertNull

class DocumentListParserTest {
    private fun parse(
        type: String? = null, status: String? = null, from: String? = null, to: String? = null,
        skuId: String? = null, lotId: String? = null, createdBy: String? = null, page: String? = null, size: String? = null,
    ) = DocumentListParser.parse(type, status, from, to, skuId, lotId, createdBy, page, size)

    private fun fields(block: () -> Unit): List<String> =
        assertFailsWith<ApiException> { block() }.also { assertEquals("VALIDATION_FAILED", it.code) }.violations.map { it.field }

    @Test
    fun `no filters gives defaults page 0 size 20`() {
        val q = parse()
        assertEquals(0, q.page)
        assertEquals(20, q.size)
        assertEquals(emptyList(), q.types)
        assertEquals(emptyList(), q.statuses)
        assertNull(q.from)
        assertNull(q.toExclusive)
        assertNull(q.skuId)
    }

    @Test
    fun `type and status accept several comma separated values, trimmed, upper-cased and de-duplicated`() {
        val q = parse(type = "receipt, ISSUE,receipt", status = "POSTED,REVERSED")
        assertEquals(listOf("RECEIPT", "ISSUE"), q.types)
        assertEquals(listOf("POSTED", "REVERSED"), q.statuses)
        assertEquals(listOf("WASTE", "OPENING"), parse(type = "WASTE,OPENING").types)
        // 3.4.1: STOCKTAKE và REVERSAL được nhận
        assertEquals(listOf("STOCKTAKE", "REVERSAL"), parse(type = "stocktake,REVERSAL").types)
    }

    @Test
    fun `unknown, empty and not-yet-supported values are rejected`() {
        assertEquals(listOf("type"), fields { parse(type = "SALE") })
        assertEquals(listOf("type"), fields { parse(type = "TRANSFER") }) // STOCKTAKE, REVERSAL đã hợp lệ từ 3.4.1
        assertEquals(listOf("type"), fields { parse(type = "REVERSAL,SALE") })
        assertEquals(listOf("type"), fields { parse(type = "RECEIPT,,ISSUE") })
        assertEquals(listOf("type"), fields { parse(type = "") })
        assertEquals(listOf("status"), fields { parse(status = "DONE") })
        assertEquals(listOf("status"), fields { parse(status = "POSTED,") })
    }

    @Test
    fun `date range is whole local days in Ho Chi Minh and the end is exclusive`() {
        val q = parse(from = "2026-12-10", to = "2026-12-10")
        assertEquals("2026-12-10T00:00+07:00", q.from.toString())
        assertEquals("2026-12-11T00:00+07:00", q.toExclusive.toString())
        assertEquals(java.time.Instant.parse("2026-12-09T17:00:00Z"), q.from!!.toInstant())
    }

    @Test
    fun `bad dates and an inverted range are rejected`() {
        assertEquals(listOf("from"), fields { parse(from = "10/12/2026") })
        assertEquals(listOf("to"), fields { parse(to = "2026-13-01") })
        assertEquals(listOf("from", "to"), fields { parse(from = "x", to = "y") })
        assertEquals(listOf("from"), fields { parse(from = "2026-12-11", to = "2026-12-10") })
        parse(from = "2026-12-10", to = "2026-12-10")
    }

    @Test
    fun `ids must be positive integers`() {
        assertEquals(listOf("skuId"), fields { parse(skuId = "0") })
        assertEquals(listOf("lotId"), fields { parse(lotId = "-5") })
        assertEquals(listOf("createdBy"), fields { parse(createdBy = "abc") })
        assertEquals(listOf("skuId", "lotId", "createdBy"), fields { parse(skuId = "1.5", lotId = "", createdBy = "99999999999999999999") })
        val q = parse(skuId = " 7 ", lotId = "8", createdBy = "9")
        assertEquals(Triple(7L, 8L, 9L), Triple(q.skuId, q.lotId, q.createdBy))
    }

    @Test
    fun `page and size are validated`() {
        assertEquals(listOf("page"), fields { parse(page = "-1") })
        assertEquals(listOf("page"), fields { parse(page = "x") })
        assertEquals(listOf("size"), fields { parse(size = "0") })
        assertEquals(listOf("size"), fields { parse(size = "101") })
        assertEquals(listOf("size"), fields { parse(size = "1.5") })
        assertEquals(listOf("page", "size"), fields { parse(page = "-1", size = "500") })
        val q = parse(page = "3", size = "100")
        assertEquals(3, q.page)
        assertEquals(100, q.size)
        assertEquals(1, parse(size = "1").size)
    }

    @Test
    fun `all violations are reported together`() {
        assertEquals(listOf("type", "status", "from", "skuId", "page"), fields { parse(type = "x", status = "y", from = "z", skuId = "0", page = "-2") })
    }
}
