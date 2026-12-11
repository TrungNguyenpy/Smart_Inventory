package com.smartinventory.inventory

import org.junit.jupiter.api.Test
import java.math.BigDecimal
import java.time.OffsetDateTime
import java.util.UUID
import kotlin.test.assertEquals
import kotlin.test.assertNotEquals
import kotlin.test.assertTrue

class WastePayloadTest {
    private fun cmd(vararg l: IssueLine, occurred: String? = null, reason: String? = "do vo") =
        WasteCommand(UUID.randomUUID(), occurred?.let { OffsetDateTime.parse(it) }, reason, l.toList())
    private fun line(i: Int = 0, sku: Long = 1, qty: String = "2", lot: Long = 7) = IssueLine(i, sku, 5, BigDecimal(qty), lot, null)

    @Test
    fun `hash has the v1 prefix and ignores requestId`() {
        val a = WastePayload.hash(cmd(line()))
        assertTrue(a.startsWith("v1:"))
        assertEquals(a, WastePayload.hash(cmd(line())))
    }

    @Test
    fun `equivalent numbers hash the same, different content does not`() {
        assertEquals(WastePayload.hash(cmd(line(qty = "1.50"))), WastePayload.hash(cmd(line(qty = "1.5"))))
        assertNotEquals(WastePayload.hash(cmd(line(qty = "1"))), WastePayload.hash(cmd(line(qty = "2"))))
        assertNotEquals(WastePayload.hash(cmd(line())), WastePayload.hash(cmd(line(), reason = "het han")))
        assertNotEquals(WastePayload.hash(cmd(line())), WastePayload.hash(cmd(line(), occurred = "2026-12-09T10:00:00Z")))
        assertNotEquals(WastePayload.hash(cmd(line(lot = 7))), WastePayload.hash(cmd(line(lot = 8))))
    }

    @Test
    fun `line order matters`() {
        assertNotEquals(
            WastePayload.hash(cmd(line(0, sku = 1), line(1, sku = 2))),
            WastePayload.hash(cmd(line(0, sku = 2), line(1, sku = 1))),
        )
    }

    @Test
    fun `a waste never hashes like an issue with the same lines`() {
        val w = cmd(line(lot = 7))
        val i = IssueCommand(w.requestId, null, "do vo", listOf(IssueLine(0, 1, 5, BigDecimal("2"), 7, "ly do ghi de")))
        assertNotEquals(WastePayload.hash(w), IssuePayload.hash(i))
        assertEquals("WASTE", WastePayload.DOC_TYPE)
        assertTrue(WastePayload.canonicalJson(w).contains("\"type\":\"WASTE\""))
    }

    @Test
    fun `special characters in the reason are escaped`() {
        val j = WastePayload.canonicalJson(cmd(line(), reason = "vo \"chai\"\n\\"))
        assertTrue(j.contains("vo \\\"chai\\\"\\u000a\\\\"), j)
    }
}
