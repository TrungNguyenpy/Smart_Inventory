package com.smartinventory.inventory

import com.smartinventory.support.ApiFixture
import com.smartinventory.support.SharedCluster
import com.smartinventory.support.TestHttp
import com.smartinventory.support.TestSecrets
import com.smartinventory.support.appProperties
import com.smartinventory.support.exec
import com.smartinventory.support.jsonString
import com.smartinventory.support.scalarLong
import com.smartinventory.support.sqlStateOf
import org.junit.jupiter.api.Test
import org.springframework.boot.test.context.SpringBootTest
import org.springframework.boot.test.web.server.LocalServerPort
import org.springframework.test.context.DynamicPropertyRegistry
import org.springframework.test.context.DynamicPropertySource
import java.net.http.HttpResponse
import java.util.UUID
import java.util.concurrent.Callable
import java.util.concurrent.Executors
import java.util.concurrent.Future
import java.util.concurrent.TimeUnit
import java.util.concurrent.locks.LockSupport
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotEquals
import kotlin.test.assertTrue

/**
 * Tranh chấp xuyên các nghiệp vụ của 3.4 (database `si_p34_cc`), dàn dựng XÁC ĐỊNH: giữ một khóa thật trong database, khởi chạy từng yêu cầu rồi chờ cho đến khi
 * `pg_stat_activity` xác nhận yêu cầu đó đang chờ khóa (chờ theo điều kiện có hạn mức thời gian, không ngủ một khoảng cố định), sau đó mới thả khóa.
 * Nhờ vậy các yêu cầu chắc chắn chồng lên nhau và thứ tự xếp hàng khóa là thứ tự khởi chạy; mọi khẳng định vẫn đúng cho cả hai thứ tự.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class Phase34ConcurrencyIT {
    companion object {
        private const val DB = "si_p34_cc"
        private val SECRET = TestSecrets.jwtSecret()
        private const val WAIT_LIMIT_NANOS = 30_000_000_000L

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
    private fun invariants() = assertEquals(emptyList<String>(), f.admin().use { LedgerInvariants.violations(it) })
    private fun lg(sql: String, vararg p: Any?): Long = f.admin().use { it.scalarLong(sql, *p) }

    private fun stocked(vararg lots: Pair<String, Long>): TestSku {
        val s = ib.sku()
        lots.forEach { k.receive(s, it.second, it.first) }
        return s
    }

    /** Số backend của database này đang chờ một khóa (khóa hàng, giao dịch hoặc khóa tư vấn). */
    private fun waiting(): Long =
        lg("SELECT count(*) FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'")

    /** Chờ (có hạn mức) đến khi có ít nhất [n] backend đang chờ khóa; quá hạn thì thất bại rõ ràng thay vì treo. */
    private fun awaitWaiting(n: Long) {
        val deadline = System.nanoTime() + WAIT_LIMIT_NANOS
        while (waiting() < n) {
            check(System.nanoTime() < deadline) { "quá hạn: không có $n yêu cầu đang chờ khóa (yêu cầu có thể đã kết thúc sớm)" }
            LockSupport.parkNanos(5_000_000)
        }
    }

    /**
     * Giữ khóa hàng của SKU [skuId] (`FOR UPDATE`, chặn mọi `FOR NO KEY UPDATE` của nghiệp vụ), khởi chạy lần lượt các [calls], mỗi yêu cầu
     * chỉ được khởi chạy sau khi yêu cầu trước đã chắc chắn đang chờ khóa, rồi thả khóa và trả kết quả theo thứ tự khởi chạy.
     */
    private fun raceBehindSkuLock(skuId: Long, vararg calls: () -> HttpResponse<String>): List<HttpResponse<String>> {
        val pool = Executors.newFixedThreadPool(calls.size)
        f.admin().use { c ->
            c.autoCommit = false
            c.prepareStatement("SELECT id FROM skus WHERE id = ? FOR UPDATE").use { it.setLong(1, skuId); it.executeQuery().close() }
            try {
                val futures = ArrayList<Future<HttpResponse<String>>>()
                calls.forEachIndexed { i, call ->
                    futures += pool.submit(Callable { call() })
                    awaitWaiting(i + 1L)
                }
                c.commit()
                return futures.map { it.get(60, TimeUnit.SECONDS) }
            } catch (e: Throwable) {
                c.rollback()
                throw e
            } finally {
                pool.shutdownNow()
            }
        }
    }

    /** Giữ khóa tư vấn của requestId: yêu cầu mang requestId đó chờ ngay bước đầu; đổi dữ liệu khi nó chờ, rồi thả khóa. */
    private fun <T> holdingRequestLock(rid: UUID, whileBlocked: () -> Unit, request: () -> T): T {
        val pool = Executors.newSingleThreadExecutor()
        f.admin().use { c ->
            c.prepareStatement("SELECT pg_advisory_lock(hashtextextended(?, 0))").use { it.setString(1, "si-inv-req:$rid"); it.execute() }
            try {
                val fut = pool.submit<T> { request() }
                awaitWaiting(1)
                assertFalse(fut.isDone, "yêu cầu phải đang chờ khóa")
                whileBlocked()
                c.prepareStatement("SELECT pg_advisory_unlock(hashtextextended(?, 0))").use { it.setString(1, "si-inv-req:$rid"); it.execute() }
                return fut.get(30, TimeUnit.SECONDS)
            } finally {
                pool.shutdownNow()
            }
        }
    }

    /** Giữ khóa hàng của phiếu [docId]: hủy DRAFT (không có requestId) chờ tại đó; đổi dữ liệu khi nó chờ, rồi thả khóa. */
    private fun <T> holdingDocLock(docId: Long, whileBlocked: () -> Unit, request: () -> T): T {
        val pool = Executors.newSingleThreadExecutor()
        f.admin().use { c ->
            c.autoCommit = false
            c.prepareStatement("SELECT id FROM documents WHERE id = ? FOR UPDATE").use { it.setLong(1, docId); it.executeQuery().close() }
            try {
                val fut = pool.submit<T> { request() }
                awaitWaiting(1)
                assertFalse(fut.isDone, "yêu cầu phải đang chờ khóa")
                whileBlocked()
                c.commit()
                return fut.get(30, TimeUnit.SECONDS)
            } catch (e: Throwable) {
                c.rollback()
                throw e
            } finally {
                pool.shutdownNow()
            }
        }
    }

    private fun demote(userId: Long) = f.admin().use { it.exec("UPDATE app_users SET role = 'STAFF' WHERE id = ?", userId) }
    private fun deactivate(userId: Long) = f.admin().use { it.exec("UPDATE app_users SET is_active = false WHERE id = ?", userId) }

    @Test
    fun `approving a stocktake and approving the reversal of an earlier ISSUE on the same lot - exactly one wins, in either lock order, and the loser changes nothing`() {
        for (stocktakeFirst in listOf(true, false)) {
            val s = ib.sku()
            k.receive(s, 100, "A")
            val lot = k.lotId(s, "A")
            val iss = rv.issued(s, 30)
            val requester = rv.user("MANAGER")
            val rev = rv.requested(requester.token, iss)
            val id = st.created(f.token("OWNER"), s)
            st.counted(f.token("STAFF"), id, s, lot, 60, note = "dem thieu so voi he thong")
            assertEquals(70L, k.lotBalance(lot))
            val approver = rv.user("MANAGER")
            val reverser = rv.user("MANAGER")

            val approveStocktake = { st.approve(approver.token, id) }
            val approveReversal = { rv.approve(reverser.token, rev) }
            val rs = if (stocktakeFirst) raceBehindSkuLock(s.id, approveStocktake, approveReversal) else raceBehindSkuLock(s.id, approveReversal, approveStocktake)
            val stocktake = if (stocktakeFirst) rs[0] else rs[1]
            val reversal = if (stocktakeFirst) rs[1] else rs[0]

            assertEquals(1, listOf(stocktake, reversal).count { it.statusCode() == 200 }, "đúng một bên thắng: ${stocktake.body()} | ${reversal.body()}")
            if (stocktake.statusCode() == 200) {
                // Kiểm kê ghi sổ trước: phiếu xuất gốc đã nằm trước mốc kiểm kê nên không còn đảo được.
                assertEquals(409, reversal.statusCode(), reversal.body())
                assertEquals("STOCKTAKE_CONFLICT", code(reversal))
                assertEquals("DRAFT", rv.status(rev))
                assertEquals("POSTED", rv.status(iss))
                assertEquals(60L, k.lotBalance(lot))
                assertEquals(1L, st.movementsOf(id))
                assertEquals(0L, rv.movementsOf(rev))
            } else {
                // Đảo ghi sổ trước: kiểm kê thành hồi tố (đảo phiếu cũ sau lúc đếm) và phải đếm lại.
                assertEquals(409, stocktake.statusCode(), stocktake.body())
                assertEquals("STOCKTAKE_RETROACTIVE", code(stocktake))
                assertEquals("DRAFT", rv.status(id))
                assertEquals("REVERSED", rv.status(iss))
                assertEquals(100L, k.lotBalance(lot))
                assertEquals(0L, st.movementsOf(id))
                assertEquals(0L, f.audits("APPROVE", "document", id))
            }
        }
        invariants()
    }

    @Test
    fun `approving a stocktake while a backdated receipt arrives for the same SKU - either the barrier refuses the receipt or the receipt makes the approval retroactive, never both`() {
        for (approveFirst in listOf(true, false)) {
            val s = ib.sku()
            k.receive(s, 100, "A", at = k.ago(1))
            val lot = k.lotId(s, "A")
            val id = st.created(f.token("MANAGER"), s)
            st.counted(f.token("STAFF"), id, s, lot, 100)
            val movementsBefore = lg("SELECT count(*) FROM stock_movements WHERE sku_id = ?", s.id)
            val approver = rv.user("MANAGER")

            val approve = { st.approve(approver.token, id) }
            val backdated = {
                ib.post(
                    "MANAGER", "/api/receipts",
                    ib.body(ib.line(s, 5, unit = s.baseUnit, lot = "A", exp = k.today(60)), extra = mapOf("occurredAt" to k.ago(0, 30).toString())),
                )
            }
            val rs = if (approveFirst) raceBehindSkuLock(s.id, approve, backdated) else raceBehindSkuLock(s.id, backdated, approve)
            val appr = if (approveFirst) rs[0] else rs[1]
            val rec = if (approveFirst) rs[1] else rs[0]

            if (appr.statusCode() == 200) {
                assertEquals(422, rec.statusCode(), "ghi lùi sau khi kiểm kê đã duyệt: ${rec.body()}")
                assertEquals("POSTED", rv.status(id))
                assertEquals(movementsBefore, lg("SELECT count(*) FROM stock_movements WHERE sku_id = ?", s.id), "phiếu bị chặn không ghi gì")
                assertEquals(100L, k.lotBalance(lot))
            } else {
                assertEquals(409, appr.statusCode(), appr.body())
                assertEquals("STOCKTAKE_RETROACTIVE", code(appr))
                assertEquals(201, rec.statusCode(), rec.body())
                assertEquals("DRAFT", rv.status(id))
                assertEquals(0L, st.movementsOf(id))
                assertEquals(105L, k.lotBalance(lot))
            }
        }
        invariants()
    }

    @Test
    fun `two stocktakes whose scopes overlap on one SKU - one is created whole, the other is refused with nothing written, and the database refuses the overlap on its own too`() {
        val a = stocked("A" to 10L)
        val shared = stocked("A" to 10L)
        val c = stocked("A" to 10L)
        val docsBefore = lg("SELECT count(*) FROM documents WHERE doc_type = 'STOCKTAKE'")
        val mgr = f.token("MANAGER")
        val owner = f.token("OWNER")

        val rs = raceBehindSkuLock(shared.id, { st.create(mgr, listOf(a.id, shared.id)) }, { st.create(owner, listOf(shared.id, c.id)) })
        assertEquals(1, rs.count { it.statusCode() == 201 }, rs.joinToString { it.body() })
        val lost = rs.first { it.statusCode() != 201 }
        assertEquals(409, lost.statusCode(), lost.body())
        assertEquals("STOCKTAKE_SKU_BUSY", code(lost))
        assertEquals(docsBefore + 1, lg("SELECT count(*) FROM documents WHERE doc_type = 'STOCKTAKE'"), "bên thua không để lại phiếu nào")
        assertEquals(
            1L,
            lg("SELECT count(DISTINCT l.document_id) FROM stocktake_lines l JOIN documents d ON d.id = l.document_id WHERE d.status = 'DRAFT' AND l.sku_id = ?", shared.id),
            "SKU dùng chung nằm trong đúng một đợt mở",
        )
        val winnerOwnsA = rs[0].statusCode() == 201
        val exclusive = if (winnerOwnsA) c else a
        assertEquals(201, st.create(mgr, listOf(exclusive.id)).statusCode(), "SKU riêng của bên thua không bị giữ lại")

        // Chốt chặn của chính database: chèn dòng của SKU đang nằm trong đợt mở khác bị trigger từ chối (SI005); giao dịch được hoàn tác nên không để lại gì.
        val ownerId = lg("SELECT id FROM app_users WHERE role = 'OWNER' ORDER BY id LIMIT 1")
        val lot = k.lotId(shared, "A")
        val state = f.admin().use { conn ->
            conn.autoCommit = false
            try {
                val doc = conn.scalarLong(
                    "INSERT INTO documents(doc_type, location_id, occurred_at, created_at, created_by, reason) " +
                        "VALUES ('STOCKTAKE', (SELECT id FROM locations WHERE code = 'MAIN'), clock_timestamp(), now(), ?, 'kiem ke') RETURNING id",
                    ownerId,
                )
                sqlStateOf { conn.exec("INSERT INTO stocktake_lines(document_id, sku_id, lot_id) VALUES (?, ?, ?)", doc, shared.id, lot) }
            } finally {
                conn.rollback()
            }
        }
        assertEquals("SI005", state)
        assertEquals(docsBefore + 2, lg("SELECT count(*) FROM documents WHERE doc_type = 'STOCKTAKE'"), "đợt của winner và đợt riêng của bên thua; giao dịch thử đã hoàn tác")
        invariants()
    }

    @Test
    fun `losing the role or the account while waiting for a lock is re-checked for reversal approval and DRAFT cancellation`() {
        val s = ib.sku()
        val rec = k.receive(s, 10, "A")
        val requester = rv.user("MANAGER")
        val rev = rv.requested(requester.token, rec)

        val demotedApprover = rv.user("MANAGER")
        val rid1 = UUID.randomUUID()
        val denied = holdingRequestLock(rid1, { demote(demotedApprover.id) }) { rv.approve(demotedApprover.token, rev, rid1) }
        assertEquals(403, denied.statusCode(), denied.body())

        val lockedApprover = rv.user("MANAGER")
        val rid2 = UUID.randomUUID()
        val locked = holdingRequestLock(rid2, { deactivate(lockedApprover.id) }) { rv.approve(lockedApprover.token, rev, rid2) }
        assertEquals(401, locked.statusCode(), locked.body())

        assertEquals("DRAFT", rv.status(rev))
        assertEquals(0L, rv.movementsOf(rev))
        assertEquals(0L, f.audits(DocumentAudit.APPROVE, "document", rev))
        assertEquals(0L, rv.keyFor(rid1) + rv.keyFor(rid2), "không khóa idempotency nào được ghi")

        val canceller = rv.user("MANAGER")
        val draft = rv.requested(f.token("OWNER"), k.receive(ib.sku(), 5, "A"))
        val cancelDenied = holdingDocLock(draft, { demote(canceller.id) }) { rv.cancel(canceller.token, draft) }
        assertEquals(403, cancelDenied.statusCode(), cancelDenied.body())
        assertEquals("PERMISSION_DENIED", code(cancelDenied))
        assertEquals("DRAFT", rv.status(draft))
        assertEquals(0L, f.audits("CANCEL", "document", draft))

        val ok = rv.approve(rv.user("MANAGER").token, rev)
        assertEquals(200, ok.statusCode(), "sau khi các yêu cầu bị từ chối, yêu cầu đảo vẫn duyệt được: ${ok.body()}")
        assertNotEquals(0L, rv.movementsOf(rev))
        assertTrue(rv.keyFor(rid1) == 0L)
        invariants()
    }
}
