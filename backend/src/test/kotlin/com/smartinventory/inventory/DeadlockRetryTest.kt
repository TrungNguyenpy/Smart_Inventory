package com.smartinventory.inventory

import com.smartinventory.error.ApiException
import org.junit.jupiter.api.Test
import java.sql.SQLException
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertTrue

class DeadlockRetryTest {
    private class CountingTx : TxRunner {
        var begun = 0
        var committed = 0
        var rolledBack = 0
        override fun <T> inNewTransaction(block: () -> T): T {
            begun++
            return try { block().also { committed++ } } catch (e: Throwable) { rolledBack++; throw e }
        }
    }

    private fun deadlock() = RuntimeException("wrapped", SQLException("deadlock detected", "40P01"))

    @Test
    fun `deadlock reruns the whole block in a new transaction and then succeeds`() {
        val tx = CountingTx()
        var calls = 0
        val r = DeadlockRetry(tx, 3) { }.run { calls++; if (calls < 3) throw deadlock(); "ok" }
        assertEquals("ok", r)
        assertEquals(3, tx.begun)
        assertEquals(2, tx.rolledBack)
        assertEquals(1, tx.committed)
    }

    @Test
    fun `exhausted attempts give 503 RETRY_LATER with Retry-After`() {
        val tx = CountingTx()
        val e = assertFailsWith<ApiException> { DeadlockRetry(tx, 3) { }.run<String> { throw deadlock() } }
        assertEquals("RETRY_LATER", e.code)
        assertEquals(503, e.status.value())
        assertEquals("1", e.headers["Retry-After"])
        assertEquals(3, tx.begun)
        assertEquals(0, tx.committed)
    }

    @Test
    fun `other errors are not retried`() {
        val tx = CountingTx()
        assertFailsWith<IllegalStateException> { DeadlockRetry(tx, 3) { }.run<String> { throw IllegalStateException("x") } }
        assertEquals(1, tx.begun)
        val tx2 = CountingTx()
        assertFailsWith<RuntimeException> { DeadlockRetry(tx2, 3) { }.run<String> { throw RuntimeException(SQLException("serialization", "40001")) } }
        assertEquals(1, tx2.begun)
    }

    @Test
    fun `SqlStates finds the state anywhere in the cause chain and next exceptions`() {
        assertTrue(SqlStates.has(RuntimeException(RuntimeException(SQLException("a", "40P01"))), SqlStates.DEADLOCK))
        val head = SQLException("h", "00000").also { it.nextException = SQLException("n", "SI409") }
        assertTrue(SqlStates.has(RuntimeException(head), SqlStates.IDEMPOTENCY))
        assertTrue(!SqlStates.has(RuntimeException("none"), SqlStates.DEADLOCK))
    }

    @Test
    fun `pause is called between attempts only`() {
        val pauses = ArrayList<Int>()
        runCatching { DeadlockRetry(CountingTx(), 3) { pauses.add(it) }.run<String> { throw deadlock() } }
        assertEquals(listOf(1, 2), pauses)
    }
}
