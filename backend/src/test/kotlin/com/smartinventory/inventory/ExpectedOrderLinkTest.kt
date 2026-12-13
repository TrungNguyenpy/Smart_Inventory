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

/** Parser và payload_hash của `lines[].expectedOrderId` (3.5.3b). Không cần Docker. */
class ExpectedOrderLinkTest {
    private fun line(order: Long?) = InboundLineRequest().apply { skuId = 1; unitId = 2; enteredQty = BigDecimal("3"); expectedOrderId = order }

    private fun request(vararg l: InboundLineRequest) = InboundRequest().apply { requestId = UUID.randomUUID().toString(); lines = l.toList() }

    private fun fields(block: () -> Unit): List<String> {
        val e = assertFailsWith<ApiException> { block() }
        assertEquals("VALIDATION_FAILED", e.code)
        return e.violations.map { it.field }
    }

    private fun cmd(order: Long?) = InboundCommand(
        InboundType.RECEIPT, null, null, null, false,
        listOf(InboundLine(0, 1, 2, BigDecimal("12"), "A", LocalDate.of(2027, 1, 1), BigDecimal("1.5"), order)),
    )

    @Test
    fun `receipts and previews keep the order id`() {
        val r = InboundRequestParser.parse(InboundType.RECEIPT, request(line(7), line(null)))
        assertEquals(listOf(7L, null), r.lines.map { it.expectedOrderId })
        val p = InboundRequestParser.parsePreview(PreviewRequest().apply { lines = listOf(line(9)) })
        assertEquals(9L, p.lines.single().expectedOrderId)
    }

    @Test
    fun `an order id must be positive`() {
        for (bad in listOf(0L, -1L)) {
            assertEquals(listOf("lines[0].expectedOrderId"), fields { InboundRequestParser.parse(InboundType.RECEIPT, request(line(bad))) })
        }
    }

    @Test
    fun `opening stock refuses an order id`() {
        val f = fields { InboundRequestParser.parse(InboundType.OPENING, request(line(null), line(5))) }
        assertEquals(listOf("lines[1].expectedOrderId"), f)
        assertNull(InboundRequestParser.parse(InboundType.OPENING, request(line(null))).lines.single().expectedOrderId)
    }

    @Test
    fun `a request without an order keeps the hash produced before 3_5_3b`() {
        // Giá trị ghim được tính bằng PayloadCanonicalizer của commit 5af69e8 (trước khi có expectedOrderId).
        assertEquals("v1:68a35672c463949c67445db960618d26705e0c82e2e5b3794089a6c2b091d036", PayloadCanonicalizer.hash(cmd(null)))
        assertTrue(!PayloadCanonicalizer.canonicalJson(cmd(null)).contains("expectedOrderId"))
    }

    @Test
    fun `the order id is part of the payload`() {
        assertNotEquals(PayloadCanonicalizer.hash(cmd(null)), PayloadCanonicalizer.hash(cmd(1)))
        assertNotEquals(PayloadCanonicalizer.hash(cmd(1)), PayloadCanonicalizer.hash(cmd(2)))
        assertEquals(PayloadCanonicalizer.hash(cmd(1)), PayloadCanonicalizer.hash(cmd(1)))
    }
}
