package com.smartinventory.inventory

import com.smartinventory.error.ApiException
import org.junit.jupiter.api.Test
import java.math.BigDecimal
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertNull
import kotlin.test.assertTrue

class IssueRequestParserTest {
    private val rid = "123e4567-e89b-12d3-a456-426614174000"
    private fun line(f: IssueLineRequest.() -> Unit = {}) = IssueLineRequest().apply { skuId = 1; unitId = 2; enteredQty = BigDecimal("3"); f() }
    private fun req(vararg l: IssueLineRequest, f: IssueRequest.() -> Unit = {}) = IssueRequest().apply { requestId = rid; lines = l.toList(); f() }
    private fun fields(r: IssueRequest): List<String> =
        assertFailsWith<ApiException> { IssueRequestParser.parse(r) }.also { assertEquals("VALIDATION_FAILED", it.code) }.violations.map { it.field }

    @Test
    fun `valid auto line is normalized`() {
        val c = IssueRequestParser.parse(req(line()) { occurredAt = "2026-12-09T10:00:00+07:00"; note = "  bar  " })
        assertEquals("bar", c.note)
        assertEquals("2026-12-09T03:00Z", c.occurredAt.toString())
        assertNull(c.lines[0].lotId)
        assertEquals(false, c.hasOverride)
    }

    @Test
    fun `explicit lot needs a reason of 3 to 200 characters`() {
        val c = IssueRequestParser.parse(req(line { lotId = 9; fefoOverrideReason = "  lo gan het han  " }))
        assertEquals("lo gan het han", c.lines[0].overrideReason)
        assertTrue(c.hasOverride)
        assertEquals(listOf("lines[0].fefoOverrideReason"), fields(req(line { lotId = 9 })))
        assertEquals(listOf("lines[0].fefoOverrideReason"), fields(req(line { lotId = 9; fefoOverrideReason = "ab" })))
        assertEquals(listOf("lines[0].fefoOverrideReason"), fields(req(line { lotId = 9; fefoOverrideReason = "x".repeat(201) })))
        IssueRequestParser.parse(req(line { lotId = 9; fefoOverrideReason = "x".repeat(200) }))
    }

    @Test
    fun `a reason without a lot is rejected`() {
        assertEquals(listOf("lines[0].fefoOverrideReason"), fields(req(line { fefoOverrideReason = "ly do" })))
    }

    @Test
    fun `requestId, lines and quantities are validated`() {
        assertEquals(listOf("requestId"), fields(req(line()) { requestId = null }))
        assertEquals(listOf("requestId"), fields(req(line()) { requestId = "abc" }))
        assertEquals(listOf("lines"), fields(IssueRequest().apply { requestId = rid }))
        assertEquals(listOf("lines[0].enteredQty"), fields(req(line { enteredQty = BigDecimal.ZERO })))
        assertEquals(listOf("lines[0].enteredQty"), fields(req(line { enteredQty = BigDecimal("0.0000001") })))
        assertEquals(listOf("lines[0].skuId", "lines[0].unitId", "lines[0].enteredQty"), fields(req(IssueLineRequest())))
    }

    @Test
    fun `occurredAt must carry a time zone and a note over 500 characters is rejected`() {
        assertEquals(listOf("occurredAt"), fields(req(line()) { occurredAt = "2026-12-09T10:00:00" }))
        assertEquals(listOf("note"), fields(req(line()) { note = "x".repeat(501) }))
    }

    @Test
    fun `preview needs no requestId and ignores nothing else`() {
        val c = IssueRequestParser.parsePreview(IssuePreviewRequest().apply { lines = listOf(line()) })
        assertNull(c.requestId)
        assertFailsWith<ApiException> { IssueRequestParser.parsePreview(IssuePreviewRequest()) }
    }
}
