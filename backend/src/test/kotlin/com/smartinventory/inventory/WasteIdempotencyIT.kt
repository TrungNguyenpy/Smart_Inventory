package com.smartinventory.inventory

import com.smartinventory.support.ApiFixture
import com.smartinventory.support.SharedCluster
import com.smartinventory.support.TestHttp
import com.smartinventory.support.TestSecrets
import com.smartinventory.support.appProperties
import com.smartinventory.support.jsonLong
import com.smartinventory.support.jsonString
import com.smartinventory.support.scalarLong
import org.junit.jupiter.api.Test
import org.springframework.boot.test.context.SpringBootTest
import org.springframework.boot.test.web.server.LocalServerPort
import org.springframework.test.context.DynamicPropertyRegistry
import org.springframework.test.context.DynamicPropertySource
import java.util.UUID
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import kotlin.test.assertEquals
import kotlin.test.assertTrue

/** Idempotency của hủy hàng: gửi lại, xung đột, requestId dùng chéo loại phiếu, đồng thời (database `si_waste_idem`). */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class WasteIdempotencyIT {
    companion object {
        private const val DB = "si_waste_idem"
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

    private fun stocked(qty: Long = 100, at: java.time.Instant? = null): TestSku =
        ib.sku().also { k.receive(it, qty, "A", exp = k.today(30), at = at); k.receive(it, qty, "B", exp = k.today(60), at = at) }

    @Test
    fun `replay returns 200 with the same document, one set of movements and one POST audit`() {
        val s = stocked()
        val rid = UUID.randomUUID()
        val a = k.lotId(s, "A")
        val first = w.waste("STAFF", w.line(s, 30, a), rid = rid)
        assertEquals(201, first.statusCode(), first.body())
        val id = jsonLong(first.body(), "id")
        val again = w.waste("STAFF", w.line(s, 30, a), rid = rid)
        assertEquals(200, again.statusCode(), again.body())
        assertEquals("true", again.headers().firstValue("Idempotent-Replayed").get())
        assertEquals(id, jsonLong(again.body(), "id"))
        assertEquals(170L, ib.balance(s))
        assertEquals(1L, f.admin().use { it.scalarLong("SELECT count(*) FROM stock_movements WHERE document_id = ?", id) })
        assertEquals(1L, f.audits("POST", "document", id))
        assertEquals(0L, f.audits("FEFO_OVERRIDE", "document", id))
    }

    @Test
    fun `replay is built from stored data even after the stock changed`() {
        val s = stocked()
        val rid = UUID.randomUUID()
        val a = k.lotId(s, "A")
        val first = w.waste("STAFF", w.line(s, 100, a), rid = rid)
        assertEquals(201, first.statusCode(), first.body())
        k.receive(s, 5, "C")
        val again = w.waste("STAFF", w.line(s, 100, a), rid = rid)
        assertEquals(200, again.statusCode(), again.body())
        assertEquals(jsonLong(first.body(), "id"), jsonLong(again.body(), "id"))
        assertEquals(0L, k.lotBalance(a))
    }

    @Test
    fun `same requestId with a different actor is a conflict and writes nothing`() {
        val s = stocked()
        val rid = UUID.randomUUID()
        val a = k.lotId(s, "A")
        assertEquals(201, w.waste("MANAGER", w.line(s, 10, a), rid = rid).statusCode())
        val r = w.waste("OWNER", w.line(s, 10, a), rid = rid)
        assertEquals(409, r.statusCode(), r.body())
        assertEquals("IDEMPOTENCY_CONFLICT", jsonString(r.body(), "code"))
        assertEquals(190L, ib.balance(s))
    }

    @Test
    fun `same requestId with a different lot, reason, quantity, time or line order is a conflict`() {
        val s = stocked(100, k.ago(5))
        val a = k.lotId(s, "A")
        val b = k.lotId(s, "B")
        val rid = UUID.randomUUID()
        val at = k.ago(2)
        assertEquals(201, w.waste("MANAGER", w.line(s, 10, a), w.line(s, 5, b), rid = rid, at = at, reason = "ly do 1").statusCode())
        val variants = listOf(
            w.body(w.line(s, 10, b), w.line(s, 5, b), rid = rid, at = at, reason = "ly do 1"),
            w.body(w.line(s, 10, a), w.line(s, 5, b), rid = rid, at = at, reason = "ly do 2"),
            w.body(w.line(s, 11, a), w.line(s, 5, b), rid = rid, at = at, reason = "ly do 1"),
            w.body(w.line(s, 10, a), w.line(s, 5, b), rid = rid, at = at.plusSeconds(1), reason = "ly do 1"),
            w.body(w.line(s, 5, b), w.line(s, 10, a), rid = rid, at = at, reason = "ly do 1"),
            w.body(w.line(s, 10, a), rid = rid, at = at, reason = "ly do 1"),
        )
        for (v in variants) {
            val r = ib.post("MANAGER", "/api/wastes", v)
            assertEquals(409, r.statusCode(), v + " -> " + r.body())
            assertEquals("IDEMPOTENCY_CONFLICT", jsonString(r.body(), "code"))
        }
        assertEquals(185L, ib.balance(s))
    }

    @Test
    fun `a rejected request does not consume the requestId`() {
        val s = stocked(10)
        val rid = UUID.randomUUID()
        val a = k.lotId(s, "A")
        assertEquals(409, w.waste("STAFF", w.line(s, 500, a), rid = rid).statusCode())
        assertEquals(0L, f.admin().use { it.scalarLong("SELECT count(*) FROM idempotency_keys WHERE request_id = CAST(? AS uuid)", rid.toString()) })
        assertEquals(201, w.waste("STAFF", w.line(s, 5, a), rid = rid).statusCode())
    }

    @Test
    fun `a requestId is never shared between a waste and an issue`() {
        val s = stocked()
        val a = k.lotId(s, "A")
        val r1 = UUID.randomUUID()
        assertEquals(201, w.waste("MANAGER", w.line(s, 10, a), rid = r1).statusCode())
        val asIssue = k.issue("MANAGER", k.line(s, 10), rid = r1)
        assertEquals(409, asIssue.statusCode(), asIssue.body())
        assertEquals("IDEMPOTENCY_CONFLICT", jsonString(asIssue.body(), "code"))
        val r2 = UUID.randomUUID()
        assertEquals(201, k.issue("MANAGER", k.line(s, 10), rid = r2).statusCode())
        val asWaste = w.waste("MANAGER", w.line(s, 10, a), rid = r2)
        assertEquals(409, asWaste.statusCode(), asWaste.body())
        assertEquals("IDEMPOTENCY_CONFLICT", jsonString(asWaste.body(), "code"))
        assertEquals(180L, ib.balance(s))
    }

    @Test
    fun `concurrent submissions of one requestId create exactly one document`() {
        val s = stocked()
        val body = w.body(w.line(s, 20, k.lotId(s, "B")))
        val n = 8
        val pool = Executors.newFixedThreadPool(n)
        val start = CountDownLatch(1)
        val results = (1..n).map { pool.submit<Pair<Int, Long>> { start.await(); val r = ib.post("STAFF", "/api/wastes", body); r.statusCode() to (if (r.statusCode() < 300) jsonLong(r.body(), "id") else 0L) } }
        start.countDown()
        val out = results.map { it.get(60, TimeUnit.SECONDS) }
        pool.shutdown()
        assertEquals(1, out.count { it.first == 201 }, out.toString())
        assertEquals(n - 1, out.count { it.first == 200 }, out.toString())
        assertEquals(1, out.map { it.second }.toSet().size, out.toString())
        assertEquals(180L, ib.balance(s))
        assertTrue(out.none { it.first >= 500 }, out.toString())
    }
}
