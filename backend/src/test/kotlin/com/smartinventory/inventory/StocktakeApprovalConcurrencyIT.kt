package com.smartinventory.inventory

import com.smartinventory.support.ApiFixture
import com.smartinventory.support.SharedCluster
import com.smartinventory.support.TestHttp
import com.smartinventory.support.TestSecrets
import com.smartinventory.support.appProperties
import com.smartinventory.support.exec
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
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

/** Duyệt kiểm kê (3.4.3) dưới tải song song: replay, hai người duyệt, đua với đếm/hủy/xuất nhập, idempotency chéo, quyền sau khi chờ khóa, rollback (database `si_stk_apr_cc`). */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class StocktakeApprovalConcurrencyIT {
    companion object {
        private const val DB = "si_stk_apr_cc"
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
    private fun replayed(r: HttpResponse<String>) = r.headers().firstValue("Idempotent-Replayed").isPresent
    private fun invariants() = assertEquals(emptyList<String>(), f.admin().use { LedgerInvariants.violations(it) })

    /** Đợt kiểm kê của một SKU mới có lô A = 100, đã đếm lô A = [counted] (kèm ghi chú). Trả (SKU, đợt, lô). */
    private fun counted(counted: Long = 80): Triple<TestSku, Long, Long> {
        val s = ib.sku()
        k.receive(s, 100, "A")
        val id = st.created(f.token("MANAGER"), s)
        val lot = k.lotId(s, "A")
        st.counted(f.token("STAFF"), id, s, lot, counted, note = "dem lai thuc te")
        return Triple(s, id, lot)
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
    fun `concurrent approvals with the same requestId post once and the others replay`() {
        val (_, id, lot) = counted()
        val rid = UUID.randomUUID()
        val rs = concurrently(
            { st.approve(f.token("MANAGER"), id, rid) },
            { st.approve(f.token("MANAGER"), id, rid) },
            { st.approve(f.token("MANAGER"), id, rid) },
        )
        assertEquals(listOf(200, 200, 200), rs.map { it.statusCode() }, rs.joinToString { it.body() })
        assertEquals(2, rs.count { replayed(it) })
        assertEquals(1L, st.movementsOf(id))
        assertEquals(listOf(lot to -20L), st.deltas(id))
        assertEquals(1L, f.audits("APPROVE", "document", id))
        assertEquals(1L, f.audits("POST", "document", id))
        assertEquals(1, rs.map { it.body() }.distinct().size, "mọi phản hồi giống nhau")
        invariants()
    }

    @Test
    fun `two different approvers racing - exactly one posts and the other gets STATE_CONFLICT`() {
        repeat(3) {
            val (_, id, _) = counted()
            val rs = concurrently(
                { st.approve(f.token("MANAGER"), id) },
                { st.approve(f.token("OWNER"), id) },
            )
            assertEquals(1, rs.count { it.statusCode() == 200 }, rs.joinToString { it.body() })
            val lost = rs.first { it.statusCode() != 200 }
            assertEquals(409, lost.statusCode(), lost.body())
            assertEquals("STATE_CONFLICT", code(lost))
            assertEquals(1L, st.movementsOf(id))
            assertEquals(1L, f.audits("APPROVE", "document", id))
        }
        invariants()
    }

    @Test
    fun `approval racing with a recount - the posted adjustment always matches the final count`() {
        repeat(3) {
            val (s, id, lot) = counted()
            val rs = concurrently(
                { st.approve(f.token("MANAGER"), id) },
                { st.count(f.token("STAFF"), id, lot, 90, s.baseUnit, note = "dem lai luc duyet") },
            )
            assertEquals(200, rs[0].statusCode(), rs[0].body())
            assertTrue(rs[1].statusCode() == 201 || (rs[1].statusCode() == 409 && code(rs[1]) == "STATE_CONFLICT"), rs[1].body())
            val line = f.admin().use { it.scalarLong("SELECT counted_qty FROM stocktake_lines WHERE document_id = ? AND lot_id = ?", id, lot) }
            val delta = st.deltas(id).single().second
            assertEquals(line - 100, delta, "điều chỉnh đã ghi = số đếm cuối cùng - tồn hệ thống")
            assertEquals(if (rs[1].statusCode() == 201) 90L else 80L, line)
        }
        invariants()
    }

    @Test
    fun `approval racing with a cancel - one wins and the stocktake ends in a consistent state`() {
        repeat(3) {
            val (_, id, _) = counted()
            val rs = concurrently(
                { st.approve(f.token("OWNER"), id) },
                { rv.cancel(f.token("MANAGER"), id) },
            )
            assertEquals(1, rs.count { it.statusCode() == 200 }, rs.joinToString { it.body() })
            assertEquals("STATE_CONFLICT", code(rs.first { it.statusCode() != 200 }))
            if (rv.status(id) == "POSTED") assertEquals(1L, st.movementsOf(id)) else assertEquals(0L, st.movementsOf(id))
        }
        invariants()
    }

    @Test
    fun `approval racing with a normal issue on the same lot keeps the stock and the history consistent`() {
        val (s, id, lot) = counted()
        val rs = concurrently(
            { st.approve(f.token("MANAGER"), id) },
            { k.issue("STAFF", k.line(s, 30)) },
        )
        assertEquals(200, rs[0].statusCode(), rs[0].body())
        assertEquals(201, rs[1].statusCode(), rs[1].body())
        assertEquals(50L, k.lotBalance(lot), "100 - 20 (kiểm kê) - 30 (xuất), dù thứ tự nào")
        invariants()
    }

    @Test
    fun `a requestId is shared with every other operation in both directions`() {
        val (s, id, lot) = counted()
        val other = ib.sku()
        val usedBeforeRid = UUID.randomUUID()
        assertEquals(201, ib.post("MANAGER", "/api/receipts", ib.body(ib.line(other, 1, exp = k.today(60)), rid = usedBeforeRid)).statusCode())
        val before = st.approve(f.token("MANAGER"), id, usedBeforeRid)
        assertEquals(409, before.statusCode(), before.body())
        assertEquals("IDEMPOTENCY_CONFLICT", code(before))
        assertEquals("DRAFT", rv.status(id))

        val rid = UUID.randomUUID()
        assertEquals(200, st.approve(f.token("MANAGER"), id, rid).statusCode())
        val docs = ib.docs()
        val attempts = listOf(
            ib.post("MANAGER", "/api/receipts", ib.body(ib.line(other, 1, exp = k.today(60)), rid = rid)),
            k.issue("STAFF", k.line(s, 1), rid = rid),
            w.waste("MANAGER", w.line(s, 1, lot), rid = rid),
            st.create(f.token("MANAGER"), listOf(other.id), rid),
            st.count(f.token("STAFF"), id, lot, 80, s.baseUnit, rid),
        )
        attempts.forEachIndexed { i, r ->
            assertEquals(409, r.statusCode(), "#$i ${r.body()}")
            assertEquals("IDEMPOTENCY_CONFLICT", code(r), "#$i")
        }
        assertEquals(docs, ib.docs())
        assertEquals(1L, f.audits("APPROVE", "document", id))
    }

    @Test
    fun `everything is re-checked after waiting for the lock - role, counter history, completeness and state`() {
        // Hạ quyền khi chờ khóa -> 403; khóa tài khoản -> 401.
        val (_, id1, _) = counted()
        val mgr = rv.user("MANAGER")
        val rid1 = UUID.randomUUID()
        val demoted = holdingRequestLock(rid1, { f.admin().use { it.exec("UPDATE app_users SET role = 'STAFF' WHERE id = ?", mgr.id) } }) { st.approve(mgr.token, id1, rid1) }
        assertEquals(403, demoted.statusCode(), demoted.body())
        val (_, id2, _) = counted()
        val mgr2 = rv.user("MANAGER")
        val rid2 = UUID.randomUUID()
        val locked = holdingRequestLock(rid2, { f.admin().use { it.exec("UPDATE app_users SET is_active = false WHERE id = ?", mgr2.id) } }) { st.approve(mgr2.token, id2, rid2) }
        assertEquals(401, locked.statusCode(), locked.body())

        // Người duyệt đếm một dòng trong lúc chờ -> 403 PERMISSION_DENIED.
        val (s3, id3, lot3) = counted()
        val me = rv.user("MANAGER")
        val rid3 = UUID.randomUUID()
        val counter = holdingRequestLock(rid3, { st.counted(me.token, id3, s3, lot3, 80, note = "dem lai") }) { st.approve(me.token, id3, rid3) }
        assertEquals(403, counter.statusCode(), counter.body())
        assertEquals("PERMISSION_DENIED", code(counter))

        // Có lô mới xuất hiện (chưa có dòng) trong lúc chờ -> 409 STOCKTAKE_INCOMPLETE.
        val (s4, id4, _) = counted()
        val rid4 = UUID.randomUUID()
        val incomplete = holdingRequestLock(rid4, { k.receive(s4, 7, "N") }) { st.approve(f.token("MANAGER"), id4, rid4) }
        assertEquals(409, incomplete.statusCode(), incomplete.body())
        assertEquals("STOCKTAKE_INCOMPLETE", code(incomplete))

        // Bị hủy trong lúc chờ -> 409 STATE_CONFLICT.
        val (_, id5, _) = counted()
        val rid5 = UUID.randomUUID()
        val cancelled = holdingRequestLock(rid5, { assertEquals(200, rv.cancel(f.token("MANAGER"), id5).statusCode()) }) { st.approve(f.token("MANAGER"), id5, rid5) }
        assertEquals(409, cancelled.statusCode(), cancelled.body())
        assertEquals("STATE_CONFLICT", code(cancelled))

        for (id in listOf(id1, id2, id3, id4, id5)) {
            assertEquals(0L, st.movementsOf(id))
            assertEquals(0L, f.audits("APPROVE", "document", id))
        }
        invariants()
    }

    @Test
    fun `a failing audit or a failing post rolls the approval back completely and the same requestId then succeeds`() {
        val (_, id, lot) = counted()
        val before = st.ledger()
        val rid = UUID.randomUUID()
        val failApprove = failingAudit("APPROVE") { st.approve(f.token("MANAGER"), id, rid) }
        assertEquals(500, failApprove.statusCode(), failApprove.body())
        assertEquals("INTERNAL_ERROR", code(failApprove))
        assertEquals("DRAFT", rv.status(id))
        assertEquals(before, st.ledger())
        assertEquals(0L, f.audits("POST", "document", id))
        assertEquals(0L, f.admin().use { it.scalarLong("SELECT count(*) FROM idempotency_keys WHERE request_id = CAST(? AS uuid)", rid.toString()) })

        val failPost = failingAudit("POST") { st.approve(f.token("MANAGER"), id, rid) }
        assertEquals(500, failPost.statusCode(), failPost.body())
        assertEquals("DRAFT", rv.status(id))
        assertEquals(before, st.ledger())

        val ok = st.approve(f.token("MANAGER"), id, rid)
        assertEquals(200, ok.statusCode(), ok.body())
        assertFalse(replayed(ok))
        assertEquals(listOf(lot to -20L), st.deltas(id))
        assertEquals(1L, f.audits("APPROVE", "document", id))
        invariants()
    }
}
