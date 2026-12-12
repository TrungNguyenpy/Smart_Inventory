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
import kotlin.test.assertNotNull
import kotlin.test.assertTrue

/**
 * Nghiệm thu tích hợp 3.4.4 (database `si_p34`): vòng đời đảo phiếu và kiểm kê qua HTTP thật, ma trận phân quyền, hợp đồng lỗi RFC 9457,
 * idempotency chéo, replay sau khi đổi trạng thái, ảnh hưởng lên `v_daily_consumption`. Chỉ test: không thêm nghiệp vụ, endpoint hay trường phản hồi.
 * Mọi test kết thúc bằng [LedgerInvariants] trên toàn database.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class Phase34IntegrationIT {
    companion object {
        private const val DB = "si_p34"
        private val SECRET = TestSecrets.jwtSecret()

        /** Chuỗi không được xuất hiện trong thân lỗi: dấu vết SQL, JDBC, stack, tên bảng/hàm nội bộ. */
        private val LEAKS = listOf(
            "SQLSTATE", "org.postgresql", "org.springframework", "java.lang", "java.sql", "kotlin.", "Exception", "stackTrace", "com.smartinventory.",
            "SELECT ", "INSERT ", "UPDATE ", "DELETE FROM", "post_document", "record_stocktake_count", "stocktake_lines", "stock_movements", "audit_log",
            "jdbc", "ERROR:", "XX000", "test audit failure",
        )

        private val ERROR_CODES = setOf(
            "UNAUTHENTICATED", "FORBIDDEN", "PERMISSION_DENIED", "NOT_FOUND", "STATE_CONFLICT", "STOCKTAKE_INCOMPLETE", "STOCKTAKE_RETROACTIVE",
            "STOCKTAKE_HISTORY_NEGATIVE", "STOCKTAKE_CONFLICT", "STOCKTAKE_SKU_BUSY", "EMPTY_SCOPE", "LOT_NOT_IN_SCOPE", "NOTE_REQUIRED",
            "REVERSAL_PENDING", "REVERSAL_NOT_ALLOWED", "INSUFFICIENT_STOCK", "IDEMPOTENCY_CONFLICT", "VALIDATION_FAILED", "INTERNAL_ERROR",
        )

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
    private val w by lazy { WasteKit(ib, k) }

    private fun code(r: HttpResponse<String>) = jsonString(r.body(), "code")
    private fun replayed(r: HttpResponse<String>) = r.headers().firstValue("Idempotent-Replayed").isPresent
    private fun lg(sql: String, vararg p: Any?): Long = f.admin().use { it.scalarLong(sql, *p) }
    private fun invariants() = assertEquals(emptyList<String>(), f.admin().use { LedgerInvariants.violations(it) })
    private fun uniq(p: String) = p + System.nanoTime() % 1_000_000_000
    private fun consumption(s: TestSku): Long = lg("SELECT coalesce(sum(qty), 0) FROM v_daily_consumption WHERE sku_id = ?", s.id)
    private fun snapshot(): List<Long> = listOf(
        lg("SELECT count(*) FROM documents"), lg("SELECT count(*) FROM stock_movements"), lg("SELECT count(*) FROM audit_log"),
        lg("SELECT count(*) FROM stocktake_count_history"), lg("SELECT count(*) FROM idempotency_keys"),
    )

    private fun stocked(vararg lots: Pair<String, Long>): TestSku {
        val s = ib.sku()
        lots.forEach { k.receive(s, it.second, it.first) }
        return s
    }

    /** Yêu cầu đảo bởi một MANAGER và duyệt bởi MANAGER khác; trả id phiếu đảo (đã POSTED). */
    private fun reversed(docId: Long): Long {
        val a = rv.user("MANAGER")
        val b = rv.user("MANAGER")
        val rev = rv.requested(a.token, docId)
        val ap = rv.approve(b.token, rev)
        assertEquals(200, ap.statusCode(), ap.body())
        return rev
    }

    @Test
    fun `full flow opening receipt issue waste then a reversal request and approval reconcile documents, stock, lots and movements`() {
        val s = ib.sku()
        val op = ib.post("MANAGER", "/api/openings", ib.body(ib.line(s, 1000, unit = s.baseUnit, lot = "OP", exp = k.today(30))))
        assertEquals(201, op.statusCode(), op.body())
        val opId = jsonLong(op.body(), "id")
        val rcId = k.receive(s, 500, "RC", exp = k.today(90))
        val lotOp = k.lotId(s, "OP")
        val lotRc = k.lotId(s, "RC")
        val iss = k.issue("STAFF", k.line(s, 300))
        assertEquals(201, iss.statusCode(), iss.body())
        val issId = jsonLong(iss.body(), "id")
        val ws = w.waste("STAFF", w.line(s, 100, lotOp))
        assertEquals(201, ws.statusCode(), ws.body())
        val wsId = jsonLong(ws.body(), "id")
        assertEquals(1100L, ib.balance(s))
        assertEquals(600L, k.lotBalance(lotOp), "FEFO: xuất 300 từ lô hạn gần (OP), hủy 100 cũng từ OP")
        assertEquals(500L, k.lotBalance(lotRc))
        assertEquals(300L, consumption(s))

        val a = rv.user("MANAGER")
        val b = rv.user("MANAGER")
        val req = rv.request(a.token, issId, reason = "xuat nham khach")
        assertEquals(201, req.statusCode(), req.body())
        val revId = jsonLong(req.body(), "id")
        assertEquals("DRAFT", rv.status(revId))
        assertEquals(0L, rv.movementsOf(revId), "yêu cầu đảo chưa đổi sổ cái")
        assertEquals(1100L, ib.balance(s))
        assertEquals(300L, consumption(s))

        val ap = rv.approve(b.token, revId)
        assertEquals(200, ap.statusCode(), ap.body())
        assertEquals("REVERSED", rv.status(issId))
        assertEquals("POSTED", rv.status(revId))
        assertEquals(rv.deltas(issId).map { it.first to -it.second }, rv.deltas(revId), "phiếu đảo = âm phiếu gốc theo từng lô")
        assertEquals(1400L, ib.balance(s))
        assertEquals(0L, consumption(s), "ISSUE đã đảo không còn tính vào tiêu thụ")

        for (id in listOf(opId, rcId, issId, wsId, revId)) assertEquals(1L, f.audits("POST", "document", id), "audit POST của phiếu $id")
        assertEquals(1L, f.audits(DocumentAudit.REQUEST_REVERSAL, "document", revId))
        assertEquals(1L, f.audits(DocumentAudit.APPROVE, "document", revId))
        assertEquals(5L, lg("SELECT count(*) FROM stock_movements WHERE sku_id = ?", s.id))
        assertEquals(1400L, lg("SELECT coalesce(sum(qty_delta), 0) FROM stock_movements WHERE sku_id = ?", s.id))
        val staff = f.token("STAFF")
        val stock = f.http.send("GET", "/api/inventory/stock?hasStock=false&q=${s.code}", null, staff)
        assertEquals(1400L, jsonLong(stock.body(), "quantity"), stock.body())
        assertEquals(2L, jsonLong(f.http.send("GET", "/api/inventory/lots?skuId=${s.id}", null, staff).body(), "totalItems"))
        assertEquals(5L, jsonLong(f.http.send("GET", "/api/inventory/movements?skuId=${s.id}", null, staff).body(), "totalItems"))
        assertEquals(1L, jsonLong(f.http.send("GET", "/api/inventory/movements?skuId=${s.id}&type=REVERSAL", null, staff).body(), "totalItems"))
        assertContains(f.http.send("GET", "/api/documents?type=REVERSAL&status=POSTED&size=100", null, staff).body(), "\"id\":$revId")
        invariants()
    }

    @Test
    fun `stocktake create count recount approve posts the difference at counted_at, the original counts stay in history and the stocktake barrier applies`() {
        val s = stocked("A" to 100L)
        val s0 = stocked("A" to 100L)
        val lot = k.lotId(s, "A")
        val lot0 = k.lotId(s0, "A")
        val creator = rv.user("MANAGER")
        val approver = rv.user("MANAGER")
        val staff = f.token("STAFF")
        val id = st.created(creator.token, s, s0)
        val before = st.ledger()

        st.counted(staff, id, s, lot, 60, note = "dem lan dau")
        st.counted(staff, id, s, lot, 70, note = "dem lai, tim them 10")
        st.counted(staff, id, s0, lot0, 100)
        assertEquals(before, st.ledger(), "tạo và đếm không đổi sổ cái")
        assertEquals(3L, st.historyRows(id))
        assertEquals(3L, f.audits("STOCKTAKE_COUNT", "document", id))
        assertEquals(70L, st.countOf(id, lot))

        val ap = st.approve(approver.token, id, reason = "doi chieu cuoi ngay")
        assertEquals(200, ap.statusCode(), ap.body())
        assertEquals("POSTED", rv.status(id))
        assertEquals(listOf(lot to -30L), st.deltas(id), "chỉ dòng có chênh lệch sinh biến động: 70 - 100")
        assertEquals(1L, st.movementsOf(id))
        assertEquals(70L, k.lotBalance(lot))
        assertEquals(100L, k.lotBalance(lot0))
        assertEquals(
            0L,
            lg(
                "SELECT count(*) FROM stock_movements m JOIN stocktake_lines l ON l.document_id = m.document_id AND l.lot_id = m.lot_id " +
                    "WHERE m.document_id = ? AND m.occurred_at <> l.counted_at",
                id,
            ),
        )
        assertEquals(3L, st.historyRows(id), "duyệt không thêm hay sửa lịch sử đếm")
        assertEquals(1L, f.audits("APPROVE", "document", id))
        assertEquals(1L, f.audits("POST", "document", id))
        assertContains(st.view(staff, id).body(), "\"approval\":{")
        assertEquals(0L, consumption(s), "kiểm kê không phải tiêu thụ")

        for (sk in listOf(s, s0)) {
            val back = ib.post("MANAGER", "/api/receipts", ib.body(ib.line(sk, 1, unit = sk.baseUnit, lot = "Z", exp = k.today(60)), extra = mapOf("occurredAt" to k.ago(0, 5).toString())))
            assertEquals(422, back.statusCode(), "ghi lùi trước mốc kiểm kê đã duyệt (kể cả SKU không chênh lệch): ${back.body()}")
        }
        invariants()
    }

    @Test
    fun `create count cancel then a new stocktake for the same SKU, and DRAFT or CANCELLED stocktakes never carry movements`() {
        val s = stocked("A" to 100L)
        val lot = k.lotId(s, "A")
        val creator = rv.user("MANAGER")
        val staff = f.token("STAFF")
        val id1 = st.created(creator.token, s)
        st.counted(staff, id1, s, lot, 80, note = "dem thu")
        assertEquals(0L, st.movementsOf(id1), "DRAFT không có biến động")
        val before = st.ledger()

        val c = rv.cancel(creator.token, id1, "tao nham dot")
        assertEquals(200, c.statusCode(), c.body())
        assertEquals("CANCELLED", rv.status(id1))
        assertEquals(before, st.ledger())
        assertEquals(0L, st.movementsOf(id1), "CANCELLED không có biến động")
        assertEquals(1L, f.audits("CANCEL", "document", id1))
        assertEquals(80L, st.countOf(id1, lot), "dữ liệu đã đếm được giữ lại")
        assertEquals(1L, st.historyRows(id1))
        assertEquals("STATE_CONFLICT", code(st.approve(f.token("OWNER"), id1)))
        assertEquals("STATE_CONFLICT", code(st.count(staff, id1, lot, 80, s.baseUnit)))

        val id2 = st.created(f.token("OWNER"), s)
        assertTrue(id2 != id1, "đợt mới, SKU đã được giải phóng")
        assertEquals(0L, st.movementsOf(id2))
        st.counted(staff, id2, s, lot, 100)
        val ap = st.approve(f.token("OWNER"), id2, reason = "nguoi tao chua dem nen duoc duyet")
        assertEquals(200, ap.statusCode(), ap.body())
        assertEquals("POSTED", rv.status(id2))
        assertEquals(0L, st.movementsOf(id2), "không chênh lệch thì không có biến động")
        assertEquals(1L, f.audits("APPROVE", "document", id2))
        assertEquals(before, st.ledger())
        assertEquals(0L, lg("SELECT count(*) FROM stock_movements m JOIN documents d ON d.id = m.document_id WHERE d.status NOT IN ('POSTED', 'REVERSED')"))
        invariants()
    }

    @Test
    fun `role matrix over every 3-4 endpoint for OWNER, MANAGER, STAFF and no token, including the special approval rules and unit cost visibility`() {
        val owner = f.token("OWNER")
        val manager = f.token("MANAGER")
        val staff = f.token("STAFF")
        fun expect(label: String, r: HttpResponse<String>, status: Int, expectedCode: String? = null) {
            assertEquals(status, r.statusCode(), "$label: ${r.body()}")
            if (expectedCode != null) assertEquals(expectedCode, code(r), "$label: ${r.body()}")
        }

        // Không token: 401 cho đủ 8 endpoint.
        for ((m, p) in listOf(
            "POST" to "/api/reversals", "POST" to "/api/reversals/1/approve", "POST" to "/api/documents/1/cancel", "POST" to "/api/stocktakes",
            "GET" to "/api/stocktakes/1", "POST" to "/api/stocktakes/1/counts", "GET" to "/api/stocktakes/1/counts", "POST" to "/api/stocktakes/1/approve",
        )) {
            expect("no token $m $p", f.http.send(m, p, if (m == "POST") "{}" else null, null), 401, "UNAUTHENTICATED")
        }

        // STAFF: không yêu cầu/duyệt đảo, không tạo/duyệt kiểm kê, không hủy DRAFT của người khác; vẫn đếm và đọc được.
        val s1 = stocked("A" to 10L)
        val rec = k.receive(s1, 10, "R")
        val draft = rv.requested(manager, rec)
        expect("STAFF POST /api/reversals", rv.request(staff, rec), 403, "FORBIDDEN")
        expect("STAFF approve reversal", rv.approve(staff, draft), 403, "FORBIDDEN")
        expect("STAFF cancel other's DRAFT", rv.cancel(staff, draft), 403, "PERMISSION_DENIED")
        val sk = stocked("A" to 100L)
        val lotK = k.lotId(sk, "A")
        expect("STAFF POST /api/stocktakes", st.create(staff, listOf(sk.id)), 403, "FORBIDDEN")
        val stk = st.created(manager, sk)
        expect("STAFF approve stocktake", st.approve(staff, stk), 403, "FORBIDDEN")
        for ((role, tok) in listOf("STAFF" to staff, "MANAGER" to manager, "OWNER" to owner)) {
            expect("$role GET stocktake", st.view(tok, stk), 200)
            expect("$role GET counts", st.history(tok, stk), 200)
            expect("$role POST count", st.count(tok, stk, lotK, 100, sk.baseUnit), 201)
        }

        // OWNER và MANAGER: tạo kiểm kê, yêu cầu đảo; không tự duyệt; duyệt chéo được; MANAGER hủy được DRAFT của người khác.
        val m2 = rv.user("MANAGER")
        val so = stocked("A" to 10L)
        val sm = stocked("A" to 10L)
        expect("OWNER POST /api/stocktakes", st.create(owner, listOf(so.id)), 201)
        expect("MANAGER POST /api/stocktakes", st.create(m2.token, listOf(sm.id)), 201)
        val reqO = rv.request(owner, k.receive(ib.sku(), 5, "A"))
        expect("OWNER POST /api/reversals", reqO, 201)
        val reqM = rv.request(m2.token, k.receive(ib.sku(), 5, "A"))
        expect("MANAGER POST /api/reversals", reqM, 201)
        val idO = jsonLong(reqO.body(), "id")
        val idM = jsonLong(reqM.body(), "id")
        expect("OWNER self-approve", rv.approve(owner, idO), 403, "PERMISSION_DENIED")
        expect("MANAGER self-approve", rv.approve(m2.token, idM), 403, "PERMISSION_DENIED")
        expect("MANAGER approves OWNER's request", rv.approve(m2.token, idO), 200)
        expect("OWNER approves MANAGER's request", rv.approve(owner, idM), 200)
        val other = rv.requested(owner, k.receive(ib.sku(), 5, "A"))
        expect("MANAGER cancels OWNER's DRAFT", rv.cancel(m2.token, other), 200)

        val si = stocked("A" to 10L)
        val inc = st.created(owner, si)
        expect("OWNER approve uncounted stocktake", st.approve(owner, inc), 409, "STOCKTAKE_INCOMPLETE")
        expect("MANAGER approve uncounted stocktake", st.approve(m2.token, inc), 409, "STOCKTAKE_INCOMPLETE")

        // Người từng đếm không duyệt (kể cả số đếm đã bị ghi đè); người tạo chưa từng đếm thì duyệt được.
        val sx = stocked("A" to 100L)
        val lx = k.lotId(sx, "A")
        val x = rv.user("MANAGER")
        val y = rv.user("MANAGER")
        val idx = st.created(owner, sx)
        st.counted(x.token, idx, sx, lx, 70, note = "x dem")
        st.counted(y.token, idx, sx, lx, 75, note = "y dem lai")
        expect("counter whose count was overwritten", st.approve(x.token, idx), 403, "PERMISSION_DENIED")
        expect("latest counter", st.approve(y.token, idx), 403, "PERMISSION_DENIED")
        assertEquals(0L, st.movementsOf(idx))
        expect("creator who never counted", st.approve(owner, idx), 200)
        assertEquals(listOf(lx to -25L), st.deltas(idx))

        // STAFF không thấy đơn giá ở mọi API liên quan; MANAGER thấy.
        val sc = ib.sku()
        val recC = k.receive(sc, 10, "A", cost = 4242424)
        k.receive(sc, 10, "B", cost = 4242424)
        val revC = reversed(recC)
        val paths = listOf("/api/documents/$recC", "/api/documents/$revC", "/api/inventory/lots?skuId=${sc.id}", "/api/inventory/movements?skuId=${sc.id}", "/api/documents?skuId=${sc.id}")
        for (p in paths) {
            val b = f.http.send("GET", p, null, staff).body()
            assertFalse(b.contains("4242424"), "STAFF thấy đơn giá ở $p")
        }
        assertTrue(f.http.send("GET", "/api/inventory/lots?skuId=${sc.id}", null, manager).body().contains("4242424"), "MANAGER thấy đơn giá")
        for (b in listOf(st.view(staff, stk).body(), st.history(staff, stk).body(), st.view(staff, idx).body())) assertFalse(b.contains("unitCost"), "kiểm kê không lộ đơn giá")
        invariants()
    }

    private fun <T> failingAudit(action: String, block: () -> T): T {
        f.admin().use {
            it.createStatement().use { s ->
                s.execute(
                    "CREATE OR REPLACE FUNCTION test_fail_audit() RETURNS trigger LANGUAGE plpgsql AS \$\$ BEGIN " +
                        "IF NEW.action = TG_ARGV[0] THEN RAISE EXCEPTION 'test audit failure' USING ERRCODE = 'XX000'; END IF; RETURN NEW; END \$\$",
                )
                s.execute("CREATE TRIGGER test_fail_audit BEFORE INSERT ON audit_log FOR EACH ROW EXECUTE FUNCTION test_fail_audit('$action')")
            }
        }
        try {
            return block()
        } finally {
            f.admin().use { it.createStatement().use { s -> s.execute("DROP TRIGGER IF EXISTS test_fail_audit ON audit_log") } }
        }
    }

    @Test
    fun `every 3-4 error code is RFC 9457 with a request id, errors array only for validation, and never leaks SQL, stack traces or internal names`() {
        val owner = f.token("OWNER")
        val mgr = f.token("MANAGER")
        val staff = f.token("STAFF")
        val seen = HashSet<String>()
        fun problem(r: HttpResponse<String>, status: Int, expectedCode: String): String {
            assertEquals(status, r.statusCode(), "$expectedCode: ${r.body()}")
            assertTrue(r.headers().firstValue("Content-Type").orElse("").startsWith("application/problem+json"), "$expectedCode: ${r.headers()}")
            val b = r.body()
            assertEquals(expectedCode, jsonString(b, "code"), b)
            assertEquals(status.toLong(), jsonLong(b, "status"), b)
            for (field in listOf("type", "title", "requestId")) assertNotNull(jsonString(b, field), "$expectedCode thiếu '$field': $b")
            for (leak in LEAKS) assertFalse(b.contains(leak), "$expectedCode lộ '$leak': $b")
            if (expectedCode == "VALIDATION_FAILED") assertTrue(b.contains("\"errors\""), b)
            if (status != 422) assertFalse(b.contains("\"errors\""), "$expectedCode không có mảng errors: $b")
            seen += expectedCode
            return b
        }

        problem(f.http.send("GET", "/api/stocktakes/1", null, null), 401, "UNAUTHENTICATED")
        val sa = stocked("A" to 100L)
        val lot = k.lotId(sa, "A")
        problem(st.create(staff, listOf(sa.id)), 403, "FORBIDDEN")
        problem(st.view(mgr, 999_999_999L), 404, "NOT_FOUND")
        val creator = rv.user("MANAGER")
        val id = st.created(creator.token, sa)
        problem(rv.cancel(staff, id), 403, "PERMISSION_DENIED")
        problem(st.approve(owner, id), 409, "STOCKTAKE_INCOMPLETE")
        problem(st.count(staff, id, lot, 10, sa.baseUnit), 422, "NOTE_REQUIRED")
        val rid = UUID.randomUUID()
        assertEquals(201, st.count(staff, id, lot, 100, sa.baseUnit, rid).statusCode())
        problem(st.count(staff, id, lot, 99, sa.baseUnit, rid), 409, "IDEMPOTENCY_CONFLICT")
        val foreign = stocked("A" to 10L)
        problem(st.count(staff, id, k.lotId(foreign, "A"), 10, foreign.baseUnit), 422, "LOT_NOT_IN_SCOPE")
        problem(st.create(mgr, listOf(sa.id)), 409, "STOCKTAKE_SKU_BUSY")
        problem(st.create(mgr, listOf(ib.sku().id)), 422, "EMPTY_SCOPE")
        problem(st.approve(owner, id, reason = "ab"), 422, "VALIDATION_FAILED")
        assertEquals(200, st.approve(owner, id).statusCode())
        problem(st.approve(owner, id), 409, "STATE_CONFLICT")
        problem(rv.request(mgr, id), 409, "REVERSAL_NOT_ALLOWED")

        val sb = ib.sku()
        val recB = k.receive(sb, 100, "A")
        rv.issued(sb, 60)
        problem(rv.request(mgr, recB), 409, "INSUFFICIENT_STOCK")
        val sc = ib.sku()
        val recC = k.receive(sc, 10, "A")
        rv.requested(mgr, recC)
        problem(rv.request(owner, recC), 409, "REVERSAL_PENDING")

        val sr = ib.sku()
        k.receive(sr, 100, "A", at = k.ago(1))
        val idr = st.created(mgr, sr)
        st.counted(staff, idr, sr, k.lotId(sr, "A"), 100)
        assertEquals(201, k.issue("MANAGER", k.line(sr, 1), at = k.ago(0, 5)).statusCode())
        problem(st.approve(owner, idr), 409, "STOCKTAKE_RETROACTIVE")

        val sh = stocked("A" to 100L)
        val idh = st.created(mgr, sh)
        st.counted(staff, idh, sh, k.lotId(sh, "A"), 50, note = "dem thieu 50")
        assertEquals(201, k.issue("STAFF", k.line(sh, 80)).statusCode())
        k.receive(sh, 100, "A")
        problem(st.approve(owner, idh), 409, "STOCKTAKE_HISTORY_NEGATIVE")

        val ownerId = lg("SELECT id FROM app_users WHERE role = 'OWNER' ORDER BY id LIMIT 1")
        val sk = ib.sku()
        val rec = k.receive(sk, 40, "A")
        val rev = rv.requested(mgr, rec)
        rv.approvedStocktake(sk, k.lotId(sk, "A"), creator = rv.user("MANAGER").id, counter = rv.user("STAFF").id, approver = ownerId)
        problem(rv.approve(owner, rev), 409, "STOCKTAKE_CONFLICT")

        val si = stocked("A" to 5L)
        val boom = failingAudit("STOCKTAKE_CREATE") { st.create(mgr, listOf(si.id)) }
        problem(boom, 500, "INTERNAL_ERROR")

        assertEquals(ERROR_CODES, seen, "mọi mã lỗi của 3.4 đều được kiểm tra hợp đồng")
        invariants()
    }

    @Test
    fun `a requestId is shared by reversal and stocktake operations with receipt, issue and waste in both directions, and a conflicting call writes nothing`() {
        val staff = f.token("STAFF")
        val manager = f.token("MANAGER")
        val owner = f.token("OWNER")
        // Mỗi thao tác: chuẩn bị dữ liệu mới và hợp lệ, trả hàm nhận requestId. Xung đột chỉ có thể do requestId, không do dữ liệu.
        val ops: Map<String, () -> (UUID) -> HttpResponse<String>> = linkedMapOf(
            "receipt" to {
                val sk = ib.sku()
                val lotCode = uniq("L");
                { rid: UUID -> ib.post("MANAGER", "/api/receipts", ib.body(ib.line(sk, 1, exp = k.today(40), lot = lotCode), rid = rid)) }
            },
            "issue" to {
                val sk = stocked("A" to 50L);
                { rid: UUID -> k.issue("STAFF", k.line(sk, 1), rid = rid) }
            },
            "waste" to {
                val sk = stocked("A" to 50L)
                val lot = k.lotId(sk, "A");
                { rid: UUID -> w.waste("MANAGER", w.line(sk, 1, lot), rid = rid) }
            },
            "reversal-request" to {
                val rec = k.receive(ib.sku(), 5, "A");
                { rid: UUID -> rv.request(manager, rec, rid) }
            },
            "reversal-approve" to {
                val rev = rv.requested(manager, k.receive(ib.sku(), 5, "A"));
                { rid: UUID -> rv.approve(owner, rev, rid) }
            },
            "stocktake-create" to {
                val sk = stocked("A" to 10L);
                { rid: UUID -> st.create(manager, listOf(sk.id), rid) }
            },
            "stocktake-count" to {
                val sk = stocked("A" to 10L)
                val id = st.created(manager, sk)
                val lot = k.lotId(sk, "A");
                { rid: UUID -> st.count(staff, id, lot, 10, sk.baseUnit, rid) }
            },
            "stocktake-approve" to {
                val sk = stocked("A" to 10L)
                val id = st.created(manager, sk)
                st.counted(staff, id, sk, k.lotId(sk, "A"), 10);
                { rid: UUID -> st.approve(owner, id, rid) }
            },
        )
        var pairs = 0
        for (first in ops.keys) for (second in ops.keys - first) {
            val rid = UUID.randomUUID()
            val ok = ops.getValue(first)()(rid)
            assertTrue(ok.statusCode() == 200 || ok.statusCode() == 201, "$first lần đầu: ${ok.statusCode()} ${ok.body()}")
            val call = ops.getValue(second)()
            val before = snapshot()
            val r = call(rid)
            assertEquals(409, r.statusCode(), "$first -> $second: ${r.body()}")
            assertEquals("IDEMPOTENCY_CONFLICT", code(r), "$first -> $second")
            assertEquals(before, snapshot(), "$first -> $second: xung đột không được ghi gì")
            pairs++
        }
        assertEquals(56, pairs, "8 thao tác x 7 thao tác còn lại, cả hai chiều")
        invariants()
    }

    @Test
    fun `replays after the state has changed return the stored result and create no ledger, history or audit`() {
        val staff = f.token("STAFF")
        // Đếm: replay sau khi đếm lại và sau khi duyệt; duyệt: replay sau khi tồn đã đổi vì phiếu khác.
        val s = stocked("A" to 100L)
        val lot = k.lotId(s, "A")
        val id = st.created(f.token("MANAGER"), s)
        val r1 = UUID.randomUUID()
        val c1 = st.count(staff, id, lot, 80, s.baseUnit, r1, "dem lan 1")
        assertEquals(201, c1.statusCode(), c1.body())
        val h1 = jsonLong(c1.body(), "id")
        assertEquals(201, st.count(staff, id, lot, 90, s.baseUnit, UUID.randomUUID(), "dem lan 2").statusCode())
        val approver = rv.user("MANAGER")
        val apRid = UUID.randomUUID()
        val ap = st.approve(approver.token, id, apRid, "doi chieu xong")
        assertEquals(200, ap.statusCode(), ap.body())
        assertFalse(replayed(ap))
        assertEquals(listOf(lot to -10L), st.deltas(id))

        val snap = snapshot()
        val ledger = st.ledger()
        val rpCount = st.count(staff, id, lot, 80, s.baseUnit, r1, "dem lan 1")
        assertEquals(200, rpCount.statusCode(), rpCount.body())
        assertTrue(replayed(rpCount))
        assertEquals(h1, jsonLong(rpCount.body(), "id"), "replay trả đúng lần đếm gốc dù phiếu đã POSTED")
        assertEquals(90L, st.countOf(id, lot), "số đếm hiện tại không đổi")
        assertEquals(snap, snapshot())
        assertEquals(ledger, st.ledger())

        assertEquals(201, k.issue("STAFF", k.line(s, 10)).statusCode(), "tồn đổi sau khi duyệt")
        val snap2 = snapshot()
        val rpApprove = st.approve(approver.token, id, apRid, "doi chieu xong")
        assertEquals(200, rpApprove.statusCode(), rpApprove.body())
        assertTrue(replayed(rpApprove))
        assertEquals(ap.body(), rpApprove.body(), "replay đọc lại dữ liệu đã lưu, không tính lại theo tồn hiện tại")
        assertEquals(snap2, snapshot())

        // Đảo phiếu: replay yêu cầu và replay duyệt sau khi đã duyệt.
        val rec = k.receive(stocked("A" to 5L), 40, "B")
        val a = rv.user("MANAGER")
        val b = rv.user("MANAGER")
        val rq = UUID.randomUUID()
        val ar = UUID.randomUUID()
        val req = rv.request(a.token, rec, rq)
        assertEquals(201, req.statusCode(), req.body())
        val revId = jsonLong(req.body(), "id")
        assertEquals(200, rv.approve(b.token, revId, ar).statusCode())
        val snap3 = snapshot()
        val rpReq = rv.request(a.token, rec, rq)
        assertEquals(200, rpReq.statusCode(), rpReq.body())
        assertTrue(replayed(rpReq))
        assertEquals(revId, jsonLong(rpReq.body(), "id"))
        val rpAp = rv.approve(b.token, revId, ar)
        assertEquals(200, rpAp.statusCode(), rpAp.body())
        assertTrue(replayed(rpAp))
        assertEquals(revId, jsonLong(rpAp.body(), "id"))
        assertEquals(snap3, snapshot())
        assertEquals(1L, rv.reversalsOf(rec))
        invariants()
    }

    @Test
    fun `v_daily_consumption counts posted ISSUE documents only - reversing an ISSUE removes it, a waste reversal, a stocktake and a receipt do not change it`() {
        val s = ib.sku()
        k.receive(s, 1000, "A")
        val lot = k.lotId(s, "A")
        val i1 = rv.issued(s, 100)
        rv.issued(s, 50)
        val wsId = jsonLong(w.waste("STAFF", w.line(s, 20, lot)).body(), "id")
        assertEquals(150L, consumption(s), "hủy hàng không phải tiêu thụ")

        reversed(wsId)
        assertEquals(150L, consumption(s), "đảo phiếu hủy không đổi tiêu thụ")
        assertEquals(1000L - 150L, k.lotBalance(lot), "hủy đã được đảo, chỉ còn hai phiếu xuất")

        reversed(i1)
        assertEquals(50L, consumption(s), "đảo ISSUE 100: chỉ còn ISSUE 50")
        assertEquals(1000L - 50L, k.lotBalance(lot))

        val id = st.created(f.token("OWNER"), s)
        st.counted(f.token("STAFF"), id, s, lot, 900, note = "thieu 50 so voi he thong")
        val ap = st.approve(rv.user("MANAGER").token, id)
        assertEquals(200, ap.statusCode(), ap.body())
        assertEquals(900L, k.lotBalance(lot))
        assertEquals(50L, consumption(s), "kiểm kê không đổi tiêu thụ")
        assertEquals(
            0L,
            lg(
                "SELECT count(*) FROM v_daily_consumption v WHERE v.sku_id = ? AND v.qty <> " +
                    "(SELECT -sum(m.qty_delta) FROM stock_movements m JOIN documents d ON d.id = m.document_id WHERE d.doc_type = 'ISSUE' AND d.status = 'POSTED' AND m.sku_id = v.sku_id " +
                    "AND CAST((m.occurred_at AT TIME ZONE 'Asia/Ho_Chi_Minh') AS date) = v.usage_date)",
                s.id,
            ),
        )
        invariants()
    }
}
