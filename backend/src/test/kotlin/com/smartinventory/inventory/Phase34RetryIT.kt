package com.smartinventory.inventory

import com.smartinventory.support.ApiFixture
import com.smartinventory.support.SharedCluster
import com.smartinventory.support.TestHttp
import com.smartinventory.support.TestSecrets
import com.smartinventory.support.appProperties
import com.smartinventory.support.jsonString
import com.smartinventory.support.scalarLong
import org.junit.jupiter.api.Test
import org.springframework.boot.test.context.SpringBootTest
import org.springframework.boot.test.context.TestConfiguration
import org.springframework.boot.test.web.server.LocalServerPort
import org.springframework.context.annotation.Bean
import org.springframework.context.annotation.Import
import org.springframework.context.annotation.Primary
import org.springframework.test.context.DynamicPropertyRegistry
import org.springframework.test.context.DynamicPropertySource
import java.net.http.HttpResponse
import java.sql.SQLException
import java.util.UUID
import java.util.concurrent.atomic.AtomicInteger
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertTrue

/**
 * 3.4.4: retry deadlock và 503 RETRY_LATER cho DUYỆT KIỂM KÊ và DUYỆT ĐẢO PHIẾU qua HTTP thật (database `si_p34_retry`), bằng mô phỏng lỗi CÓ KIỂM SOÁT
 * giống `Phase33RetryIT`: 40P01 được ném SAU KHI khối nghiệp vụ đã ghi xong (post_document + audit), bên trong transaction, nên rollback phải xóa sạch
 * mọi ghi rồi mới chạy lại. Không phụ thuộc thời gian: số lần lỗi và số lần thử là bộ đếm.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@Import(Phase34RetryIT.FlakyConfig::class)
class Phase34RetryIT {

    /** Số lần tới sẽ bị mô phỏng deadlock (giảm dần khi dùng) và số lần transaction đã chạy. */
    object Flaky {
        val failures = AtomicInteger(0)
        val attempts = AtomicInteger(0)
    }

    private class FlakyTx(private val real: TxRunner) : TxRunner {
        override fun <T> inNewTransaction(block: () -> T): T = real.inNewTransaction {
            Flaky.attempts.incrementAndGet()
            val result = block()
            if (Flaky.failures.get() > 0 && Flaky.failures.decrementAndGet() >= 0) {
                throw RuntimeException(SQLException("mô phỏng deadlock", SqlStates.DEADLOCK))
            }
            result
        }
    }

    @TestConfiguration
    class FlakyConfig {
        @Bean
        @Primary
        fun flakyDeadlockRetry(tx: InventoryTx): DeadlockRetry = DeadlockRetry(FlakyTx(tx), pause = { })
    }

    companion object {
        private const val DB = "si_p34_retry"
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
    private fun lg(sql: String, vararg p: Any?): Long = f.admin().use { it.scalarLong(sql, *p) }
    private fun invariants() = assertEquals(emptyList<String>(), f.admin().use { LedgerInvariants.violations(it) })
    private fun keys(rid: UUID): Long = lg("SELECT count(*) FROM idempotency_keys WHERE request_id = CAST(? AS uuid)", rid.toString())

    /** Chạy [call] với [failures] lần deadlock mô phỏng; trả (phản hồi, số lần transaction đã chạy). */
    private fun withDeadlocks(failures: Int, call: () -> HttpResponse<String>): Pair<HttpResponse<String>, Int> {
        Flaky.attempts.set(0)
        Flaky.failures.set(failures)
        try {
            val r = call()
            return r to Flaky.attempts.get()
        } finally {
            Flaky.failures.set(0)
        }
    }

    private class Counted(val s: TestSku, val id: Long, val lot: Long)

    /** Đợt kiểm kê của một SKU mới (lô A = 100) đã đếm lô A = 80. */
    private fun counted(): Counted {
        val s = ib.sku()
        k.receive(s, 100, "A")
        val lot = k.lotId(s, "A")
        val id = st.created(f.token("MANAGER"), s)
        st.counted(f.token("STAFF"), id, s, lot, 80, note = "dem thieu 20")
        return Counted(s, id, lot)
    }

    @Test
    fun `simulated deadlocks after the write roll back fully and the stocktake approval and the reversal approval each succeed on a later attempt exactly once`() {
        val c = counted()
        val approver = rv.user("MANAGER")
        val rid = UUID.randomUUID()
        val (r, attempts) = withDeadlocks(2) { st.approve(approver.token, c.id, rid) }
        assertEquals(200, r.statusCode(), r.body())
        assertEquals(3, attempts, "hai lần bị hủy rồi lần thứ ba thành công")
        assertEquals("POSTED", rv.status(c.id))
        assertEquals(listOf(c.lot to -20L), st.deltas(c.id))
        assertEquals(80L, k.lotBalance(c.lot))
        assertEquals(1L, st.movementsOf(c.id))
        assertEquals(1L, f.audits("APPROVE", "document", c.id))
        assertEquals(1L, f.audits("POST", "document", c.id))
        assertEquals(1L, keys(rid))

        val s = ib.sku()
        val rec = k.receive(s, 40, "A")
        val requester = rv.user("MANAGER")
        val rev = rv.requested(requester.token, rec)
        val reverser = rv.user("MANAGER")
        val rid2 = UUID.randomUUID()
        val (r2, attempts2) = withDeadlocks(1) { rv.approve(reverser.token, rev, rid2) }
        assertEquals(200, r2.statusCode(), r2.body())
        assertEquals(2, attempts2)
        assertEquals("POSTED", rv.status(rev))
        assertEquals("REVERSED", rv.status(rec))
        assertEquals(1L, rv.movementsOf(rev))
        assertEquals(0L, k.lotBalance(k.lotId(s, "A")))
        assertEquals(1L, f.audits(DocumentAudit.APPROVE, "document", rev))
        assertEquals(1L, f.audits("POST", "document", rev))
        assertEquals(1L, keys(rid2))
        invariants()
    }

    @Test
    fun `exhausted retries answer 503 RETRY_LATER for both approvals, leave nothing written, and the same requestId then succeeds`() {
        val c = counted()
        val approver = rv.user("MANAGER")
        val rid = UUID.randomUUID()
        val before = st.ledger()
        val audits = lg("SELECT count(*) FROM audit_log")
        val (r, attempts) = withDeadlocks(3) { st.approve(approver.token, c.id, rid) }
        assertEquals(503, r.statusCode(), r.body())
        assertEquals("RETRY_LATER", code(r))
        assertNotNull(r.headers().firstValue("Retry-After").orElse(null))
        assertTrue(r.headers().firstValue("Content-Type").orElse("").startsWith("application/problem+json"))
        assertEquals(3, attempts)
        assertEquals("DRAFT", rv.status(c.id))
        assertEquals(before, st.ledger())
        assertEquals(audits, lg("SELECT count(*) FROM audit_log"))
        assertEquals(0L, keys(rid))
        val ok = st.approve(approver.token, c.id, rid)
        assertEquals(200, ok.statusCode(), ok.body())
        assertFalse(ok.headers().firstValue("Idempotent-Replayed").isPresent, "lần ghi thật đầu tiên, không phải replay")
        assertEquals(listOf(c.lot to -20L), st.deltas(c.id))
        assertEquals(1L, f.audits("APPROVE", "document", c.id))

        val s = ib.sku()
        val rec = k.receive(s, 40, "A")
        val rev = rv.requested(rv.user("MANAGER").token, rec)
        val reverser = rv.user("MANAGER")
        val rid2 = UUID.randomUUID()
        val before2 = lg("SELECT count(*) FROM stock_movements")
        val audits2 = lg("SELECT count(*) FROM audit_log")
        val (r2, attempts2) = withDeadlocks(3) { rv.approve(reverser.token, rev, rid2) }
        assertEquals(503, r2.statusCode(), r2.body())
        assertEquals("RETRY_LATER", code(r2))
        assertNotNull(r2.headers().firstValue("Retry-After").orElse(null))
        assertEquals(3, attempts2)
        assertEquals("DRAFT", rv.status(rev))
        assertEquals("POSTED", rv.status(rec))
        assertEquals(before2, lg("SELECT count(*) FROM stock_movements"))
        assertEquals(audits2, lg("SELECT count(*) FROM audit_log"))
        assertEquals(0L, keys(rid2))
        val ok2 = rv.approve(reverser.token, rev, rid2)
        assertEquals(200, ok2.statusCode(), ok2.body())
        assertEquals("REVERSED", rv.status(rec))
        assertEquals(1L, f.audits(DocumentAudit.APPROVE, "document", rev))
        invariants()
    }
}
