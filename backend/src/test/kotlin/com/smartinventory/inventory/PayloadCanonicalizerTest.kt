package com.smartinventory.inventory

import org.junit.jupiter.api.Test
import java.math.BigDecimal
import java.time.LocalDate
import java.time.OffsetDateTime
import java.util.UUID
import kotlin.test.assertEquals
import kotlin.test.assertNotEquals
import kotlin.test.assertTrue

class PayloadCanonicalizerTest {
    private fun l(i: Int, sku: Long = 1, qty: String = "1", lot: String? = null, cost: String? = null, exp: LocalDate? = null) =
        InboundLine(i, sku, 2, BigDecimal(qty), lot, exp, cost?.let { BigDecimal(it) })

    private fun cmd(
        vararg lines: InboundLine,
        type: InboundType = InboundType.RECEIPT,
        at: OffsetDateTime? = null,
        note: String? = null,
        rid: UUID = UUID.randomUUID(),
        confirm: Boolean = false,
    ) = InboundCommand(type, rid, at, note, confirm, lines.toList())

    @Test
    fun `numerically equal quantities and costs hash the same`() {
        assertEquals(
            PayloadCanonicalizer.hash(cmd(l(0, qty = "12", cost = "1.5"))),
            PayloadCanonicalizer.hash(cmd(l(0, qty = "12.000", cost = "1.50"))),
        )
    }

    @Test
    fun `duplicate lines are never dropped and change the hash`() {
        assertNotEquals(PayloadCanonicalizer.hash(cmd(l(0))), PayloadCanonicalizer.hash(cmd(l(0), l(1))))
    }

    @Test
    fun `line order is part of the meaning`() {
        assertNotEquals(PayloadCanonicalizer.hash(cmd(l(0, sku = 1), l(1, sku = 2))), PayloadCanonicalizer.hash(cmd(l(0, sku = 2), l(1, sku = 1))))
    }

    @Test
    fun `type, occurredAt, note and every line field change the hash`() {
        val base = PayloadCanonicalizer.hash(cmd(l(0)))
        val at = OffsetDateTime.parse("2026-12-09T03:00:00Z")
        listOf(
            cmd(l(0), type = InboundType.OPENING),
            cmd(l(0), at = at),
            cmd(l(0), note = "x"),
            cmd(l(0, sku = 9)),
            cmd(l(0, qty = "2")),
            cmd(l(0, lot = "A")),
            cmd(l(0, cost = "1")),
            cmd(l(0, exp = LocalDate.of(2027, 1, 1))),
        ).forEach { assertNotEquals(base, PayloadCanonicalizer.hash(it)) }
    }

    @Test
    fun `absent occurredAt differs from an explicit one`() {
        val at = OffsetDateTime.parse("2026-12-09T03:00:00Z")
        assertNotEquals(PayloadCanonicalizer.hash(cmd(l(0))), PayloadCanonicalizer.hash(cmd(l(0), at = at)))
        assertEquals(PayloadCanonicalizer.hash(cmd(l(0), at = at)), PayloadCanonicalizer.hash(cmd(l(0), at = OffsetDateTime.parse("2026-12-09T10:00:00+07:00").withOffsetSameInstant(java.time.ZoneOffset.UTC))))
    }

    @Test
    fun `requestId and confirmLargeQuantity are not part of the payload`() {
        assertEquals(PayloadCanonicalizer.hash(cmd(l(0), confirm = false)), PayloadCanonicalizer.hash(cmd(l(0), confirm = true)))
    }

    @Test
    fun `hash is versioned sha256 hex and json escapes strings`() {
        val h = PayloadCanonicalizer.hash(cmd(l(0)))
        assertTrue(Regex("^v1:[0-9a-f]{64}$").matches(h), h)
        val j = PayloadCanonicalizer.canonicalJson(cmd(l(0, lot = "A\"B"), note = "dòng\n2"))
        assertTrue(j.contains("A\\\"B") && j.contains("\\u000a"), j)
    }
}
