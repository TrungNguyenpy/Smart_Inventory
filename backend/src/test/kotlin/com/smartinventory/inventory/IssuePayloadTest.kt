package com.smartinventory.inventory

import org.junit.jupiter.api.Test
import java.math.BigDecimal
import java.time.OffsetDateTime
import kotlin.test.assertEquals
import kotlin.test.assertNotEquals
import kotlin.test.assertTrue

class IssuePayloadTest {
    private fun cmd(vararg l: IssueLine, occurred: String? = null, note: String? = null) =
        IssueCommand(java.util.UUID.randomUUID(), occurred?.let { OffsetDateTime.parse(it) }, note, l.toList())
    private fun line(i: Int = 0, sku: Long = 1, qty: String = "2", lot: Long? = null, why: String? = null) =
        IssueLine(i, sku, 5, BigDecimal(qty), lot, why)

    @Test
    fun `hash has the v1 prefix and ignores requestId`() {
        val a = IssuePayload.hash(cmd(line()))
        val b = IssuePayload.hash(cmd(line()))
        assertTrue(a.startsWith("v1:"))
        assertEquals(a, b)
    }

    @Test
    fun `equivalent numbers hash the same, different content does not`() {
        assertEquals(IssuePayload.hash(cmd(line(qty = "1.50"))), IssuePayload.hash(cmd(line(qty = "1.5"))))
        assertNotEquals(IssuePayload.hash(cmd(line(qty = "1"))), IssuePayload.hash(cmd(line(qty = "2"))))
        assertNotEquals(IssuePayload.hash(cmd(line())), IssuePayload.hash(cmd(line(), note = "bar")))
        assertNotEquals(IssuePayload.hash(cmd(line())), IssuePayload.hash(cmd(line(), occurred = "2026-12-09T10:00:00Z")))
    }

    @Test
    fun `lot and override reason are part of the hash`() {
        val base = IssuePayload.hash(cmd(line(lot = 7, why = "ly do a")))
        assertNotEquals(base, IssuePayload.hash(cmd(line(lot = 8, why = "ly do a"))))
        assertNotEquals(base, IssuePayload.hash(cmd(line(lot = 7, why = "ly do b"))))
        assertNotEquals(base, IssuePayload.hash(cmd(line())))
    }

    @Test
    fun `line order matters and the hash differs from a receipt hash`() {
        assertNotEquals(IssuePayload.hash(cmd(line(sku = 1), line(1, sku = 2))), IssuePayload.hash(cmd(line(sku = 2), line(1, sku = 1))))
        assertTrue(IssuePayload.canonicalJson(cmd(line())).contains("\"type\":\"ISSUE\""))
    }

    @Test
    fun `strings are escaped`() {
        assertTrue(IssuePayload.canonicalJson(cmd(line(), note = "a\"b\n")).contains("\"a\\\"b\\u000a\""))
    }
}
