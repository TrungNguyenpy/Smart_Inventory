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

/**
 * Vòng đời phiếu đảo (3.4.1): idempotency, hủy DRAFT và từ chối, tranh chấp, mất quyền khi chờ khóa, rollback khi audit hoặc ghi sổ lỗi
 * (database `si_rev_life`). Lỗi được gây bằng trigger tạm của quản trị viên trên `audit_log` (chỉ ở database này, gỡ trong `finally`).
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class ReversalLifecycleIT {
    companion object {
        private const val DB = "si_rev_life"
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

    private fun code(r: HttpResponse<String>) = jsonString(r.body(), "code")

    /** Phiếu nhập 100 ml lô A của một SKU mới; trả (SKU, id phiếu). */
    private fun receipt(qty: Long = 100): Pair<TestSku, Long> {
        val s = ib.sku()
        return s to k.receive(s, qty, "A")
    }

    /** Gây lỗi khi INSERT `audit_log` có [action] (và `detail.type` = [type] nếu khác "*"), chạy [block], luôn gỡ trigger. */
    private fun <T> failingAudit(action: String, type: String = "*", block: () -> T): T {
        f.admin().use {
            it.createStatement().use { st ->
                st.execute(
                    "CREATE OR REPLACE FUNCTION test_fail_audit() RETURNS trigger LANGUAGE plpgsql AS \$\$ BEGIN " +
                        "IF NEW.action = TG_ARGV[0] AND (TG_ARGV[1] = '*' OR NEW.detail ->> 'type' = TG_ARGV[1]) THEN " +
                        "RAISE EXCEPTION 'test audit failure' USING ERRCODE = 'XX000'; END IF; RETURN NEW; END \$\$",
                )
                st.execute("CREATE TRIGGER test_fail_audit BEFORE INSERT ON audit_log FOR EACH ROW EXECUTE FUNCTION test_fail_audit('$action', '$type')")
            }
        }
        try {
            return block()
        } finally {
            f.admin().use { it.createStatement().use { st -> st.execute("DROP TRIGGER IF EXISTS test_fail_audit ON audit_log") } }
        }
    }

    /** Giữ khóa tư vấn của requestId để request chờ ở bước đầu tiên, đổi dữ liệu trong lúc nó chờ (cùng khuôn WasteGuardsIT). */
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

    /** Chạy các lời gọi gần như đồng thời (cùng một hiệu lệnh xuất phát). */
    private fun concurrently(vararg calls: () -> HttpResponse<String>): List<HttpResponse<String>> {
        val pool = Executors.newFixedThreadPool(calls.size)
        val start = CountDownLatch(1)
        try {
            val futures = calls.map { c -> pool.submit(Callable { start.await(); c() }) }
            start.countDown()
            return futures.map { it.get(60, TimeUnit.SECONDS) }
        } finally {
            pool.shutdownNow()
        }
    }

    @Test
    fun `request replay returns the same DRAFT and any mismatch of reason, document, actor or document type is 409 IDEMPOTENCY_CONFLICT`() {
        val (_, rec) = receipt()
        val (_, other) = receipt()
        val rid = UUID.randomUUID()
        val first = rv.request(f.token("MANAGER"), rec, rid)
        assertEquals(201, first.statusCode(), first.body())
        val rev = jsonLong(first.body(), "id")
        val again = rv.request(f.token("MANAGER"), rec, rid)
        assertEquals(200, again.statusCode(), again.body())
        assertEquals("true", again.headers().firstValue("Idempotent-Replayed").orElse(""))
        assertEquals(rev, jsonLong(again.body(), "id"))

        for (r in listOf(
            rv.request(f.token("MANAGER"), rec, rid, reason = "ly do khac"),
            rv.request(f.token("MANAGER"), other, rid),
            rv.request(f.token("OWNER"), rec, rid),
        )) {
            assertEquals(409, r.statusCode(), r.body())
            assertEquals("IDEMPOTENCY_CONFLICT", code(r))
        }
        val receiptRid = UUID.randomUUID()
        val s = ib.sku()
        assertEquals(201, ib.post("MANAGER", "/api/receipts", ib.body(ib.line(s, 1, unit = s.baseUnit, lot = "R", exp = k.today(60)), rid = receiptRid)).statusCode())
        val cross = rv.request(f.token("MANAGER"), other, receiptRid)
        assertEquals(409, cross.statusCode())
        assertEquals("IDEMPOTENCY_CONFLICT", code(cross))

        assertEquals(1L, rv.reversalsOf(rec))
        assertEquals(0L, rv.reversalsOf(other))
        assertEquals(1L, rv.audits(DocumentAudit.REQUEST_REVERSAL, rev))
        assertEquals(1L, rv.keyFor(rid))
    }

    @Test
    fun `approve replay changes nothing, a second approval is 409 STATE_CONFLICT and a request requestId cannot approve`() {
        val (_, rec) = receipt()
        val (_, rec2) = receipt()
        val rev = rv.requested(f.token("MANAGER"), rec)
        val ownerRid = UUID.randomUUID()
        assertEquals(201, rv.request(f.token("OWNER"), rec2, ownerRid).statusCode())

        val reused = rv.approve(f.token("OWNER"), rev, ownerRid)
        assertEquals(409, reused.statusCode(), reused.body())
        assertEquals("IDEMPOTENCY_CONFLICT", code(reused))
        assertEquals("DRAFT", rv.status(rev))

        val rid = UUID.randomUUID()
        assertEquals(200, rv.approve(f.token("OWNER"), rev, rid).statusCode())
        val moves = rv.movementsOf(rev)
        val replay = rv.approve(f.token("OWNER"), rev, rid)
        assertEquals(200, replay.statusCode(), replay.body())
        assertEquals("true", replay.headers().firstValue("Idempotent-Replayed").orElse(""))
        val changed = rv.approve(f.token("OWNER"), rev, rid, reason = "ly do khac")
        assertEquals(409, changed.statusCode())
        assertEquals("IDEMPOTENCY_CONFLICT", code(changed))
        val second = rv.approve(f.token("OWNER"), rev)
        assertEquals(409, second.statusCode(), second.body())
        assertEquals("STATE_CONFLICT", code(second))
        assertEquals(moves, rv.movementsOf(rev))
        assertEquals(1L, rv.audits("POST", rev))
        assertEquals(1L, rv.audits(DocumentAudit.APPROVE, rev))
    }

    @Test
    fun `requester withdraws, another manager rejects - both CANCEL with reason, repeat is a no-op, approval afterwards is refused`() {
        val (_, rec) = receipt()
        val rev = rv.requested(f.token("MANAGER"), rec)
        val c = rv.cancel(f.token("MANAGER"), rev, "rut yeu cau")
        assertEquals(200, c.statusCode(), c.body())
        assertEquals("CANCELLED", jsonString(c.body(), "status"))
        assertContains(f.auditDetail(DocumentAudit.CANCEL, "document", rev), "\"byCreator\": true")
        val again = rv.cancel(f.token("OWNER"), rev, "lan nua")
        assertEquals(200, again.statusCode())
        assertEquals("true", again.headers().firstValue("Idempotent-Replayed").orElse(""))
        assertEquals(1L, rv.audits(DocumentAudit.CANCEL, rev))
        val ap = rv.approve(f.token("OWNER"), rev)
        assertEquals(409, ap.statusCode())
        assertEquals("STATE_CONFLICT", code(ap))
        assertEquals("POSTED", rv.status(rec))

        // Yêu cầu mới sau khi rút: được phép; người khác (OWNER) từ chối
        val rev2 = rv.requested(f.token("MANAGER"), rec)
        val reject = rv.cancel(f.token("OWNER"), rev2, "khong du chung tu")
        assertEquals(200, reject.statusCode(), reject.body())
        val detail = f.auditDetail(DocumentAudit.CANCEL, "document", rev2)
        assertContains(detail, "\"byCreator\": false")
        assertContains(detail, "khong du chung tu")
        assertContains(detail, "\"reversesDocumentId\": $rec")
        val view = f.http.send("GET", "/api/documents/$rev2", null, f.token("STAFF")).body()
        assertContains(view, "\"action\":\"CANCEL\"")
        assertContains(view, "khong du chung tu")
        assertContains(f.http.send("GET", "/api/documents/$rec", null, f.token("STAFF")).body(), "\"reversal\":null")
        assertEquals(0L, rv.movementsOf(rev) + rv.movementsOf(rev2))
    }

    @Test
    fun `cancel refuses posted documents, unknown ids and missing reasons, and works for any DRAFT type including a stocktake`() {
        val (s, rec) = receipt()
        val posted = rv.cancel(f.token("OWNER"), rec)
        assertEquals(409, posted.statusCode())
        assertEquals("STATE_CONFLICT", code(posted))
        val rev = rv.requested(f.token("MANAGER"), rec)
        assertEquals(200, rv.approve(f.token("OWNER"), rev).statusCode())
        assertEquals(409, rv.cancel(f.token("OWNER"), rev).statusCode(), "phiếu đảo đã ghi sổ")
        assertEquals("REVERSED", rv.status(rec))
        assertEquals(404, rv.cancel(f.token("OWNER"), 99_999_999).statusCode())
        val noReason = rv.cancel(f.token("OWNER"), rev, reason = null)
        assertEquals(422, noReason.statusCode())
        assertContains(noReason.body(), "\"field\":\"reason\"")

        // Hủy DRAFT dùng chung: đợt kiểm kê DRAFT; người tạo bị hạ xuống STAFF vẫn hủy được phiếu của mình (D6), STAFF khác thì không
        val (s2, _) = receipt()
        val creator = rv.user("MANAGER")
        val st = rv.draftStocktake(s2, k.lotId(s2, "A"), creator.id)
        f.admin().use { it.exec("UPDATE app_users SET role = 'STAFF' WHERE id = ?", creator.id) }
        val denied = rv.cancel(f.token("STAFF"), st)
        assertEquals(403, denied.statusCode())
        assertEquals("PERMISSION_DENIED", code(denied))
        val own = rv.cancel(creator.token, st, "tao nham dot")
        assertEquals(200, own.statusCode(), own.body())
        assertEquals("CANCELLED", rv.status(st))
        assertTrue(s.id > 0)
    }

    @Test
    fun `two concurrent requests for the same document create exactly one DRAFT, the same requestId twice replays`() {
        val (_, rec) = receipt()
        val a = rv.user("MANAGER")
        val b = rv.user("MANAGER")
        val rs = concurrently({ rv.request(a.token, rec) }, { rv.request(b.token, rec) })
        assertEquals(listOf(201, 409), rs.map { it.statusCode() }.sorted(), rs.joinToString { it.body() })
        assertEquals("REVERSAL_PENDING", code(rs.first { it.statusCode() == 409 }))
        assertEquals(1L, rv.reversalsOf(rec))

        val (_, rec2) = receipt()
        val rid = UUID.randomUUID()
        val same = concurrently({ rv.request(a.token, rec2, rid) }, { rv.request(a.token, rec2, rid) })
        assertEquals(listOf(200, 201), same.map { it.statusCode() }.sorted(), same.joinToString { it.body() })
        assertEquals(jsonLong(same[0].body(), "id"), jsonLong(same[1].body(), "id"))
        assertEquals(1L, rv.reversalsOf(rec2))
        assertEquals(1L, rv.audits(DocumentAudit.REQUEST_REVERSAL, jsonLong(same[0].body(), "id")))
    }

    @Test
    fun `approve and cancel racing on the same request - exactly one wins and the documents stay consistent`() {
        repeat(4) { round ->
            val (_, rec) = receipt()
            val rev = rv.requested(f.token("MANAGER"), rec)
            val rs = concurrently({ rv.approve(f.token("OWNER"), rev) }, { rv.cancel(f.token("MANAGER"), rev, "huy dua $round") })
            assertEquals(listOf(200, 409), rs.map { it.statusCode() }.sorted(), rs.joinToString { it.body() })
            assertEquals("STATE_CONFLICT", code(rs.first { it.statusCode() == 409 }))
            when (rv.status(rev)) {
                "POSTED" -> {
                    assertEquals("REVERSED", rv.status(rec))
                    assertEquals(1L, rv.movementsOf(rev))
                    assertEquals(0L, rv.audits(DocumentAudit.CANCEL, rev))
                }
                "CANCELLED" -> {
                    assertEquals("POSTED", rv.status(rec))
                    assertEquals(0L, rv.movementsOf(rev))
                    assertEquals(0L, rv.audits("POST", rev))
                }
                else -> error("trạng thái không hợp lệ: ${rv.status(rev)}")
            }
        }
    }

    @Test
    fun `two approvers at once - one posts, the other gets 409 STATE_CONFLICT, ledger written once`() {
        val (s, rec) = receipt()
        val rev = rv.requested(f.token("OWNER"), rec)
        val a = rv.user("MANAGER")
        val b = rv.user("MANAGER")
        val rs = concurrently({ rv.approve(a.token, rev) }, { rv.approve(b.token, rev) })
        assertEquals(listOf(200, 409), rs.map { it.statusCode() }.sorted(), rs.joinToString { it.body() })
        assertEquals(1L, rv.movementsOf(rev))
        assertEquals(1L, rv.audits("POST", rev))
        assertEquals(1L, rv.audits(DocumentAudit.APPROVE, rev))
        assertEquals(0L, ib.balance(s))
    }

    @Test
    fun `receipt reversal racing an issue of the same lot never drives stock negative`() {
        repeat(3) {
            val (s, rec) = receipt(100)
            val rev = rv.requested(f.token("MANAGER"), rec)
            val rs = concurrently({ rv.approve(f.token("OWNER"), rev) }, { k.issue("STAFF", k.line(s, 30)) })
            val approved = rs[0].statusCode()
            val issued = rs[1].statusCode()
            assertTrue((approved == 200 && issued == 409) || (approved == 409 && issued == 201), "${rs[0].body()} | ${rs[1].body()}")
            assertEquals(if (approved == 200) 0L else 70L, ib.balance(s))
        }
        assertEquals(emptyList<String>(), f.admin().use { LedgerInvariants.violations(it) })
    }

    @Test
    fun `approver demoted or deactivated while waiting for the lock is refused and nothing is posted`() {
        val (_, rec) = receipt()
        val rev = rv.requested(f.token("OWNER"), rec)
        val m = rv.user("MANAGER")
        val rid = UUID.randomUUID()
        val demoted = holdingRequestLock(rid, { f.admin().use { it.exec("UPDATE app_users SET role = 'STAFF' WHERE id = ?", m.id) } }) { rv.approve(m.token, rev, rid) }
        assertEquals(403, demoted.statusCode(), demoted.body())
        assertEquals("PERMISSION_DENIED", code(demoted))

        val m2 = rv.user("MANAGER")
        val rid2 = UUID.randomUUID()
        val locked = holdingRequestLock(rid2, { f.admin().use { it.exec("UPDATE app_users SET is_active = false WHERE id = ?", m2.id) } }) { rv.approve(m2.token, rev, rid2) }
        assertEquals(401, locked.statusCode(), locked.body())

        assertEquals("DRAFT", rv.status(rev))
        assertEquals(0L, rv.movementsOf(rev))
        assertEquals(0L, rv.keyFor(rid) + rv.keyFor(rid2))
    }

    @Test
    fun `failed approval audit or failed posting rolls everything back and the same requestId then succeeds`() {
        val (s, rec) = receipt()
        val rev = rv.requested(f.token("MANAGER"), rec)
        val rid = UUID.randomUUID()
        for ((action, type) in listOf(DocumentAudit.APPROVE to "*", "POST" to "REVERSAL")) {
            val r = failingAudit(action, type) { rv.approve(f.token("OWNER"), rev, rid) }
            assertEquals(500, r.statusCode(), r.body())
            assertEquals("INTERNAL_ERROR", code(r))
            assertFalse(r.body().contains("audit_log") || r.body().contains("test audit failure"), "không lộ chi tiết SQL")
            assertEquals("DRAFT", rv.status(rev), action)
            assertEquals("POSTED", rv.status(rec), action)
            assertEquals(0L, rv.movementsOf(rev), action)
            assertEquals(0L, rv.keyFor(rid), action)
            assertEquals(0L, rv.audits("POST", rev) + rv.audits(DocumentAudit.APPROVE, rev), action)
            assertEquals(100L, ib.balance(s), action)
        }
        val ok = rv.approve(f.token("OWNER"), rev, rid)
        assertEquals(200, ok.statusCode(), ok.body())
        assertTrue(ok.headers().firstValue("Idempotent-Replayed").isEmpty, "lần ghi thật đầu tiên, không phải replay")
        assertEquals("REVERSED", rv.status(rec))
    }

    @Test
    fun `failed request audit leaves no DRAFT and no key, failed cancel audit keeps the DRAFT`() {
        val (_, rec) = receipt()
        val rid = UUID.randomUUID()
        val r = failingAudit(DocumentAudit.REQUEST_REVERSAL) { rv.request(f.token("MANAGER"), rec, rid) }
        assertEquals(500, r.statusCode(), r.body())
        assertEquals(0L, rv.reversalsOf(rec))
        assertEquals(0L, rv.keyFor(rid))

        val rev = rv.requested(f.token("MANAGER"), rec)
        val c = failingAudit(DocumentAudit.CANCEL) { rv.cancel(f.token("MANAGER"), rev) }
        assertEquals(500, c.statusCode(), c.body())
        assertEquals("DRAFT", rv.status(rev))
        assertEquals(0L, f.admin().use { it.scalarLong("SELECT count(*) FROM audit_log WHERE action = 'CANCEL' AND entity_id = ?", rev) })
        assertEquals(200, rv.cancel(f.token("MANAGER"), rev).statusCode())
    }
}
