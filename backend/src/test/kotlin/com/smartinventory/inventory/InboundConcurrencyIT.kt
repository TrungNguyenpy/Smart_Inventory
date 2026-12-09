package com.smartinventory.inventory

import com.smartinventory.support.ApiFixture
import com.smartinventory.support.SharedCluster
import com.smartinventory.support.TEST_USER_PASSWORD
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
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder
import org.springframework.test.context.DynamicPropertyRegistry
import org.springframework.test.context.DynamicPropertySource
import java.time.LocalDate
import java.util.UUID
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import kotlin.test.assertContains
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

/** Đồng thời trên cùng SKU, thứ tự SKU ngược nhau và không có 500 (database `si_inbound_conc`). */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class InboundConcurrencyIT {
    companion object {
        private const val DB = "si_inbound_conc"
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
    private val k by lazy { InboundKit(f) }
    private val future = LocalDate.now().plusDays(400).toString()

    private fun <T> parallel(n: Int, task: (Int) -> T): List<T> {
        val pool = Executors.newFixedThreadPool(n)
        val start = CountDownLatch(1)
        val fs = (0 until n).map { i -> pool.submit<T> { start.await(); task(i) } }
        start.countDown()
        val out = fs.map { it.get(90, TimeUnit.SECONDS) }
        pool.shutdown()
        return out
    }

    @Test
    fun `many concurrent receipts on one sku all succeed and the balance is exact`() {
        val s = k.sku()
        val n = 12
        val codes = parallel(n) { k.post("STAFF", "/api/receipts", k.body(k.line(s, 1, exp = future))).statusCode() }
        assertTrue(codes.all { it == 201 }, codes.toString())
        assertEquals(12_000L * n, k.balance(s))
        assertEquals(n.toLong(), k.movements(s))
    }

    @Test
    fun `receipts touching two skus in opposite order do not deadlock into a 500`() {
        val a = k.sku()
        val b = k.sku()
        val n = 10
        val codes = parallel(n) { i ->
            val lines = if (i % 2 == 0) arrayOf(k.line(a, 1, exp = future), k.line(b, 1, exp = future)) else arrayOf(k.line(b, 1, exp = future), k.line(a, 1, exp = future))
            k.post("STAFF", "/api/receipts", k.body(*lines)).statusCode()
        }
        assertTrue(codes.none { it >= 500 }, codes.toString())
        val ok = codes.count { it == 201 }
        assertEquals(n, ok, codes.toString())
        assertEquals(12_000L * n, k.balance(a))
        assertEquals(12_000L * n, k.balance(b))
    }

    @Test
    fun `concurrent creation of the same new lot code yields one lot and consistent stock`() {
        val s = k.sku()
        val n = 6
        val codes = parallel(n) { k.post("STAFF", "/api/receipts", k.body(k.line(s, 1, lot = "RACE", exp = future))).statusCode() }
        assertTrue(codes.all { it == 201 }, codes.toString())
        assertEquals(1L, f.admin().use { it.scalarLong("SELECT count(*) FROM lots WHERE sku_id = ? AND lot_code = 'RACE'", s.id) })
        assertEquals(12_000L * n, k.balance(s))
    }

    @Test
    fun `concurrent same requestId and different requestIds mixed never produce a 500`() {
        val s = k.sku()
        val shared = UUID.randomUUID()
        val codes = parallel(10) { i ->
            val rid = if (i < 5) shared else UUID.randomUUID()
            k.post("MANAGER", "/api/receipts", k.body(k.line(s, 1, exp = future), rid = rid)).statusCode()
        }
        assertTrue(codes.all { it == 200 || it == 201 }, codes.toString())
        assertEquals(12_000L * 6, k.balance(s))
    }
}
