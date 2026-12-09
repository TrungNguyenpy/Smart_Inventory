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

/** Idempotency của nhập kho trên database `si_inbound_idem`: actor, loại phiếu, occurredAt, nội dung và đồng thời. */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class InboundIdempotencyIT {
    companion object {
        private const val DB = "si_inbound_idem"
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

    @Test
    fun `replay returns 200 with the same document, one movement and one audit row`() {
        val s = k.sku()
        val body = k.body(k.line(s, 2, exp = future))
        val first = k.post("MANAGER", "/api/receipts", body)
        assertEquals(201, first.statusCode(), first.body())
        assertTrue(first.headers().firstValue("Idempotent-Replayed").isEmpty)
        val again = k.post("MANAGER", "/api/receipts", body)
        assertEquals(200, again.statusCode(), again.body())
        assertEquals("true", again.headers().firstValue("Idempotent-Replayed").get())
        assertEquals(first.body(), again.body(), "bản phát lại phải khớp dữ liệu đã lưu")
        val id = jsonLong(first.body(), "id")
        assertEquals(1L, k.movements(s))
        assertEquals(24_000L, k.balance(s))
        assertEquals(1L, f.audits("POST", "document", id))
    }

    @Test
    fun `numerically equal payload and a changed confirm flag are still the same request`() {
        val s = k.sku()
        val rid = UUID.randomUUID()
        assertEquals(201, k.post("STAFF", "/api/receipts", k.body(k.line(s, 2, exp = future), rid = rid)).statusCode())
        val same = k.post("STAFF", "/api/receipts", k.body(k.line(s, java.math.BigDecimal("2.000"), exp = future), rid = rid, extra = mapOf("confirmLargeQuantity" to true)))
        assertEquals(200, same.statusCode(), same.body())
        assertEquals(24_000L, k.balance(s))
    }

    @Test
    fun `same requestId with a different actor is a conflict and writes nothing`() {
        val s = k.sku()
        val rid = UUID.randomUUID()
        val line = k.line(s, 1, exp = future)
        assertEquals(201, k.post("MANAGER", "/api/receipts", k.body(line, rid = rid)).statusCode())
        val other = k.post("STAFF", "/api/receipts", k.body(line, rid = rid))
        assertEquals(409, other.statusCode(), other.body())
        assertEquals("IDEMPOTENCY_CONFLICT", jsonString(other.body(), "code"))
        assertEquals(12_000L, k.balance(s))
    }

    @Test
    fun `same requestId with a different document type is a conflict`() {
        val s = k.sku()
        val rid = UUID.randomUUID()
        val line = k.line(s, 1, exp = future)
        assertEquals(201, k.post("MANAGER", "/api/receipts", k.body(line, rid = rid)).statusCode())
        val o = k.post("MANAGER", "/api/openings", k.body(line, rid = rid))
        assertEquals(409, o.statusCode(), o.body())
        assertEquals("IDEMPOTENCY_CONFLICT", jsonString(o.body(), "code"))
        assertEquals(12_000L, k.balance(s))
    }

    @Test
    fun `same requestId with a different or added occurredAt is a conflict`() {
        val s = k.sku()
        val line = k.line(s, 1, exp = future)
        val t1 = java.time.OffsetDateTime.now(java.time.ZoneOffset.UTC).minusMinutes(1).toString()
        val t2 = java.time.OffsetDateTime.now(java.time.ZoneOffset.UTC).minusSeconds(30).toString()
        val rid = UUID.randomUUID()
        assertEquals(201, k.post("MANAGER", "/api/receipts", k.body(line, rid = rid, extra = mapOf("occurredAt" to t1))).statusCode())
        assertEquals(409, k.post("MANAGER", "/api/receipts", k.body(line, rid = rid, extra = mapOf("occurredAt" to t2))).statusCode())
        assertEquals(409, k.post("MANAGER", "/api/receipts", k.body(line, rid = rid)).statusCode(), "bỏ occurredAt là nội dung khác")
        val rid2 = UUID.randomUUID()
        assertEquals(201, k.post("MANAGER", "/api/receipts", k.body(line, rid = rid2)).statusCode())
        assertEquals(409, k.post("MANAGER", "/api/receipts", k.body(line, rid = rid2, extra = mapOf("occurredAt" to t1))).statusCode(), "thêm occurredAt là nội dung khác")
        assertEquals(24_000L, k.balance(s))
    }

    @Test
    fun `same requestId with different content, line count or order is a conflict`() {
        val s = k.sku()
        val a = k.sku()
        val rid = UUID.randomUUID()
        assertEquals(201, k.post("MANAGER", "/api/receipts", k.body(k.line(s, 1, exp = future), k.line(a, 1, exp = future), rid = rid)).statusCode())
        assertEquals(409, k.post("MANAGER", "/api/receipts", k.body(k.line(s, 2, exp = future), k.line(a, 1, exp = future), rid = rid)).statusCode())
        assertEquals(409, k.post("MANAGER", "/api/receipts", k.body(k.line(s, 1, exp = future), rid = rid)).statusCode())
        assertEquals(409, k.post("MANAGER", "/api/receipts", k.body(k.line(a, 1, exp = future), k.line(s, 1, exp = future), rid = rid)).statusCode())
        assertEquals(409, k.post("MANAGER", "/api/receipts", k.body(k.line(s, 1, exp = future), k.line(a, 1, exp = future), k.line(a, 1, exp = future), rid = rid)).statusCode())
        assertEquals(12_000L, k.balance(s))
    }

    @Test
    fun `a rejected request does not consume the requestId`() {
        val s = k.sku()
        val rid = UUID.randomUUID()
        assertEquals(422, k.post("STAFF", "/api/receipts", k.body(k.line(s, 0, exp = future), rid = rid)).statusCode())
        assertEquals(201, k.post("STAFF", "/api/receipts", k.body(k.line(s, 1, exp = future), rid = rid)).statusCode())
        val c = k.sku()
        assertEquals(201, k.post("STAFF", "/api/receipts", k.body(k.line(c, 1, lot = "Q", exp = future))).statusCode())
        val rid2 = UUID.randomUUID()
        val conflict = k.post("STAFF", "/api/receipts", k.body(k.line(c, 1, lot = "Q", exp = LocalDate.now().plusDays(450).toString()), rid = rid2))
        assertEquals(409, conflict.statusCode())
        assertEquals(201, k.post("STAFF", "/api/receipts", k.body(k.line(c, 1, lot = "Q", exp = future), rid = rid2)).statusCode())
    }

    @Test
    fun `concurrent submissions of one requestId create exactly one document`() {
        val s = k.sku()
        val body = k.body(k.line(s, 1, exp = future))
        val n = 8
        val pool = Executors.newFixedThreadPool(n)
        val start = CountDownLatch(1)
        val results = (1..n).map { pool.submit<Pair<Int, String?>> { start.await(); val r = k.post("MANAGER", "/api/receipts", body); r.statusCode() to r.headers().firstValue("Idempotent-Replayed").orElse(null) } }
        start.countDown()
        val codes = results.map { it.get(60, TimeUnit.SECONDS) }
        pool.shutdown()
        assertEquals(1, codes.count { it.first == 201 }, codes.toString())
        assertEquals(n - 1, codes.count { it.first == 200 && it.second == "true" }, codes.toString())
        assertEquals(12_000L, k.balance(s))
        assertEquals(1L, k.movements(s))
    }
}
