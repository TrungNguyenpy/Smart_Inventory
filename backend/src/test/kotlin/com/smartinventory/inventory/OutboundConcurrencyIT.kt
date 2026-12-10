package com.smartinventory.inventory

import com.smartinventory.support.ApiFixture
import com.smartinventory.support.SharedCluster
import com.smartinventory.support.TestHttp
import com.smartinventory.support.TestSecrets
import com.smartinventory.support.appProperties
import org.springframework.boot.test.context.SpringBootTest
import org.springframework.boot.test.web.server.LocalServerPort
import org.springframework.test.context.DynamicPropertyRegistry
import org.springframework.test.context.DynamicPropertySource
import org.junit.jupiter.api.Test
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import kotlin.test.assertEquals
import kotlin.test.assertTrue

/** Xuất đồng thời trên cùng SKU, thứ tự SKU ngược nhau, xuất cùng lúc nhập và tồn lịch sử dưới tranh chấp (database `si_outbound_conc`). */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class OutboundConcurrencyIT {
    companion object {
        private const val DB = "si_outbound_conc"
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
    fun `parallel issues never oversell and the losers get 409`() {
        val s = ib.sku()
        k.receive(s, 5_000, "A", exp = k.today(30))
        k.receive(s, 5_000, "B", exp = k.today(60))
        val codes = parallel(15) { k.issue("STAFF", k.line(s, 1_000)).statusCode() }
        assertTrue(codes.none { it >= 500 }, codes.toString())
        assertEquals(10, codes.count { it == 201 }, codes.toString())
        assertEquals(5, codes.count { it == 409 }, codes.toString())
        assertEquals(0L, ib.balance(s))
        assertEquals(0L, k.lotBalance(k.lotId(s, "A")) + k.lotBalance(k.lotId(s, "B")))
    }

    @Test
    fun `parallel issues touching two skus in opposite order do not deadlock into a 500`() {
        val a = ib.sku()
        val b = ib.sku()
        k.receive(a, 10_000, "A")
        k.receive(b, 10_000, "B")
        val codes = parallel(10) { i ->
            val lines = if (i % 2 == 0) arrayOf(k.line(a, 100), k.line(b, 100)) else arrayOf(k.line(b, 100), k.line(a, 100))
            k.issue("STAFF", *lines).statusCode()
        }
        assertTrue(codes.none { it >= 500 }, codes.toString())
        assertEquals(10, codes.count { it == 201 }, codes.toString())
        assertEquals(9_000L, ib.balance(a))
        assertEquals(9_000L, ib.balance(b))
    }

    @Test
    fun `issues racing with receipts keep the balance exact and never negative`() {
        val s = ib.sku()
        k.receive(s, 500, "A")
        val codes = parallel(16) { i ->
            if (i % 2 == 0) k.issue("STAFF", k.line(s, 100)).statusCode()
            else ib.post("STAFF", "/api/receipts", ib.body(ib.line(s, 100, unit = s.baseUnit, lot = "A", exp = k.today(60)))).statusCode()
        }
        assertTrue(codes.none { it >= 500 }, codes.toString())
        val issued = (0 until 16 step 2).count { codes[it] == 201 }
        val received = (1 until 16 step 2).count { codes[it] == 201 }
        assertEquals(8, received, codes.toString())
        assertEquals(500L + 100L * received - 100L * issued, ib.balance(s))
        assertTrue(ib.balance(s) >= 0)
    }

    @Test
    fun `backdated issues under contention share the historical cap`() {
        val s = ib.sku()
        k.receive(s, 100, "A", at = k.ago(10))
        k.receive(s, 1_000, "A", at = k.ago(1))
        // tai ago(5) chi con 100 co the xuat lui: 6 yeu cau x 30 -> dung 3 yeu cau thanh cong
        val t = k.ago(5)
        val codes = parallel(6) { k.issue("MANAGER", k.line(s, 30), at = t).statusCode() }
        assertTrue(codes.none { it >= 500 }, codes.toString())
        assertEquals(3, codes.count { it == 201 }, codes.toString())
        assertEquals(3, codes.count { it == 409 }, codes.toString())
        assertEquals(1_100L - 90L, ib.balance(s))
    }

    @Test
    fun `parallel overrides of the same lot are capped by the lot stock`() {
        val s = ib.sku()
        k.receive(s, 100, "A", exp = k.today(30))
        k.receive(s, 100, "B", exp = k.today(60))
        val b = k.lotId(s, "B")
        val codes = parallel(8) { k.issue("MANAGER", k.line(s, 30, lot = b, why = "tranh chap")).statusCode() }
        assertTrue(codes.none { it >= 500 }, codes.toString())
        assertEquals(3, codes.count { it == 201 }, codes.toString())
        assertEquals(10L, k.lotBalance(b))
        assertEquals(100L, k.lotBalance(k.lotId(s, "A")))
    }
}
