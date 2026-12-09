package com.smartinventory.inventory

import com.smartinventory.error.ApiException
import org.junit.jupiter.api.Test
import java.math.BigDecimal
import java.time.LocalDate
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertNull
import kotlin.test.assertTrue

class InboundRequestParserTest {
    private val rid = "123e4567-e89b-12d3-a456-426614174000"

    private fun line(f: InboundLineRequest.() -> Unit = {}) = InboundLineRequest().apply { skuId = 1; unitId = 2; enteredQty = BigDecimal("3"); f() }
    private fun req(vararg l: InboundLineRequest, f: InboundRequest.() -> Unit = {}) =
        InboundRequest().apply { requestId = rid; lines = l.toList(); f() }

    private fun fields(r: InboundRequest, type: InboundType = InboundType.RECEIPT): List<String> =
        assertFailsWith<ApiException> { InboundRequestParser.parse(type, r) }.also { assertEquals("VALIDATION_FAILED", it.code) }.violations.map { it.field }

    @Test
    fun `valid request is normalized`() {
        val c = InboundRequestParser.parse(
            InboundType.RECEIPT,
            req(line { lotCode = " L-1 "; expiryDate = "2027-01-31"; unitCost = BigDecimal("1.5") }) { occurredAt = "2026-12-09T10:00:00+07:00"; note = "  ghi chú  " },
        )
        assertEquals("L-1", c.lines[0].lotCode)
        assertEquals(LocalDate.of(2027, 1, 31), c.lines[0].expiryDate)
        assertEquals("2026-12-09T03:00Z", c.occurredAt.toString())
        assertEquals("ghi chú", c.note)
        assertEquals(false, c.confirmLarge)
    }

    @Test
    fun `requestId is required and must be a UUID`() {
        assertEquals(listOf("requestId"), fields(req(line()) { requestId = null }))
        assertEquals(listOf("requestId"), fields(req(line()) { requestId = "abc" }))
    }

    @Test
    fun `lines are required and capped`() {
        assertEquals(listOf("lines"), fields(InboundRequest().apply { requestId = rid }))
        assertEquals(listOf("lines"), fields(req(*Array(InboundRequestParser.MAX_LINES + 1) { line() })))
    }

    @Test
    fun `violations carry per line paths`() {
        val f = fields(req(line(), line { skuId = null; enteredQty = BigDecimal.ZERO; expiryDate = "31/01/2027"; unitCost = BigDecimal("-1"); lotCode = "-x" }))
        assertTrue(f.containsAll(listOf("lines[1].skuId", "lines[1].enteredQty", "lines[1].expiryDate", "lines[1].unitCost", "lines[1].lotCode")), f.toString())
    }

    @Test
    fun `occurredAt without offset is rejected`() {
        assertEquals(listOf("occurredAt"), fields(req(line()) { occurredAt = "2026-12-09T10:00:00" }))
    }

    @Test
    fun `quantity and cost precision limits`() {
        assertEquals(listOf("lines[0].enteredQty"), fields(req(line { enteredQty = BigDecimal("0.1234567") })))
        assertEquals(listOf("lines[0].unitCost"), fields(req(line { unitCost = BigDecimal("0.1234567") })))
    }

    @Test
    fun `duplicate lines are kept, never merged`() {
        val c = InboundRequestParser.parse(InboundType.RECEIPT, req(line(), line()))
        assertEquals(2, c.lines.size)
        assertEquals(listOf(0, 1), c.lines.map { it.index })
    }

    @Test
    fun `preview ignores lot and cost and needs no requestId`() {
        val p = PreviewRequest().apply { lines = listOf(line { lotCode = "bad lot!"; unitCost = BigDecimal("9") }) }
        val c = InboundRequestParser.parsePreview(p)
        assertNull(c.lines[0].lotCode)
        assertNull(c.lines[0].unitCost)
        assertNull(c.requestId)
    }
}
