package com.smartinventory.inventory

import com.smartinventory.support.ApiFixture
import com.smartinventory.support.SharedCluster
import com.smartinventory.support.TestHttp
import com.smartinventory.support.TestSecrets
import com.smartinventory.support.appProperties
import com.smartinventory.support.exec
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
import java.util.concurrent.Callable
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import kotlin.test.assertContains
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

/** Kiểm kê 3.4.2 dưới tải song song: idempotency hai chiều, đua khóa, đổi quyền khi chờ khóa, rollback (database `si_stk_cc`). */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class StocktakeConcurrencyIT {
    companion object {
        private const val DB = "si_stk_cc"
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
    private val w by lazy { WasteKit(ib, k) }

    private fun code(r: HttpResponse<String>) = jsonString(r.body(), "code")

    private fun stocked(vararg lots: Pair<String, Long>): TestSku {
        val s = ib.sku()
        lots.forEach { k.receive(s, it.second, it.first) }
        return s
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

    /** Giữ khóa tư vấn của requestId để request chờ ở bước đầu, đổi dữ liệu khi nó chờ, rồi thả khóa. */
    private fun <T> holdingRequestLock(rid: UUID, whileBlocked: () -> Unit, request: () -> T): T {
        val pool = Executors.newSingleThreadExecutor()
        f.admin().use { c ->
            c.prepareStatement("SELECT pg_advisory_lock(hashtextextended(?, 0))").use { it.setString(1, "si-inv-req:$rid"); it.execute() }
            try {
                val fut = pool.submit<T> { request() }
                Thread.sleep(1500)
                assertFalse(fut.isDone, "request phải đang chờ khóa")
                whileBlocked()
                c.prepareStatement("SELECT pg_advisory_unlock(hashtextextended(?, 0))").use { it.setString(1, "si-inv-req:$rid"); it.execute() }
                return fut.get(30, TimeUnit.SECONDS)
            } finally {
                pool.shutdownNow()
            }
        }
    }

    private fun concurrently(vararg calls: () -> HttpResponse<String>): List<HttpResponse<String>> {
        val pool = Executors.newFixedThreadPool(calls.size)
        val start = CountDownLatch(1)
        try {
            val futures = calls.map { c -> pool.submit(Callable { start.await(); c() }) }
            start.countDown()
            return futures.map { it.get(90, TimeUnit.SECONDS) }
        } finally {
            pool.shutdownNow()
        }
    }

    @Test
    fun `create replay returns the same stocktake and any mismatch of reason, SKU set or actor is 409, SKU order is irrelevant`() {
        val a = stocked("A" to 10L)
        val b = stocked("A" to 10L)
        val rid = UUID.randomUUID()
        val first = st.create(f.token("MANAGER"), listOf(a.id, b.id), rid)
        assertEquals(201, first.statusCode(), first.body())
        val id = jsonLong(first.body(), "id")
        val docs = ib.docs()

        val same = st.create(f.token("MANAGER"), listOf(b.id, a.id), rid)
        assertEquals(200, same.statusCode(), same.body())
        assertEquals("true", same.headers().firstValue("Idempotent-Replayed").orElse(""))
        assertEquals(id, jsonLong(same.body(), "id"))
        for (x in listOf(
            st.create(f.token("MANAGER"), listOf(a.id, b.id), rid, reason = "ly do khac"),
            st.create(f.token("MANAGER"), listOf(a.id), rid),
            st.create(f.token("OWNER"), listOf(a.id, b.id), rid),
        )) {
            assertEquals(409, x.statusCode(), x.body())
            assertEquals("IDEMPOTENCY_CONFLICT", code(x))
        }
        assertEquals(docs, ib.docs())
        assertEquals(1L, f.audits(StocktakeAudit.CREATE, "document", id))
    }

    @Test
    fun `a requestId used by any other operation is refused by a count and the reverse, in both directions, creating nothing`() {
        val s = stocked("A" to 1000L)
        val lot = k.lotId(s, "A")
        val id = st.created(f.token("MANAGER"), s)
        val other = ib.sku()
        val m = f.token("MANAGER")

        // Chiều 1: requestId đã dùng cho thao tác khác -> đếm bị 409.
        val used = mutableListOf<UUID>()
        fun fresh() = UUID.randomUUID().also { used += it }
        assertEquals(201, ib.post("MANAGER", "/api/receipts", ib.body(ib.line(other, 1, exp = k.today(60)), rid = fresh())).statusCode())
        assertEquals(201, k.issue("STAFF", k.line(s, 1), rid = fresh()).statusCode())
        assertEquals(201, w.waste("MANAGER", w.line(s, 1, lot), rid = fresh()).statusCode())
        assertEquals(201, ib.post("MANAGER", "/api/openings", ib.body(ib.line(ib.sku(), 1, exp = k.today(60)), rid = fresh())).statusCode())
        val spare = stocked("A" to 5L)
        assertEquals(201, st.create(m, listOf(spare.id), fresh()).statusCode())
        val rec = k.receive(ib.sku(), 5, "R")
        assertEquals(201, rv.request(m, rec, fresh()).statusCode())
        val rev = rv.requested(m, k.receive(ib.sku(), 5, "R"))
        assertEquals(200, rv.approve(f.token("OWNER"), rev, fresh()).statusCode())
        val countsBefore = st.historyRows(id)
        for (rid in used) {
            val r = st.count(f.token("STAFF"), id, lot, 1000, s.baseUnit, rid)
            assertEquals(409, r.statusCode(), r.body())
            assertEquals("IDEMPOTENCY_CONFLICT", code(r))
        }
        assertEquals(countsBefore, st.historyRows(id))
        assertEquals(null, st.countOf(id, lot))

        // Chiều 2: requestId đã dùng cho đếm -> mọi thao tác khác bị 409, không tạo phiếu.
        val rid = UUID.randomUUID()
        assertEquals(201, st.count(f.token("STAFF"), id, lot, 1000, s.baseUnit, rid).statusCode())
        val rec2 = k.receive(ib.sku(), 5, "R")
        val rev2 = rv.requested(m, k.receive(ib.sku(), 5, "R"))
        val docsBefore = ib.docs()
        val attempts = listOf(
            ib.post("MANAGER", "/api/receipts", ib.body(ib.line(other, 1, exp = k.today(60)), rid = rid)),
            k.issue("STAFF", k.line(s, 1), rid = rid),
            w.waste("MANAGER", w.line(s, 1, lot), rid = rid),
            ib.post("MANAGER", "/api/openings", ib.body(ib.line(other, 1, exp = k.today(60)), rid = rid)),
            st.create(m, listOf(other.id), rid),
            rv.request(m, rec2, rid),
            rv.approve(f.token("OWNER"), rev2, rid),
        )
        attempts.forEachIndexed { i, r ->
            assertEquals(409, r.statusCode(), "thao tác #$i: ${r.body()}")
            assertEquals("IDEMPOTENCY_CONFLICT", code(r), "thao tác #$i")
        }
        assertEquals(docsBefore, ib.docs(), "các thao tác bị từ chối không tạo thêm phiếu")
        assertEquals(emptyList<String>(), f.admin().use { LedgerInvariants.violations(it) })
    }

    @Test
    fun `concurrent counts with the same requestId produce one count and one replay`() {
        val s = stocked("A" to 100L)
        val lot = k.lotId(s, "A")
        val id = st.created(f.token("MANAGER"), s)
        val rid = UUID.randomUUID()
        val rs = concurrently(
            { st.count(f.token("STAFF"), id, lot, 100, s.baseUnit, rid) },
            { st.count(f.token("STAFF"), id, lot, 100, s.baseUnit, rid) },
            { st.count(f.token("STAFF"), id, lot, 100, s.baseUnit, rid) },
        )
        assertEquals(listOf(200, 200, 201), rs.map { it.statusCode() }.sorted(), rs.joinToString { it.body() })
        assertEquals(1L, st.historyRows(id))
        assertEquals(1L, f.audits(StocktakeAudit.COUNT, "document", id))
    }

    @Test
    fun `concurrent different counts of one lot both succeed and the line keeps the later one`() {
        val s = stocked("A" to 100L)
        val lot = k.lotId(s, "A")
        val id = st.created(f.token("MANAGER"), s)
        val rs = concurrently(
            { st.count(f.token("STAFF"), id, lot, 95, s.baseUnit, note = "dem lan a") },
            { st.count(f.token("MANAGER"), id, lot, 105, s.baseUnit, note = "dem lan b") },
        )
        assertEquals(listOf(201, 201), rs.map { it.statusCode() }, rs.joinToString { it.body() })
        assertEquals(2L, st.historyRows(id))
        val last = f.admin().use { it.scalarLong("SELECT counted_qty FROM stocktake_lines WHERE document_id = ? AND lot_id = ?", id, lot) }
        val newest = f.admin().use { it.scalarLong("SELECT counted_qty FROM stocktake_count_history WHERE document_id = ? ORDER BY id DESC LIMIT 1", id) }
        assertEquals(newest, last, "dòng hiện tại khớp lần đếm ghi sau cùng")
        assertEquals(emptyList<String>(), f.admin().use { LedgerInvariants.violations(it) })
    }

    @Test
    fun `concurrent creates - same SKU gives one stocktake and one busy, same requestId gives one create and one replay`() {
        val s = stocked("A" to 10L)
        val rs = concurrently(
            { st.create(f.token("MANAGER"), listOf(s.id)) },
            { st.create(f.token("OWNER"), listOf(s.id)) },
        )
        assertEquals(listOf(201, 409), rs.map { it.statusCode() }.sorted(), rs.joinToString { it.body() })
        assertEquals("STOCKTAKE_SKU_BUSY", code(rs.first { it.statusCode() == 409 }))
        assertEquals(1L, f.admin().use { it.scalarLong("SELECT count(*) FROM stocktake_lines l JOIN documents d ON d.id = l.document_id WHERE l.sku_id = ? AND d.status = 'DRAFT'", s.id) })

        val t = stocked("A" to 10L)
        val rid = UUID.randomUUID()
        val same = concurrently(
            { st.create(f.token("MANAGER"), listOf(t.id), rid) },
            { st.create(f.token("MANAGER"), listOf(t.id), rid) },
        )
        assertEquals(listOf(200, 201), same.map { it.statusCode() }.sorted(), same.joinToString { it.body() })
        assertEquals(jsonLong(same[0].body(), "id"), jsonLong(same[1].body(), "id"))
    }

    @Test
    fun `a count racing with a cancel either lands before it or is refused with STATE_CONFLICT, never after`() {
        repeat(3) {
            val s = stocked("A" to 100L)
            val lot = k.lotId(s, "A")
            val id = st.created(f.token("MANAGER"), s)
            val rs = concurrently(
                { st.count(f.token("STAFF"), id, lot, 100, s.baseUnit) },
                { rv.cancel(f.token("MANAGER"), id) },
            )
            assertEquals(200, rs[1].statusCode(), rs[1].body())
            assertTrue(rs[0].statusCode() == 201 || (rs[0].statusCode() == 409 && code(rs[0]) == "STATE_CONFLICT"), rs[0].body())
            assertEquals(if (rs[0].statusCode() == 201) 1L else 0L, st.historyRows(id))
            assertEquals("CANCELLED", st.status(id))
        }
    }

    @Test
    fun `counting while issues and receipts hit the same SKU never deadlocks and keeps the ledger consistent`() {
        val s = stocked("A" to 100000L)
        val lot = k.lotId(s, "A")
        val id = st.created(f.token("MANAGER"), s)
        val calls = (1..4).map { i -> { st.count(f.token("STAFF"), id, lot, 99000 + i, s.baseUnit, note = "dem dong thoi $i") } } +
            (1..3).map { { k.issue("STAFF", k.line(s, 10)) } } +
            (1..2).map { i -> { ib.post("MANAGER", "/api/receipts", ib.body(ib.line(s, 1, exp = k.today(60), lot = "N$i"))) } }
        val rs = concurrently(*calls.toTypedArray())
        assertTrue(rs.none { it.statusCode() >= 500 }, rs.filter { it.statusCode() >= 500 }.joinToString { it.body() })
        assertEquals(4, rs.take(4).count { it.statusCode() == 201 })
        assertEquals(4L, st.historyRows(id))
        val lastSystem = f.admin().use { it.scalarLong("SELECT system_qty FROM stocktake_count_history WHERE document_id = ? ORDER BY id DESC LIMIT 1", id) }
        assertTrue(lastSystem in (100000L - 30L)..100000L, "system_qty đọc sau khóa là một trạng thái nhất quán: $lastSystem")
        assertEquals(emptyList<String>(), f.admin().use { LedgerInvariants.violations(it) })
    }

    @Test
    fun `permissions are re-checked after waiting for the lock - a demoted creator or a deactivated counter writes nothing`() {
        val s = stocked("A" to 100L)
        val lot = k.lotId(s, "A")
        val id = st.created(f.token("MANAGER"), s)

        val mgr = rv.user("MANAGER")
        val ridC = UUID.randomUUID()
        val target = stocked("A" to 5L)
        val docs = ib.docs()
        val create = holdingRequestLock(
            ridC,
            { f.admin().use { it.exec("UPDATE app_users SET role = 'STAFF' WHERE id = ?", mgr.id) } },
        ) { st.create(mgr.token, listOf(target.id), ridC) }
        assertEquals(403, create.statusCode(), create.body())
        assertEquals(docs, ib.docs(), "người tạo bị hạ quyền khi chờ khóa: không tạo gì")

        val counter = rv.user("STAFF")
        val ridK = UUID.randomUUID()
        val count = holdingRequestLock(
            ridK,
            { f.admin().use { it.exec("UPDATE app_users SET is_active = false WHERE id = ?", counter.id) } },
        ) { st.count(counter.token, id, lot, 100, s.baseUnit, ridK) }
        assertTrue(count.statusCode() == 401 || count.statusCode() == 403, count.body())
        assertEquals(0L, st.historyRows(id))
        assertEquals(null, st.countOf(id, lot))
    }

    @Test
    fun `a failing audit rolls back stocktake creation and counting completely, and the same requestId then succeeds`() {
        val s = stocked("A" to 100L)
        val lot = k.lotId(s, "A")
        val docs = ib.docs()
        val rid = UUID.randomUUID()
        val fail = failingAudit(StocktakeAudit.CREATE) { st.create(f.token("MANAGER"), listOf(s.id), rid) }
        assertEquals(500, fail.statusCode(), fail.body())
        assertEquals("INTERNAL_ERROR", code(fail))
        assertEquals(docs, ib.docs())
        assertEquals(0L, f.admin().use { it.scalarLong("SELECT count(*) FROM idempotency_keys WHERE request_id = CAST(? AS uuid)", rid.toString()) })
        val ok = st.create(f.token("MANAGER"), listOf(s.id), rid)
        assertEquals(201, ok.statusCode(), ok.body())
        val id = jsonLong(ok.body(), "id")

        val ridK = UUID.randomUUID()
        val failCount = failingAudit(StocktakeAudit.COUNT) { st.count(f.token("STAFF"), id, lot, 100, s.baseUnit, ridK) }
        assertEquals(500, failCount.statusCode(), failCount.body())
        assertEquals(0L, st.historyRows(id))
        assertEquals(null, st.countOf(id, lot))
        assertEquals(201, st.count(f.token("STAFF"), id, lot, 100, s.baseUnit, ridK).statusCode())
        assertEquals(1L, st.historyRows(id))
        assertContains(f.auditDetail(StocktakeAudit.COUNT, "document", id), ridK.toString())
    }
}
