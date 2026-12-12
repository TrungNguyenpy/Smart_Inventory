package com.smartinventory.inventory

import com.smartinventory.error.ApiException
import org.junit.jupiter.api.Test
import java.math.BigDecimal
import java.util.UUID
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue

/** Kiểm tra hình thức request kiểm kê, quy tắc ghi chú 10%, độ lệch và hash idempotency (thuần, không DB). */
class StocktakeRequestParserTest {
    private val rid = "11111111-2222-3333-4444-555555555555"

    private fun fields(block: () -> Unit): List<String> =
        try {
            block()
            emptyList()
        } catch (e: ApiException) {
            assertEquals("VALIDATION_FAILED", e.code)
            e.violations.map { it.field }.sorted()
        }

    private fun create(requestId: String? = rid, reason: String? = "kiem ke dinh ky", skuIds: List<Long?>? = listOf(3L, 1L)) =
        StocktakeCreateRequest().also { it.requestId = requestId; it.reason = reason; it.skuIds = skuIds }

    private fun count(
        requestId: String? = rid, lotId: Long? = 5, unitId: Long? = 9, qty: String? = "12", note: String? = null,
    ) = StocktakeCountRequest().also {
        it.requestId = requestId; it.lotId = lotId; it.unitId = unitId; it.enteredQty = qty?.let(::BigDecimal); it.note = note
    }

    @Test
    fun `create keeps the sent order for errors and a sorted canonical order for locks and hash`() {
        val c = StocktakeRequestParser.parseCreate(create(reason = "  kiem ke dinh ky  "))
        assertEquals("kiem ke dinh ky", c.reason)
        assertEquals(listOf(3L, 1L), c.skuIds)
        assertEquals(listOf(1L, 3L), c.sortedSkuIds)
        assertEquals(UUID.fromString(rid), c.requestId)
    }

    @Test
    fun `create reports every offending field and enforces 1 to 200 distinct SKUs without trimming silently`() {
        assertEquals(listOf("reason", "requestId", "skuIds"), fields { StocktakeRequestParser.parseCreate(create(requestId = null, reason = "ab", skuIds = emptyList())) })
        assertEquals(listOf("requestId"), fields { StocktakeRequestParser.parseCreate(create(requestId = "khong-phai-uuid")) })
        assertEquals(listOf("skuIds"), fields { StocktakeRequestParser.parseCreate(create(skuIds = null)) })
        assertEquals(listOf("skuIds[1]", "skuIds[2]", "skuIds[3]"), fields { StocktakeRequestParser.parseCreate(create(skuIds = listOf(1L, null, 0L, 1L))) })
        StocktakeRequestParser.parseCreate(create(skuIds = (1L..200L).toList()))
        assertEquals(listOf("skuIds"), fields { StocktakeRequestParser.parseCreate(create(skuIds = (1L..201L).toList())) }, "201 SKU bị từ chối, không cắt bớt")
        assertEquals(listOf("reason"), fields { StocktakeRequestParser.parseCreate(create(reason = "a".repeat(201))) })
    }

    @Test
    fun `count accepts zero as a real count and trims or drops the note`() {
        val zero = StocktakeRequestParser.parseCount(7, count(qty = "0", note = "  "))
        assertEquals(0, zero.enteredQty.signum())
        assertNull(zero.note, "ghi chú rỗng coi như không gửi")
        val c = StocktakeRequestParser.parseCount(7, count(qty = "12.5", note = "  dem lai lan 2  "))
        assertEquals("dem lai lan 2", c.note)
        assertEquals(7L, c.stocktakeId)
        assertEquals(5L, c.lotId)
        assertEquals(9L, c.unitId)
    }

    @Test
    fun `count reports every offending field`() {
        assertEquals(
            listOf("enteredQty", "lotId", "requestId", "unitId"),
            fields { StocktakeRequestParser.parseCount(7, count(requestId = null, lotId = null, unitId = null, qty = null)) },
        )
        assertEquals(listOf("enteredQty"), fields { StocktakeRequestParser.parseCount(7, count(qty = "-1")) })
        assertEquals(listOf("enteredQty"), fields { StocktakeRequestParser.parseCount(7, count(qty = "1.1234567")) })
        assertEquals(listOf("note"), fields { StocktakeRequestParser.parseCount(7, count(note = "ab")) })
        assertEquals(listOf("note"), fields { StocktakeRequestParser.parseCount(7, count(note = "a".repeat(201))) })
        assertEquals(listOf("lotId", "unitId"), fields { StocktakeRequestParser.parseCount(7, count(lotId = 0, unitId = -3)) })
    }

    @Test
    fun `quantity converts exactly to the base unit and never rounds`() {
        assertEquals(0L, (StocktakeRequestParser.baseQty(BigDecimal.ZERO, 12000) as BaseQty.Ok).value)
        assertEquals(24000L, (StocktakeRequestParser.baseQty(BigDecimal("2"), 12000) as BaseQty.Ok).value)
        assertEquals(1500L, (StocktakeRequestParser.baseQty(BigDecimal("0.125"), 12000) as BaseQty.Ok).value)
        assertTrue(StocktakeRequestParser.baseQty(BigDecimal("1.5"), 1) is BaseQty.NotIntegral)
        assertTrue(StocktakeRequestParser.baseQty(BigDecimal("999999999999"), Long.MAX_VALUE / 2) is BaseQty.OutOfRange)
    }

    @Test
    fun `note is required above 10 percent, not at exactly 10 percent, and for whole-lot or from-zero differences`() {
        // tồn hệ thống 1000: đúng ±10% thì KHÔNG cần ghi chú, vượt thì cần
        assertFalse(StocktakeRules.noteRequired(900, 1000))
        assertFalse(StocktakeRules.noteRequired(1100, 1000))
        assertTrue(StocktakeRules.noteRequired(899, 1000))
        assertTrue(StocktakeRules.noteRequired(1101, 1000))
        assertFalse(StocktakeRules.noteRequired(1000, 1000), "không lệch")
        assertFalse(StocktakeRules.noteRequired(999, 1000))
        // cả lô và từ 0
        assertTrue(StocktakeRules.noteRequired(0, 5), "đếm 0 khi tồn > 0")
        assertTrue(StocktakeRules.noteRequired(1, 0), "tồn 0 mà đếm > 0")
        assertFalse(StocktakeRules.noteRequired(0, 0))
        // biên nhỏ: tồn 7, lệch 0.7 không tồn tại; lệch 1 là 14.28% -> cần
        assertTrue(StocktakeRules.noteRequired(6, 7))
        assertTrue(StocktakeRules.noteRequired(10, 100), "10 trên 100 là lệch 90%")
        // không tràn số
        assertTrue(StocktakeRules.noteRequired(1, Long.MAX_VALUE))
        assertFalse(StocktakeRules.noteRequired(Long.MAX_VALUE, Long.MAX_VALUE))
        assertFalse(StocktakeRules.noteRequired(Long.MAX_VALUE - 1, Long.MAX_VALUE))
    }

    @Test
    fun `variance and percent are exact, null percent when the system quantity is zero`() {
        assertEquals(-100L, StocktakeRules.variance(900, 1000))
        assertEquals(BigDecimal("-10.00"), StocktakeRules.variancePercent(900, 1000))
        assertEquals(BigDecimal("10.10"), StocktakeRules.variancePercent(1101, 1000))
        assertEquals(BigDecimal("-33.33"), StocktakeRules.variancePercent(2, 3))
        assertEquals(BigDecimal("0.00"), StocktakeRules.variancePercent(5, 5))
        assertNull(StocktakeRules.variancePercent(5, 0))
        assertEquals(5L, StocktakeRules.variance(5, 0))
    }

    @Test
    fun `list and history filters have defaults, are validated and cap the page size`() {
        val d = StocktakeRequestParser.parseView(null, null, null, null, null)
        assertEquals(Triple(0, 50, null), Triple(d.page, d.size, d.counted))
        val q = StocktakeRequestParser.parseView("false", "4", "TRUE", "2", "100")
        assertEquals(false, q.counted)
        assertEquals(true, q.hasVariance)
        assertEquals(4L, q.skuId)
        assertEquals(listOf("counted", "hasVariance", "page", "size", "skuId"), fields { StocktakeRequestParser.parseView("x", "0", "1", "-1", "101") })
        val h = StocktakeRequestParser.parseHistory("7", "1", "10")
        assertEquals(Triple(7L, 1, 10), Triple(h.lotId, h.page, h.size))
        assertEquals(listOf("lotId", "page", "size"), fields { StocktakeRequestParser.parseHistory("abc", "-1", "0") })
    }

    @Test
    fun `create hash is versioned, ignores SKU order and requestId, and changes with the reason or the SKU set`() {
        val a = StocktakeRequestParser.parseCreate(create(skuIds = listOf(3L, 1L)))
        val h = StocktakePayload.hashCreate(a)
        assertTrue(h.startsWith("v1:") && h.length == 3 + 64, h)
        assertEquals(h, StocktakePayload.hashCreate(StocktakeRequestParser.parseCreate(create(requestId = UUID.randomUUID().toString(), skuIds = listOf(1L, 3L)))))
        assertNotEquals(h, StocktakePayload.hashCreate(StocktakeRequestParser.parseCreate(create(reason = "kiem ke khac", skuIds = listOf(3L, 1L)))))
        assertNotEquals(h, StocktakePayload.hashCreate(StocktakeRequestParser.parseCreate(create(skuIds = listOf(1L, 3L, 4L)))))
        assertEquals("""{"v":1,"op":"STOCKTAKE_CREATE","reason":"kiem ke dinh ky","skuIds":[1,3]}""", StocktakePayload.canonicalCreate(a))
    }
}
