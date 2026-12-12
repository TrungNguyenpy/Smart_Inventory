package com.smartinventory.inventory

import com.smartinventory.error.ApiException
import org.junit.jupiter.api.Test
import java.time.Instant
import java.util.UUID
import kotlin.test.assertEquals
import kotlin.test.assertNotEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

/** Hình thức request duyệt, hash idempotency của STOCKTAKE_APPROVE và thuật toán tồn lịch sử sau điều chỉnh (thuần, không DB). */
class StocktakeApprovalParserTest {
    private val rid = "11111111-2222-3333-4444-555555555555"

    private fun approve(requestId: String? = rid, reason: String? = "da doi chieu thuc te") =
        StocktakeApproveRequest().also { it.requestId = requestId; it.reason = reason }

    private fun fields(block: () -> Unit): List<String> =
        try {
            block()
            emptyList()
        } catch (e: ApiException) {
            assertEquals("VALIDATION_FAILED", e.code)
            e.violations.map { it.field }.sorted()
        }

    private val t0 = Instant.parse("2026-12-12T10:00:00Z")
    private fun at(sec: Long) = t0.plusSeconds(sec)

    @Test
    fun `approve request is trimmed and validated per field`() {
        val c = StocktakeRequestParser.parseApprove(7, approve(reason = "  da doi chieu thuc te  "))
        assertEquals(7L, c.stocktakeId)
        assertEquals("da doi chieu thuc te", c.reason)
        assertEquals(UUID.fromString(rid), c.requestId)
        assertEquals(listOf("reason", "requestId"), fields { StocktakeRequestParser.parseApprove(7, approve(requestId = null, reason = null)) })
        assertEquals(listOf("requestId"), fields { StocktakeRequestParser.parseApprove(7, approve(requestId = "khong-phai-uuid")) })
        assertEquals(listOf("reason"), fields { StocktakeRequestParser.parseApprove(7, approve(reason = "ab")) })
        assertEquals(listOf("reason"), fields { StocktakeRequestParser.parseApprove(7, approve(reason = "   ")) })
        assertEquals(listOf("reason"), fields { StocktakeRequestParser.parseApprove(7, approve(reason = "x".repeat(201))) })
        StocktakeRequestParser.parseApprove(7, approve(reason = "x".repeat(200)))
    }

    @Test
    fun `approve hash covers op, stocktakeId and reason and never collides with the create hash`() {
        val a = StocktakeRequestParser.parseApprove(7, approve())
        assertEquals("""{"v":1,"op":"STOCKTAKE_APPROVE","stocktakeId":7,"reason":"da doi chieu thuc te"}""", StocktakePayload.canonicalApprove(a))
        val h = StocktakePayload.hashApprove(a)
        assertTrue(h.startsWith("v1:") && h.length == 3 + 64, h)
        assertEquals(h, StocktakePayload.hashApprove(StocktakeRequestParser.parseApprove(7, approve(requestId = "99999999-2222-3333-4444-555555555555"))), "requestId không thuộc payload")
        assertNotEquals(h, StocktakePayload.hashApprove(StocktakeRequestParser.parseApprove(8, approve())))
        assertNotEquals(h, StocktakePayload.hashApprove(StocktakeRequestParser.parseApprove(7, approve(reason = "ly do khac"))))
        val create = StocktakeRequestParser.parseCreate(StocktakeCreateRequest().also { it.requestId = rid; it.reason = "da doi chieu thuc te"; it.skuIds = listOf(7L) })
        assertNotEquals(h, StocktakePayload.hashCreate(create))
    }

    @Test
    fun `history after an adjustment is checked at every point, not only at the end`() {
        // 100 -> điều chỉnh -50 lúc 10s -> xuất 80 lúc 20s -> nhập 100 lúc 30s: cuối 70 nhưng giữa chừng -30.
        val moves = listOf(Movement(at(0), 1, 100), Movement(at(20), 2, -80), Movement(at(30), 3, 100))
        val bad = assertNotNull(StocktakeHistory.worstPoint(5, moves, StocktakeAdjustment(5, at(10), -50)))
        assertEquals(-30L, bad.running)
        assertEquals(at(20), bad.at)
        assertEquals(5L, bad.lotId)
        // Đếm lại tại 40s (sau mọi biến động): hợp lệ.
        assertNull(StocktakeHistory.worstPoint(5, moves, StocktakeAdjustment(5, at(40), -50)))
        // Điểm cuối (tồn hiện tại) âm cũng bị bắt: 100 - 100 (điều chỉnh) - 60 = -60.
        val last = assertNotNull(StocktakeHistory.worstPoint(5, listOf(Movement(at(0), 1, 100), Movement(at(20), 2, -60)), StocktakeAdjustment(5, at(10), -100)))
        assertEquals(-60L, last.running)
        // Báo điểm thấp nhất khi có nhiều điểm âm.
        val two = assertNotNull(StocktakeHistory.worstPoint(5, listOf(Movement(at(0), 1, 100), Movement(at(20), 2, -60), Movement(at(25), 3, -40)), StocktakeAdjustment(5, at(10), -50)))
        assertEquals(-50L, two.running)
    }

    @Test
    fun `movements with the same occurred_at are ordered by id and the adjustment goes after every existing movement at that instant`() {
        // Nhập (id 1) và xuất (id 2) cùng occurred_at: thứ tự id giữ tồn không âm; nếu xuất đứng trước nhập sẽ báo âm giả.
        assertNull(StocktakeHistory.worstPoint(1, listOf(Movement(at(0), 2, -60), Movement(at(0), 1, 100)), StocktakeAdjustment(1, at(10), -40)))
        // Điều chỉnh cùng thời điểm với một biến động đã có nằm SAU nó (id mới lớn hơn): 50 rồi -50 -> 0, không âm.
        assertNull(StocktakeHistory.worstPoint(1, listOf(Movement(at(5), 9, 50)), StocktakeAdjustment(1, at(5), -50)))
        // Cùng thời điểm, điều chỉnh nằm sau xuất đã có: 100 - 70 = 30, rồi -40 -> -10 (âm thật).
        val v = assertNotNull(StocktakeHistory.worstPoint(1, listOf(Movement(at(0), 1, 100), Movement(at(5), 2, -70)), StocktakeAdjustment(1, at(5), -40)))
        assertEquals(-10L, v.running)
        assertEquals(at(5), v.at)
        // Điều chỉnh dương không làm âm thêm; chỉ bắt tồn âm có sẵn.
        assertNull(StocktakeHistory.worstPoint(1, listOf(Movement(at(0), 1, 10)), StocktakeAdjustment(1, at(5), 5)))
        assertNotNull(StocktakeHistory.worstPoint(1, listOf(Movement(at(0), 1, -3)), StocktakeAdjustment(1, at(5), 1)))
        // Không có biến động nào, chỉ điều chỉnh âm: âm.
        assertEquals(-1L, StocktakeHistory.worstPoint(1, emptyList(), StocktakeAdjustment(1, at(1), -1))?.running)
    }
}
