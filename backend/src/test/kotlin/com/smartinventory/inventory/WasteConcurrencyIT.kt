package com.smartinventory.inventory

import com.smartinventory.support.ApiFixture
import com.smartinventory.support.SharedCluster
import com.smartinventory.support.TestHttp
import com.smartinventory.support.TestSecrets
import com.smartinventory.support.appProperties
import org.junit.jupiter.api.Test
import org.springframework.boot.test.context.SpringBootTest
import org.springframework.boot.test.web.server.LocalServerPort
import org.springframework.test.context.DynamicPropertyRegistry
import org.springframework.test.context.DynamicPropertySource
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import kotlin.test.assertEquals
import kotlin.test.assertTrue

/** Hủy đồng thời trên cùng lô, hủy cùng lúc xuất hoặc nhập, thứ tự SKU ngược nhau, tồn lịch sử dưới tranh chấp (database `si_waste_conc`). */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class WasteConcurrencyIT {
    companion object {
        private const val DB = "si_waste_conc"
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
    private val w by lazy { WasteKit(ib, k) }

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
    fun `parallel wastes on one lot never exceed its stock and the losers get 409`() {
        val s = ib.sku()
        k.receive(s, 100, "A")
        val a = k.lotId(s, "A")
        val codes = parallel(12) { w.waste("STAFF", w.line(s, 30, a)).statusCode() }
        assertTrue(codes.none { it >= 500 }, codes.toString())
        assertEquals(3, codes.count { it == 201 }, codes.toString())
        assertEquals(9, codes.count { it == 409 }, codes.toString())
        assertEquals(10L, k.lotBalance(a))
    }

    @Test
    fun `wastes and issues racing on one lot never oversell or go negative`() {
        val s = ib.sku()
        k.receive(s, 1_000, "A")
        val a = k.lotId(s, "A")
        val codes = parallel(16) { i ->
            if (i % 2 == 0) w.waste("STAFF", w.line(s, 150, a)).statusCode() else k.issue("STAFF", k.line(s, 150)).statusCode()
        }
        assertTrue(codes.none { it >= 500 }, codes.toString())
        assertEquals(6, codes.count { it == 201 }, codes.toString())
        assertEquals(10, codes.count { it == 409 }, codes.toString())
        assertEquals(100L, k.lotBalance(a))
    }

    @Test
    fun `parallel wastes touching two skus in opposite order do not deadlock into a 500`() {
        val a = ib.sku()
        val b = ib.sku()
        k.receive(a, 10_000, "A")
        k.receive(b, 10_000, "B")
        val la = k.lotId(a, "A")
        val lb = k.lotId(b, "B")
        val codes = parallel(10) { i ->
            val lines = if (i % 2 == 0) arrayOf(w.line(a, 100, la), w.line(b, 100, lb)) else arrayOf(w.line(b, 100, lb), w.line(a, 100, la))
            w.waste("STAFF", *lines).statusCode()
        }
        assertTrue(codes.none { it >= 500 }, codes.toString())
        assertEquals(10, codes.count { it == 201 }, codes.toString())
        assertEquals(9_000L, ib.balance(a))
        assertEquals(9_000L, ib.balance(b))
    }

    @Test
    fun `wastes racing with receipts keep the balance exact and never negative`() {
        val s = ib.sku()
        k.receive(s, 500, "A")
        val a = k.lotId(s, "A")
        val codes = parallel(16) { i ->
            if (i % 2 == 0) w.waste("STAFF", w.line(s, 100, a)).statusCode()
            else ib.post("STAFF", "/api/receipts", ib.body(ib.line(s, 100, unit = s.baseUnit, lot = "A", exp = k.today(60)))).statusCode()
        }
        assertTrue(codes.none { it >= 500 }, codes.toString())
        val wasted = (0 until 16 step 2).count { codes[it] == 201 }
        val received = (1 until 16 step 2).count { codes[it] == 201 }
        assertEquals(8, received, codes.toString())
        assertEquals(500L + 100L * received - 100L * wasted, ib.balance(s))
        assertTrue(ib.balance(s) >= 0)
    }

    @Test
    fun `backdated wastes under contention share the historical cap of the lot`() {
        val s = ib.sku()
        k.receive(s, 100, "A", at = k.ago(10))
        k.receive(s, 1_000, "A", at = k.ago(1))
        val a = k.lotId(s, "A")
        // tại ago(5) chỉ còn 100 có thể hủy lùi: 6 yêu cầu x 30 -> đúng 3 yêu cầu thành công
        val t = k.ago(5)
        val codes = parallel(6) { w.waste("MANAGER", w.line(s, 30, a), at = t).statusCode() }
        assertTrue(codes.none { it >= 500 }, codes.toString())
        assertEquals(3, codes.count { it == 201 }, codes.toString())
        assertEquals(3, codes.count { it == 409 }, codes.toString())
        assertEquals(1_100L - 90L, ib.balance(s))
    }
}
