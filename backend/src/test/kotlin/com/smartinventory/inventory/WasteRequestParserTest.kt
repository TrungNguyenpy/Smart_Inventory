package com.smartinventory.inventory

import com.smartinventory.error.ApiException
import org.junit.jupiter.api.Test
import java.math.BigDecimal
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertNull

class WasteRequestParserTest {
    private val rid = "123e4567-e89b-12d3-a456-426614174000"
    private fun line(f: WasteLineRequest.() -> Unit = {}) = WasteLineRequest().apply { skuId = 1; unitId = 2; enteredQty = BigDecimal("3"); lotId = 9; f() }
    private fun req(vararg l: WasteLineRequest, f: WasteRequest.() -> Unit = {}) = WasteRequest().apply { requestId = rid; reason = "do vo"; lines = l.toList(); f() }
    private fun fields(r: WasteRequest): List<String> =
        assertFailsWith<ApiException> { WasteRequestParser.parse(r) }.also { assertEquals("VALIDATION_FAILED", it.code) }.violations.map { it.field }

    @Test
    fun `valid request is normalized and carries no override reason`() {
        val c = WasteRequestParser.parse(req(line()) { reason = "  het han  "; occurredAt = "2026-12-09T10:00:00+07:00" })
        assertEquals("het han", c.reason)
        assertEquals("2026-12-09T03:00Z", c.occurredAt.toString())
        assertEquals(9L, c.lines[0].lotId)
        assertNull(c.lines[0].overrideReason)
        assertEquals(c.lines[0].lotId, c.asPlanCommand().lines[0].lotId)
    }

    @Test
    fun `reason is required and must be 3 to 200 characters`() {
        assertEquals(listOf("reason"), fields(req(line()) { reason = null }))
        assertEquals(listOf("reason"), fields(req(line()) { reason = "   " }))
        assertEquals(listOf("reason"), fields(req(line()) { reason = "ab" }))
        assertEquals(listOf("reason"), fields(req(line()) { reason = "x".repeat(201) }))
        WasteRequestParser.parse(req(line()) { reason = "x".repeat(200) })
        WasteRequestParser.parse(req(line()) { reason = "abc" })
    }

    @Test
    fun `every line must name its lot`() {
        assertEquals(listOf("lines[0].lotId"), fields(req(line { lotId = null })))
        assertEquals(listOf("lines[1].lotId"), fields(req(line(), line { lotId = null })))
    }

    @Test
    fun `fefo override reason does not apply to waste`() {
        assertEquals(listOf("lines[0].fefoOverrideReason"), fields(req(line { fefoOverrideReason = "ly do" })))
    }

    @Test
    fun `requestId, lines and quantities are validated`() {
        assertEquals(listOf("requestId"), fields(req(line()) { requestId = null }))
        assertEquals(listOf("requestId"), fields(req(line()) { requestId = "abc" }))
        assertEquals(listOf("lines"), fields(WasteRequest().apply { requestId = rid; reason = "do vo" }))
        assertEquals(listOf("lines[0].enteredQty"), fields(req(line { enteredQty = BigDecimal.ZERO })))
        assertEquals(listOf("lines[0].enteredQty"), fields(req(line { enteredQty = BigDecimal("-1") })))
        assertEquals(listOf("lines[0].enteredQty"), fields(req(line { enteredQty = BigDecimal("0.0000001") })))
        assertEquals(listOf("lines[0].skuId", "lines[0].unitId", "lines[0].lotId", "lines[0].enteredQty"), fields(req(WasteLineRequest())))
    }

    @Test
    fun `occurredAt must carry a time zone`() {
        assertEquals(listOf("occurredAt"), fields(req(line()) { occurredAt = "2026-12-09T10:00:00" }))
    }

    @Test
    fun `at most 200 lines`() {
        assertEquals(listOf("lines"), fields(req(*Array(201) { line() })))
        WasteRequestParser.parse(req(*Array(200) { line() }))
    }

    @Test
    fun `preview needs neither requestId nor reason but still needs lots`() {
        val c = WasteRequestParser.parsePreview(WastePreviewRequest().apply { lines = listOf(line()) })
        assertNull(c.requestId)
        assertNull(c.reason)
        val e = assertFailsWith<ApiException> { WasteRequestParser.parsePreview(WastePreviewRequest().apply { lines = listOf(line { lotId = null }) }) }
        assertEquals(listOf("lines[0].lotId"), e.violations.map { it.field })
    }
}
