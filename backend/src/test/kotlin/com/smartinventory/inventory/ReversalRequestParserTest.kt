package com.smartinventory.inventory

import com.smartinventory.error.ApiException
import org.junit.jupiter.api.Test
import java.util.UUID
import kotlin.test.assertEquals
import kotlin.test.assertNotEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue

/** Kiểm tra hình thức request đảo phiếu, hủy DRAFT, hash idempotency và quy tắc loại/trạng thái phiếu được đảo (thuần, không DB). */
class ReversalRequestParserTest {
    private val rid = "11111111-2222-3333-4444-555555555555"

    private fun fields(block: () -> Unit): List<String> =
        try {
            block()
            emptyList()
        } catch (e: ApiException) {
            assertEquals("VALIDATION_FAILED", e.code)
            e.violations.map { it.field }.sorted()
        }

    private fun req(requestId: String? = rid, documentId: Long? = 7, reason: String? = "nhap nham") =
        ReversalRequest().also { it.requestId = requestId; it.documentId = documentId; it.reason = reason }

    @Test
    fun `valid request is parsed and the reason is trimmed`() {
        val c = ReversalRequestParser.parse(req(reason = "  nhap nham NCC  "))
        assertEquals(UUID.fromString(rid), c.requestId)
        assertEquals(7L, c.documentId)
        assertEquals("nhap nham NCC", c.reason)
    }

    @Test
    fun `request validation reports every offending field`() {
        assertEquals(listOf("documentId", "reason", "requestId"), fields { ReversalRequestParser.parse(req(null, null, null)) })
        assertEquals(listOf("requestId"), fields { ReversalRequestParser.parse(req(requestId = "abc")) })
        assertEquals(listOf("documentId"), fields { ReversalRequestParser.parse(req(documentId = 0)) })
        assertEquals(listOf("reason"), fields { ReversalRequestParser.parse(req(reason = "  ab ")) })
        assertEquals(listOf("reason"), fields { ReversalRequestParser.parse(req(reason = "x".repeat(201))) })
        assertEquals(emptyList<String>(), fields { ReversalRequestParser.parse(req(reason = "x".repeat(200))) })
    }

    @Test
    fun `approve and cancel require a reason, approve also a requestId`() {
        val a = ReversalApproveRequest().also { it.requestId = rid; it.reason = " dung " }
        assertEquals("dung", ReversalRequestParser.parseApprove(9, a).reason)
        assertEquals(listOf("reason", "requestId"), fields { ReversalRequestParser.parseApprove(9, ReversalApproveRequest()) })
        assertEquals(listOf("reason"), fields { ReversalRequestParser.parseCancel(9, CancelRequest()) })
        assertEquals(listOf("reason"), fields { ReversalRequestParser.parseCancel(9, CancelRequest().also { it.reason = "  " }) })
        assertEquals("tu choi", ReversalRequestParser.parseCancel(9, CancelRequest().also { it.reason = "tu choi" }).reason)
    }

    @Test
    fun `request and approve hashes are versioned, stable and never collide with each other`() {
        val r = ReversalCommand(UUID.fromString(rid), 7, "nhap nham")
        val a = ReversalApproveCommand(UUID.fromString(rid), 7, "nhap nham")
        val h = ReversalPayload.hashRequest(r)
        assertTrue(h.startsWith("v1:") && h.length == 3 + 64, h)
        assertEquals(h, ReversalPayload.hashRequest(ReversalCommand(UUID.randomUUID(), 7, "nhap nham")), "requestId không thuộc hash")
        assertNotEquals(h, ReversalPayload.hashApprove(a), "cùng số và lý do nhưng khác thao tác")
        assertNotEquals(h, ReversalPayload.hashRequest(ReversalCommand(r.requestId, 8, "nhap nham")))
        assertNotEquals(h, ReversalPayload.hashRequest(ReversalCommand(r.requestId, 7, "nhap nham khac")))
        assertEquals("""{"v":1,"op":"REVERSAL_REQUEST","documentId":7,"reason":"nhap nham"}""", ReversalPayload.canonicalRequest(r))
    }

    @Test
    fun `only posted opening, receipt, issue and waste can be reversed`() {
        for (t in listOf("OPENING", "RECEIPT", "ISSUE", "WASTE")) assertNull(ReversalRules.blockReason(t, "POSTED"), t)
        assertTrue(ReversalRules.blockReason("REVERSAL", "POSTED")!!.contains("phiếu đảo"))
        assertTrue(ReversalRules.blockReason("STOCKTAKE", "POSTED")!!.contains("kiểm kê"))
        assertTrue(ReversalRules.blockReason("RECEIPT", "REVERSED")!!.contains("một lần"))
        assertTrue(ReversalRules.blockReason("RECEIPT", "DRAFT")!!.contains("DRAFT"))
        assertTrue(ReversalRules.blockReason("ISSUE", "CANCELLED")!!.contains("CANCELLED"))
    }
}
