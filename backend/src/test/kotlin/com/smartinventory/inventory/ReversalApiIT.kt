package com.smartinventory.inventory

import com.smartinventory.support.ApiFixture
import com.smartinventory.support.SharedCluster
import com.smartinventory.support.TestHttp
import com.smartinventory.support.TestSecrets
import com.smartinventory.support.appProperties
import com.smartinventory.support.jsonLong
import com.smartinventory.support.jsonString
import com.smartinventory.support.scalarBool
import com.smartinventory.support.scalarLong
import org.junit.jupiter.api.Test
import org.springframework.boot.test.context.SpringBootTest
import org.springframework.boot.test.web.server.LocalServerPort
import org.springframework.test.context.DynamicPropertyRegistry
import org.springframework.test.context.DynamicPropertySource
import kotlin.test.assertContains
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

/** Đảo phiếu (3.4.1): bốn loại phiếu, tồn, lô hết hạn, mốc kiểm kê, quyền, điều kiện đảo, tra cứu (database `si_rev`). */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class ReversalApiIT {
    companion object {
        private const val DB = "si_rev"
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

    /** Đối tượng JSON lồng `"name":{...}` (một cấp) chứa đủ các đoạn [parts], không phụ thuộc thứ tự trường. */
    private fun assertRef(body: String, name: String, vararg parts: String) {
        val obj = Regex("\"" + name + "\":\\{([^{}]*(\\{[^{}]*\\})?[^{}]*)\\}").find(body)?.value ?: error("không có '$name' trong $body")
        for (p in parts) assertContains(obj, p)
    }

    @Test
    fun `receipt reversal - request is a DRAFT without movements, another manager approves, stock and ledger are restored`() {
        val a = rv.user("MANAGER")
        val b = rv.user("MANAGER")
        val s = ib.sku()
        val rec = k.receive(s, 500, "A")
        val lot = k.lotId(s, "A")

        val req = rv.request(a.token, rec, reason = "nhap nham NCC")
        assertEquals(201, req.statusCode(), req.body())
        val rev = jsonLong(req.body(), "id")
        assertEquals("/api/documents/$rev", req.headers().firstValue("Location").orElse(""))
        assertEquals("REVERSAL", jsonString(req.body(), "type"))
        assertEquals("DRAFT", jsonString(req.body(), "status"))
        assertEquals("nhap nham NCC", jsonString(req.body(), "reason"))
        assertEquals(rec, jsonLong(req.body(), "reversesDocumentId"))
        assertEquals(0L, rv.movementsOf(rev))
        assertEquals("POSTED", rv.status(rec))
        assertEquals(500L, k.lotBalance(lot))
        assertEquals(1L, rv.audits(DocumentAudit.REQUEST_REVERSAL, rev))
        val original = f.http.send("GET", "/api/documents/$rec", null, f.token("STAFF")).body()
        assertRef(original, "reversal", "\"id\":$rev", "\"status\":\"DRAFT\"")

        val ap = rv.approve(b.token, rev, reason = "da doi chieu hoa don")
        assertEquals(200, ap.statusCode(), ap.body())
        assertEquals("POSTED", jsonString(ap.body(), "status"))
        assertEquals("REVERSED", rv.status(rec))
        assertEquals(listOf(lot to -500L), rv.deltas(rev))
        assertEquals(0L, k.lotBalance(lot))
        f.admin().use {
            assertTrue(it.scalarBool("SELECT occurred_at = posted_at AND posted_by = ? FROM documents WHERE id = ?", b.id, rev), "ghi sổ tại thời điểm duyệt")
        }
        assertEquals(1L, rv.audits("POST", rev))
        assertEquals(1L, rv.audits(DocumentAudit.APPROVE, rev))
        assertContains(f.auditDetail(DocumentAudit.APPROVE, "document", rev), "da doi chieu hoa don")
        val view = f.http.send("GET", "/api/documents/$rev", null, f.token("STAFF")).body()
        assertRef(view, "decision", "\"action\":\"APPROVE\"", "da doi chieu hoa don", "\"id\":${b.id}")
        assertRef(f.http.send("GET", "/api/documents/$rec", null, f.token("STAFF")).body(), "reversal", "\"id\":$rev", "\"status\":\"POSTED\"")
    }

    @Test
    fun `opening reversal by owner request and manager approval removes the opening stock`() {
        val s = ib.sku()
        val r = ib.post("MANAGER", "/api/openings", ib.body(ib.line(s, 300, unit = s.baseUnit, lot = "OP", exp = k.today(30))))
        assertEquals(201, r.statusCode(), r.body())
        val op = jsonLong(r.body(), "id")
        val rev = rv.requested(f.token("OWNER"), op)
        val ap = rv.approve(f.token("MANAGER"), rev)
        assertEquals(200, ap.statusCode(), ap.body())
        assertEquals("REVERSED", rv.status(op))
        assertEquals(0L, ib.balance(s))
    }

    @Test
    fun `issue reversal returns stock to the exact original lots including an expired lot, and drops out of daily consumption`() {
        val s = ib.sku()
        // Lô E hết hạn hôm qua: nhập lùi 40 giờ (ngày nghiệp vụ <= hôm qua) và xuất lùi 39 giờ khi còn hạn.
        k.receive(s, 100, "E", exp = k.today(-1), at = k.ago(40))
        k.receive(s, 100, "F", exp = k.today(20), at = k.ago(40))
        val e = k.lotId(s, "E")
        val fl = k.lotId(s, "F")
        val iss = k.issue("MANAGER", k.line(s, 150), at = k.ago(39))
        assertEquals(201, iss.statusCode(), iss.body())
        val issue = jsonLong(iss.body(), "id")
        assertEquals(listOf(e to -100L, fl to -50L), rv.deltas(issue))
        val consumed = { f.admin().use { it.scalarLong("SELECT coalesce(sum(qty), 0) FROM v_daily_consumption WHERE sku_id = ?", s.id) } }
        assertEquals(150L, consumed())

        val rev = rv.requested(f.token("OWNER"), issue)
        val ap = rv.approve(f.token("MANAGER"), rev)
        assertEquals(200, ap.statusCode(), ap.body())
        assertEquals(listOf(e to 100L, fl to 50L), rv.deltas(rev))
        assertEquals(100L, k.lotBalance(e), "trả về đúng lô đã hết hạn")
        assertEquals(100L, k.lotBalance(fl))
        assertEquals(0L, consumed(), "BA 4.x: C bỏ phiếu đã đảo, không tính phiếu đảo")
    }

    @Test
    fun `waste reversal returns the wasted quantity to its lot`() {
        val s = ib.sku()
        k.receive(s, 80, "W")
        val lot = k.lotId(s, "W")
        val w = WasteKit(ib, k).waste("STAFF", WasteKit(ib, k).line(s, 30, lot))
        assertEquals(201, w.statusCode(), w.body())
        val waste = jsonLong(w.body(), "id")
        val rev = rv.requested(f.token("MANAGER"), waste)
        assertEquals(200, rv.approve(f.token("OWNER"), rev).statusCode())
        assertEquals(80L, k.lotBalance(lot))
        assertEquals("REVERSED", rv.status(waste))
    }

    @Test
    fun `receipt reversal that would make a lot negative is 409 INSUFFICIENT_STOCK at request and at approval, nothing written`() {
        val s = ib.sku()
        val rec = k.receive(s, 100, "A")
        val lot = k.lotId(s, "A")
        rv.issued(s, 60)
        val r = rv.request(f.token("MANAGER"), rec)
        assertEquals(409, r.statusCode(), r.body())
        assertEquals("INSUFFICIENT_STOCK", jsonString(r.body(), "code"))
        assertContains(r.body(), """"lotId":$lot""")
        assertContains(r.body(), """"requested":100""")
        assertContains(r.body(), """"availableNow":40""")
        assertEquals(0L, rv.reversalsOf(rec))

        // Đủ tồn lúc yêu cầu, bị dùng bớt trước khi duyệt
        val rec2 = k.receive(s, 50, "B")
        val lot2 = k.lotId(s, "B")
        val rev = rv.requested(f.token("MANAGER"), rec2)
        val iss = k.issue("MANAGER", k.line(s, 10, lot = lot2, why = "lay lo B"))
        assertEquals(201, iss.statusCode(), iss.body())
        val ap = rv.approve(f.token("OWNER"), rev)
        assertEquals(409, ap.statusCode(), ap.body())
        assertEquals("INSUFFICIENT_STOCK", jsonString(ap.body(), "code"))
        assertEquals("DRAFT", rv.status(rev))
        assertEquals("POSTED", rv.status(rec2))
        assertEquals(0L, rv.movementsOf(rev))
        assertEquals(40L, k.lotBalance(lot2))
        assertEquals(0L, rv.audits(DocumentAudit.APPROVE, rev))
    }

    @Test
    fun `requester cannot approve own request, but the creator and poster of the original document can`() {
        val a = rv.user("MANAGER")
        val s = ib.sku()
        val recId = k.receive(s, 10, "A")
        // phiếu gốc do fixture MANAGER tạo và ghi sổ; a yêu cầu
        val rev = rv.requested(a.token, recId)
        val self = rv.approve(a.token, rev)
        assertEquals(403, self.statusCode(), self.body())
        assertEquals("PERMISSION_DENIED", jsonString(self.body(), "code"))
        assertEquals("DRAFT", rv.status(rev))
        assertEquals(0L, rv.movementsOf(rev))

        val ok = rv.approve(f.token("MANAGER"), rev)
        assertEquals(200, ok.statusCode(), ok.body())
        f.admin().use {
            val maker = it.scalarLong("SELECT created_by FROM documents WHERE id = ?", recId)
            assertEquals(maker, it.scalarLong("SELECT posted_by FROM documents WHERE id = ?", rev), "người tạo/ghi sổ phiếu gốc được duyệt")
        }
    }

    @Test
    fun `staff is refused - request and approve 403 FORBIDDEN, cancelling someone else's request 403 PERMISSION_DENIED`() {
        val s = ib.sku()
        val rec = k.receive(s, 10, "A")
        val r = rv.request(f.token("STAFF"), rec)
        assertEquals(403, r.statusCode())
        assertEquals("FORBIDDEN", jsonString(r.body(), "code"))
        val rev = rv.requested(f.token("MANAGER"), rec)
        val a = rv.approve(f.token("STAFF"), rev)
        assertEquals(403, a.statusCode())
        assertEquals("FORBIDDEN", jsonString(a.body(), "code"))
        val c = rv.cancel(f.token("STAFF"), rev)
        assertEquals(403, c.statusCode(), c.body())
        assertEquals("PERMISSION_DENIED", jsonString(c.body(), "code"))
        assertEquals("DRAFT", rv.status(rev))
    }

    @Test
    fun `not reversible - a reversal, an already reversed document, a pending request, unknown ids and invalid bodies`() {
        val s = ib.sku()
        val rec = k.receive(s, 10, "A")
        val rev = rv.requested(f.token("MANAGER"), rec)
        val pending = rv.request(f.token("OWNER"), rec)
        assertEquals(409, pending.statusCode(), pending.body())
        assertEquals("REVERSAL_PENDING", jsonString(pending.body(), "code"))
        assertEquals(rev, jsonLong(pending.body(), "pendingReversalId"))

        assertEquals(200, rv.approve(f.token("OWNER"), rev).statusCode())
        val again = rv.request(f.token("OWNER"), rec)
        assertEquals(409, again.statusCode())
        assertEquals("REVERSAL_NOT_ALLOWED", jsonString(again.body(), "code"))
        assertContains(again.body(), "\"documentStatus\":\"REVERSED\"")
        val ofReversal = rv.request(f.token("OWNER"), rev)
        assertEquals(409, ofReversal.statusCode())
        assertEquals("REVERSAL_NOT_ALLOWED", jsonString(ofReversal.body(), "code"))
        assertContains(ofReversal.body(), "\"documentType\":\"REVERSAL\"")
        assertEquals(1L, rv.reversalsOf(rec))
        assertEquals(0L, rv.reversalsOf(rev))

        val unknown = rv.request(f.token("OWNER"), 99_999_999)
        assertEquals(422, unknown.statusCode())
        assertContains(unknown.body(), "\"field\":\"documentId\"")
        assertEquals(404, rv.approve(f.token("OWNER"), 99_999_999).statusCode())
        assertEquals(404, rv.approve(f.token("OWNER"), rec).statusCode(), "phiếu không phải REVERSAL")
        val bad = rv.request(f.token("OWNER"), null, reason = "x")
        assertEquals(422, bad.statusCode())
        assertContains(bad.body(), "\"field\":\"documentId\"")
        assertContains(bad.body(), "\"field\":\"reason\"")
        assertEquals(422, rv.approve(f.token("OWNER"), rev, reason = null).statusCode())
    }

    @Test
    fun `approved stocktake counted after the original was posted blocks the request and a pending approval`() {
        val owner = f.admin().use { it.scalarLong("SELECT id FROM app_users WHERE role = 'OWNER' ORDER BY id LIMIT 1") }
        val m = rv.user("MANAGER")
        val st = rv.user("STAFF")
        val s = ib.sku()
        val rec = k.receive(s, 40, "A")
        val lot = k.lotId(s, "A")
        val rev = rv.requested(f.token("MANAGER"), rec) // yêu cầu trước kiểm kê
        val stocktake = rv.approvedStocktake(s, lot, creator = m.id, counter = st.id, approver = owner)

        val ap = rv.approve(f.token("OWNER"), rev)
        assertEquals(409, ap.statusCode(), ap.body())
        assertEquals("STOCKTAKE_CONFLICT", jsonString(ap.body(), "code"))
        assertContains(ap.body(), "$stocktake")
        assertEquals("DRAFT", rv.status(rev))
        assertEquals(200, rv.cancel(f.token("MANAGER"), rev).statusCode())

        val req = rv.request(f.token("OWNER"), rec)
        assertEquals(409, req.statusCode(), req.body())
        assertEquals("STOCKTAKE_CONFLICT", jsonString(req.body(), "code"))
        // Phiếu nhập SAU mốc kiểm kê vẫn đảo được
        val later = k.receive(s, 5, "B")
        assertEquals(201, rv.request(f.token("OWNER"), later).statusCode())
    }

    @Test
    fun `document list and movements accept STOCKTAKE and REVERSAL filters`() {
        val s = ib.sku()
        val rec = k.receive(s, 10, "A")
        val rev = rv.requested(f.token("MANAGER"), rec)
        assertEquals(200, rv.approve(f.token("OWNER"), rev).statusCode())
        assertEquals(200, f.http.send("GET", "/api/documents?type=STOCKTAKE,REVERSAL", null, f.token("STAFF")).statusCode())
        val byType = f.http.send("GET", "/api/documents?type=REVERSAL&status=POSTED&size=100", null, f.token("STAFF")).body()
        assertContains(byType, "\"type\":\"REVERSAL\"")
        for (t in listOf("OPENING", "RECEIPT", "ISSUE", "WASTE", "STOCKTAKE")) assertFalse(byType.contains("\"type\":\"$t\""), "chỉ phiếu REVERSAL")
        val mv = f.http.send("GET", "/api/inventory/movements?skuId=${s.id}&type=REVERSAL", null, f.token("STAFF"))
        assertEquals(200, mv.statusCode(), mv.body())
        assertContains(mv.body(), "\"documentId\":$rev")
        assertContains(mv.body(), "\"qtyDelta\":-10")
        assertEquals(1L, jsonLong(mv.body(), "totalItems"))
    }

    @Test
    fun `ledger invariants hold after every reversal scenario in this database`() {
        // chạy thêm một vòng đủ loại để không phụ thuộc thứ tự test
        val s = ib.sku()
        val rec = k.receive(s, 20, "A")
        val iss = rv.issued(s, 5)
        for (doc in listOf(iss, rec)) assertEquals(200, rv.approve(f.token("OWNER"), rv.requested(f.token("MANAGER"), doc)).statusCode())
        val violations = f.admin().use { LedgerInvariants.violations(it) }
        assertEquals(emptyList<String>(), violations)
    }
}
