package com.smartinventory.inventory

import com.smartinventory.support.ApiFixture
import com.smartinventory.support.SharedCluster
import com.smartinventory.support.TestHttp
import com.smartinventory.support.TestSecrets
import com.smartinventory.support.appProperties
import com.smartinventory.support.jsonLong
import com.smartinventory.support.jsonString
import com.smartinventory.support.scalarLong
import org.junit.jupiter.api.Test
import org.springframework.boot.test.context.SpringBootTest
import org.springframework.boot.test.web.server.LocalServerPort
import org.springframework.test.context.DynamicPropertyRegistry
import org.springframework.test.context.DynamicPropertySource
import java.net.http.HttpResponse
import java.util.UUID
import kotlin.test.assertContains
import kotlin.test.assertEquals
import kotlin.test.assertFalse

/** Duyệt và ghi sổ kiểm kê (3.4.3): điều kiện duyệt, chênh lệch vào sổ cái, hồi tố, tồn lịch sử, replay, audit (database `si_stk_apr`). */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class StocktakeApprovalIT {
    companion object {
        private const val DB = "si_stk_apr"
        private val SECRET = TestSecrets.jwtSecret()

        @JvmStatic
        @DynamicPropertySource
        fun properties(registry: DynamicPropertyRegistry) {
            val c = SharedCluster.cluster
            c.createDatabase(DB)
            appProperties(c, DB, SECRET).forEach { (k, v) -> registry.add(k) { v } }
        }
    }

    @LocalServerPort
    private var port: Int = 0
    private val f by lazy { ApiFixture(SharedCluster.cluster, DB, TestHttp(port)) }
    private val ib by lazy { InboundKit(f) }
    private val k by lazy { IssueKit(f, ib) }
    private val rv by lazy { ReversalKit(f, ib, k) }
    private val st by lazy { StocktakeKit(f, ib, k, rv) }

    private fun code(r: HttpResponse<String>) = jsonString(r.body(), "code")

    private fun stocked(vararg lots: Pair<String, Long>): TestSku {
        val s = ib.sku()
        lots.forEach { k.receive(s, it.second, it.first) }
        return s
    }

    private fun lotQty(lotId: Long): Long = k.lotBalance(lotId)
    private fun invariants() = assertEquals(emptyList<String>(), f.admin().use { LedgerInvariants.violations(it) })

    @Test
    fun `approval posts only the differences at each counted_at, keeps equal lines out of the ledger, and writes one APPROVE and one POST audit`() {
        val s1 = stocked("A" to 100L, "B" to 50L)
        val s2 = stocked("A" to 1000L)
        val id = st.created(f.token("MANAGER"), s1, s2)
        val a1 = k.lotId(s1, "A")
        val b1 = k.lotId(s1, "B")
        val a2 = k.lotId(s2, "A")
        val staff = f.token("STAFF")
        st.counted(staff, id, s1, a1, 100)
        st.counted(staff, id, s1, b1, 40, note = "hao hut khi pha")
        st.counted(staff, id, s2, a2, 1100)

        val r = st.approve(f.token("MANAGER"), id, reason = "da doi chieu bang tay")
        assertEquals(200, r.statusCode(), r.body())
        assertEquals("POSTED", jsonString(r.body(), "status"))
        assertEquals(2L, st.movementsOf(id))
        assertEquals(listOf(b1 to -10L, a2 to 100L), st.deltas(id))
        assertEquals(140L, ib.balance(s1))
        assertEquals(1100L, ib.balance(s2))
        assertEquals(
            0L,
            f.admin().use {
                it.scalarLong(
                    "SELECT count(*) FROM stock_movements m JOIN stocktake_lines l ON l.document_id = m.document_id AND l.lot_id = m.lot_id " +
                        "WHERE m.document_id = ? AND m.occurred_at <> l.counted_at",
                    id,
                )
            },
            "biến động kiểm kê có occurred_at = counted_at của dòng",
        )
        assertEquals("POSTED", rv.status(id))
        assertEquals(1L, f.audits("APPROVE", "document", id))
        assertEquals(1L, f.audits("POST", "document", id))
        assertContains(f.auditDetail("APPROVE", "document", id), "da doi chieu bang tay")

        val sum = st.section(r.body(), "summary")
        assertEquals(3L, jsonLong(sum, "lines"))
        assertEquals(2L, jsonLong(sum, "adjusted"))
        assertEquals(1L, jsonLong(sum, "unchanged"))
        assertEquals(1L, jsonLong(sum, "increasedLines"))
        assertEquals(1L, jsonLong(sum, "decreasedLines"))
        assertContains(r.body(), "\"increaseBaseQty\":100")
        assertContains(r.body(), "\"decreaseBaseQty\":10")
        assertFalse(r.body().contains("\"increase\":") || r.body().contains("\"decrease\":"), "không có tổng số lượng chung giữa các SKU")
        assertContains(r.body(), "\"driftQty\":0")
        assertContains(r.body(), "\"reason\":\"da doi chieu bang tay\"")

        val v = st.view(f.token("STAFF"), id)
        assertContains(v.body(), "\"status\":\"POSTED\"")
        assertContains(v.body(), "\"approval\":{")
        assertEquals(409, st.count(staff, id, a1, 100, s1.baseUnit).statusCode())
        assertEquals("STATE_CONFLICT", code(rv.cancel(f.token("MANAGER"), id)))
        assertEquals("REVERSAL_NOT_ALLOWED", code(rv.request(f.token("MANAGER"), id)))
        invariants()
    }

    @Test
    fun `a stocktake without any difference is approved - POSTED, no movement, audit written, and the stocktake barrier still applies`() {
        val s = stocked("A" to 100L)
        val id = st.created(f.token("MANAGER"), s)
        st.counted(f.token("STAFF"), id, s, k.lotId(s, "A"), 100)
        val before = st.ledger()

        val r = st.approve(f.token("OWNER"), id)
        assertEquals(200, r.statusCode(), r.body())
        assertEquals("POSTED", rv.status(id))
        assertEquals(0L, st.movementsOf(id))
        assertEquals(before, st.ledger())
        assertEquals(1L, f.audits("APPROVE", "document", id))
        assertEquals(1L, f.audits("POST", "document", id))
        assertEquals(0L, jsonLong(st.section(r.body(), "summary"), "adjusted"))
        assertContains(r.body(), "\"adjustments\":[]")

        val back = ib.post("MANAGER", "/api/receipts", ib.body(ib.line(s, 1, unit = s.baseUnit, lot = "Z", exp = k.today(60)), extra = mapOf("occurredAt" to k.ago(0, 5).toString())))
        assertEquals(422, back.statusCode(), "ghi lùi trước mốc kiểm kê đã duyệt bị chặn: ${back.body()}")
        invariants()
    }

    @Test
    fun `approval needs every line counted and every stocked lot listed - null is never treated as zero`() {
        val s = stocked("A" to 100L, "B" to 100L)
        val id = st.created(f.token("MANAGER"), s)
        val a = k.lotId(s, "A")
        val b = k.lotId(s, "B")
        val staff = f.token("STAFF")
        st.counted(staff, id, s, a, 100)
        val before = st.ledger()

        val r = st.approve(f.token("MANAGER"), id)
        assertEquals(409, r.statusCode(), r.body())
        assertEquals("STOCKTAKE_INCOMPLETE", code(r))
        assertContains(r.body(), "\"uncountedTotal\":1")
        assertContains(r.body(), "\"lotId\":$b")
        assertEquals("DRAFT", rv.status(id))
        assertEquals(before, st.ledger(), "lô B chưa đếm không bị coi là 0")
        assertEquals(null, st.countOf(id, b))

        st.counted(staff, id, s, b, 100)
        k.receive(s, 40, "N")
        val unlisted = st.approve(f.token("MANAGER"), id)
        assertEquals(409, unlisted.statusCode(), unlisted.body())
        assertEquals("STOCKTAKE_INCOMPLETE", code(unlisted))
        assertContains(unlisted.body(), "\"unlistedTotal\":1")
        assertContains(unlisted.body(), "\"lotId\":${k.lotId(s, "N")}")
        assertEquals(0L, st.movementsOf(id))

        st.counted(staff, id, s, k.lotId(s, "N"), 40)
        assertEquals(200, st.approve(f.token("MANAGER"), id).statusCode())
        invariants()
    }

    @Test
    fun `whoever counted a line may not approve, even if the count was overwritten, while the creator who never counted may`() {
        val s = stocked("A" to 100L)
        val lot = k.lotId(s, "A")
        val m1 = rv.user("MANAGER")
        val m2 = rv.user("MANAGER")
        val owner = rv.user("OWNER")
        val id = jsonLong(st.create(m1.token, listOf(s.id)).body(), "id")
        st.counted(m1.token, id, s, lot, 100)
        st.counted(m2.token, id, s, lot, 100)

        val self = st.approve(m1.token, id)
        assertEquals(403, self.statusCode(), "m1 (đồng thời là người tạo) đã đếm rồi bị ghi đè: ${self.body()}")
        assertEquals("PERMISSION_DENIED", code(self))
        assertEquals("PERMISSION_DENIED", code(st.approve(m2.token, id)))
        assertEquals("DRAFT", rv.status(id))
        assertEquals(0L, f.audits("APPROVE", "document", id))
        assertEquals(200, st.approve(owner.token, id).statusCode(), "người chưa từng đếm duyệt được")
    }

    @Test
    fun `permissions, validation and state errors`() {
        val s = stocked("A" to 100L)
        val lot = k.lotId(s, "A")
        val id = st.created(f.token("MANAGER"), s)
        st.counted(f.token("STAFF"), id, s, lot, 100)

        assertEquals("FORBIDDEN", code(st.approve(f.token("STAFF"), id)))
        assertEquals(403, st.approve(f.token("STAFF"), id).statusCode())
        assertEquals(401, f.http.send("POST", "/api/stocktakes/$id/approve", "{}", null).statusCode())
        assertEquals(404, st.approve(f.token("MANAGER"), 99_999_999L).statusCode())
        assertEquals(404, st.approve(f.token("MANAGER"), k.receive(ib.sku(), 1, "A")).statusCode(), "không phải phiếu kiểm kê")

        for (bad in listOf(null, "", "ab", "x".repeat(201))) {
            val r = st.approve(f.token("MANAGER"), id, reason = bad)
            assertEquals(422, r.statusCode(), "reason=$bad: ${r.body()}")
            assertContains(r.body(), "reason")
        }
        val noRid = f.http.send("POST", "/api/stocktakes/$id/approve", "{\"reason\":\"da doi chieu\"}", f.token("MANAGER"))
        assertEquals(422, noRid.statusCode())
        assertContains(noRid.body(), "requestId")
        assertEquals("DRAFT", rv.status(id))

        assertEquals(200, st.approve(f.token("MANAGER"), id).statusCode())
        val again = st.approve(f.token("MANAGER"), id)
        assertEquals(409, again.statusCode(), "requestId mới trên đợt đã duyệt: ${again.body()}")
        assertEquals("STATE_CONFLICT", code(again))

        val cancelled = st.created(f.token("MANAGER"), stocked("A" to 5L))
        assertEquals(200, rv.cancel(f.token("MANAGER"), cancelled).statusCode())
        assertEquals("STATE_CONFLICT", code(st.approve(f.token("MANAGER"), cancelled)))
    }

    @Test
    fun `replay returns the original response, adds no ledger or audit, and conflicts on different content, actor or operation`() {
        val s = stocked("A" to 100L)
        val lot = k.lotId(s, "A")
        val id = st.created(f.token("MANAGER"), s)
        val countRid = UUID.randomUUID()
        assertEquals(201, st.count(f.token("STAFF"), id, lot, 80, s.baseUnit, countRid, "thieu hang").statusCode())
        val rid = UUID.randomUUID()
        val first = st.approve(f.token("MANAGER"), id, rid, "da doi chieu thuc te")
        assertEquals(200, first.statusCode(), first.body())
        val ledger = st.ledger()
        val movements = st.movementsOf(id)

        k.receive(s, 500, "Q")
        assertEquals(201, k.issue("STAFF", k.line(s, 50)).statusCode())
        val ledgerAfterOthers = st.ledger()
        val again = st.approve(f.token("MANAGER"), id, rid, "da doi chieu thuc te")
        assertEquals(200, again.statusCode(), again.body())
        assertEquals("true", again.headers().firstValue("Idempotent-Replayed").orElse(""))
        assertEquals(first.body(), again.body(), "replay đọc lại dữ liệu đã ghi, không tính lại drift theo tồn hiện tại")
        assertEquals(ledgerAfterOthers, st.ledger())
        assertEquals(movements, st.movementsOf(id))
        assertEquals(1L, f.audits("APPROVE", "document", id))
        assertEquals(1L, f.audits("POST", "document", id))
        assertEquals(ledger.substringBefore('/').toLong() + 2, ledgerAfterOthers.substringBefore('/').toLong(), "chỉ hai phiếu nhập/xuất của test, không có gì từ replay")

        val other = st.created(f.token("MANAGER"), stocked("A" to 10L))
        for (x in listOf(
            st.approve(f.token("MANAGER"), id, rid, "ly do khac hoan toan"),
            st.approve(f.token("OWNER"), id, rid, "da doi chieu thuc te"),
            st.approve(f.token("MANAGER"), other, rid, "da doi chieu thuc te"),
            st.approve(f.token("MANAGER"), other, countRid),
        )) {
            assertEquals(409, x.statusCode(), x.body())
            assertEquals("IDEMPOTENCY_CONFLICT", code(x))
        }
        assertEquals("DRAFT", rv.status(other))
        invariants()
    }

    @Test
    fun `driftQty is the stock right before posting minus systemQty, stored at approval and never recomputed`() {
        val s = stocked("A" to 100L)
        val lot = k.lotId(s, "A")
        val id = st.created(f.token("MANAGER"), s)
        st.counted(f.token("STAFF"), id, s, lot, 80, note = "thieu 20 chai")
        assertEquals(201, k.issue("STAFF", k.line(s, 30)).statusCode())
        assertEquals(70L, lotQty(lot))

        val r = st.approve(f.token("MANAGER"), id)
        assertEquals(200, r.statusCode(), r.body())
        assertEquals(listOf(lot to -20L), st.deltas(id))
        assertEquals(50L, lotQty(lot))
        assertContains(r.body(), "\"systemQty\":100")
        assertContains(r.body(), "\"countedQty\":80")
        assertContains(r.body(), "\"delta\":-20")
        assertContains(r.body(), "\"preQty\":70")
        assertContains(r.body(), "\"driftQty\":-30")

        k.receive(s, 900, "A")
        val v = st.approve(f.token("MANAGER"), id, UUID.randomUUID())
        assertEquals("STATE_CONFLICT", code(v))
        assertContains(f.auditDetail("APPROVE", "document", id), "\"preQty\": 70")
    }

    @Test
    fun `a backdated movement after counting blocks the approval until the line is counted again`() {
        val s = stocked("A" to 100L)
        val lot = k.lotId(s, "A")
        val id = st.created(f.token("MANAGER"), s)
        val staff = f.token("STAFF")
        st.counted(staff, id, s, lot, 100)
        k.receive(s, 5, "A", at = k.ago(0, 30))

        val r = st.approve(f.token("MANAGER"), id)
        assertEquals(409, r.statusCode(), r.body())
        assertEquals("STOCKTAKE_RETROACTIVE", code(r))
        assertContains(r.body(), "\"lotId\":$lot")
        assertEquals("DRAFT", rv.status(id))
        assertEquals(0L, st.movementsOf(id))

        st.counted(staff, id, s, lot, 105)
        assertEquals(200, st.approve(f.token("MANAGER"), id).statusCode())
        assertEquals(105L, lotQty(lot))
        invariants()
    }

    @Test
    fun `an adjustment that makes a past stock level negative is refused even when current stock stays non-negative, and recounting fixes it`() {
        val s = stocked("A" to 100L)
        val lot = k.lotId(s, "A")
        val id = st.created(f.token("MANAGER"), s)
        val staff = f.token("STAFF")
        st.counted(staff, id, s, lot, 50, note = "dem thieu 50")
        assertEquals(201, k.issue("STAFF", k.line(s, 80)).statusCode())
        k.receive(s, 100, "A")
        assertEquals(120L, lotQty(lot))
        val before = st.ledger()

        val r = st.approve(f.token("MANAGER"), id)
        assertEquals(409, r.statusCode(), r.body())
        assertEquals("STOCKTAKE_HISTORY_NEGATIVE", code(r))
        assertContains(r.body(), "\"lotId\":$lot")
        assertContains(r.body(), "\"running\":-30")
        assertEquals("DRAFT", rv.status(id))
        assertEquals(before, st.ledger(), "không ghi gì khi bị từ chối")
        assertEquals(0L, f.audits("APPROVE", "document", id))

        assertEquals("NOTE_REQUIRED", code(st.count(staff, id, lot, 70, s.baseUnit)))
        st.counted(staff, id, s, lot, 70, note = "dem lai sau khi nhap them")
        assertEquals(200, st.approve(f.token("MANAGER"), id).statusCode())
        assertEquals(70L, lotQty(lot))
        invariants()
    }

    @Test
    fun `a count that would push the current stock below zero is refused with a conflict, not a database error`() {
        val s = stocked("A" to 100L)
        val lot = k.lotId(s, "A")
        val id = st.created(f.token("MANAGER"), s)
        st.counted(f.token("STAFF"), id, s, lot, 0, note = "het hang tren ke")
        assertEquals(201, k.issue("STAFF", k.line(s, 60)).statusCode())
        val r = st.approve(f.token("MANAGER"), id)
        assertEquals(409, r.statusCode(), r.body())
        assertEquals("STOCKTAKE_HISTORY_NEGATIVE", code(r))
        assertContains(r.body(), "\"running\":-60")
        assertEquals(40L, lotQty(lot))
        assertEquals("DRAFT", rv.status(id))
    }

    @Test
    fun `history is checked per lot across SKUs - one bad lot refuses the whole approval and nothing of the other SKU is posted`() {
        val s1 = stocked("A" to 100L, "B" to 100L)
        val s2 = stocked("A" to 100L)
        val id = st.created(f.token("MANAGER"), s1, s2)
        val a1 = k.lotId(s1, "A")
        val b1 = k.lotId(s1, "B")
        val a2 = k.lotId(s2, "A")
        val staff = f.token("STAFF")
        st.counted(staff, id, s1, a1, 90)
        st.counted(staff, id, s1, b1, 100)
        st.counted(staff, id, s2, a2, 50, note = "dem thieu")
        assertEquals(201, k.issue("STAFF", k.line(s1, 5)).statusCode())
        assertEquals(201, k.issue("STAFF", k.line(s2, 80)).statusCode())
        k.receive(s2, 100, "A")
        val before = st.ledger()

        val r = st.approve(f.token("MANAGER"), id)
        assertEquals(409, r.statusCode(), r.body())
        assertEquals("STOCKTAKE_HISTORY_NEGATIVE", code(r))
        assertContains(r.body(), "\"total\":1")
        assertContains(r.body(), "\"lotId\":$a2,")
        assertFalse(r.body().contains("\"lotId\":$a1,"), "lô của SKU kia không vi phạm")
        assertEquals(0L, st.movementsOf(id))
        assertEquals(before, st.ledger())
    }

    @Test
    fun `movements sharing the same occurred_at are ordered by id when the history is checked`() {
        val s = ib.sku()
        val t = k.ago(2)
        k.receive(s, 100, "A", at = t)
        assertEquals(201, k.issue("MANAGER", k.line(s, 60), at = t).statusCode(), "xuất lùi cùng occurred_at, id lớn hơn phiếu nhập")
        k.receive(s, 10, "A")
        val lot = k.lotId(s, "A")
        assertEquals(50L, lotQty(lot))
        val id = st.created(f.token("MANAGER"), s)
        st.counted(f.token("STAFF"), id, s, lot, 45)
        val r = st.approve(f.token("MANAGER"), id)
        assertEquals(200, r.statusCode(), "tồn lịch sử luôn >= 0 theo (occurred_at, id): ${r.body()}")
        assertEquals(45L, lotQty(lot))
        invariants()
    }
}
