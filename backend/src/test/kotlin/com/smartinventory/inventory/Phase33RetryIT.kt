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
import java.sql.SQLException
import java.util.concurrent.atomic.AtomicInteger
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertTrue

/**
 * 3.3.4: 503 RETRY_LATER và retry deadlock qua HTTP thật bằng mô phỏng lỗi CÓ KIỂM SOÁT (database `si_p33_retry`).
 * Lỗi 40P01 được ném SAU KHI khối nghiệp vụ đã ghi xong, bên trong transaction, nên rollback phải xóa sạch mọi ghi rồi mới retry.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@Import(Phase33RetryIT.FlakyConfig::class)
class Phase33RetryIT {

    /** Số lần tới sẽ bị mô phỏng deadlock (giảm dần khi dùng). */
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
        private const val DB = "si_p33_retry"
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

    private fun docs(): Long = f.admin().use { it.scalarLong("SELECT count(*) FROM documents") }

    @Test
    fun `two simulated deadlocks after the write roll back fully and the third attempt succeeds with exactly one document`() {
        val s = ib.sku()
        k.receive(s, 500, "A")
        val before = docs()
        val movBefore = ib.movements(s)
        Flaky.attempts.set(0)
        Flaky.failures.set(2)
        val r = k.issue("STAFF", k.line(s, 100))
        Flaky.failures.set(0)
        assertEquals(201, r.statusCode(), r.body())
        assertEquals(3, Flaky.attempts.get())
        assertEquals(before + 1, docs())
        assertEquals(movBefore + 1, ib.movements(s))
        assertEquals(400L, ib.balance(s))
        val id = com.smartinventory.support.jsonLong(r.body(), "id")
        assertEquals(1L, f.audits("POST", "document", id))
        assertEquals(1L, f.admin().use { it.scalarLong("SELECT count(*) FROM idempotency_keys WHERE document_id = ?", id) })
        assertEquals(emptyList(), f.admin().use { LedgerInvariants.violations(it) })
    }

    @Test
    fun `exhausted retries return 503 RETRY_LATER with Retry-After and leave nothing written`() {
        val s = ib.sku()
        k.receive(s, 500, "A")
        val before = docs()
        val movBefore = ib.movements(s)
        val auditsBefore = f.admin().use { it.scalarLong("SELECT count(*) FROM audit_log") }
        val rid = java.util.UUID.randomUUID()
        Flaky.attempts.set(0)
        Flaky.failures.set(3)
        val r = k.issue("STAFF", k.line(s, 100), rid = rid)
        Flaky.failures.set(0)
        assertEquals(503, r.statusCode(), r.body())
        assertEquals("RETRY_LATER", jsonString(r.body(), "code"))
        assertNotNull(r.headers().firstValue("Retry-After").orElse(null))
        assertTrue(r.headers().firstValue("Content-Type").orElse("").startsWith("application/problem+json"))
        assertEquals(3, Flaky.attempts.get())
        assertEquals(before, docs())
        assertEquals(movBefore, ib.movements(s))
        assertEquals(500L, ib.balance(s))
        assertEquals(auditsBefore, f.admin().use { it.scalarLong("SELECT count(*) FROM audit_log") })
        // Gửi lại cùng requestId khi hệ thống hết bận: thành công, ghi đúng một lần.
        val again = k.issue("STAFF", k.line(s, 100), rid = rid)
        assertEquals(201, again.statusCode(), again.body())
        assertEquals(400L, ib.balance(s))
        assertEquals(before + 1, docs())
    }
}
