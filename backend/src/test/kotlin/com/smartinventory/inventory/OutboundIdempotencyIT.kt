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
import com.smartinventory.support.jsonLong
import com.smartinventory.support.jsonString
import com.smartinventory.support.scalarLong
import org.junit.jupiter.api.Test
import java.util.UUID
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import kotlin.test.assertEquals
import kotlin.test.assertTrue

/** Idempotency của phiếu xuất trên database `si_outbound_idem`: gửi lại, actor, nội dung, audit không trùng, đồng thời. */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class OutboundIdempotencyIT {
    companion object {
        private const val DB = "si_outbound_idem"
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

    private fun stocked(qty: Long = 100, at: java.time.Instant? = null): TestSku =
        ib.sku().also { k.receive(it, qty, "A", exp = k.today(30), at = at); k.receive(it, qty, "B", exp = k.today(60), at = at) }

    @Test
    fun `replay returns 200 with the same document, one set of movements and one audit row`() {
        val s = stocked()
        val rid = UUID.randomUUID()
        val b = k.lotId(s, "B")
        val first = k.issue("MANAGER", k.line(s, 30, lot = b, why = "uu tien lo B"), rid = rid)
        assertEquals(201, first.statusCode(), first.body())
        val id = jsonLong(first.body(), "id")
        val again = k.issue("MANAGER", k.line(s, 30, lot = b, why = "uu tien lo B"), rid = rid)
        assertEquals(200, again.statusCode(), again.body())
        assertEquals("true", again.headers().firstValue("Idempotent-Replayed").get())
        assertEquals(id, jsonLong(again.body(), "id"))
        assertEquals(170L, ib.balance(s))
        assertEquals(1L, f.admin().use { it.scalarLong("SELECT count(*) FROM stock_movements WHERE document_id = ?", id) })
        assertEquals(1L, f.audits("POST", "document", id))
        assertEquals(1L, f.audits("FEFO_OVERRIDE", "document", id))
    }

    @Test
    fun `replay is built from stored data even after the stock changed`() {
        val s = stocked()
        val rid = UUID.randomUUID()
        val first = k.issue("STAFF", k.line(s, 150), rid = rid)
        assertEquals(201, first.statusCode(), first.body())
        assertEquals(201, k.issue("STAFF", k.line(s, 50)).statusCode())
        val again = k.issue("STAFF", k.line(s, 150), rid = rid)
        assertEquals(200, again.statusCode(), again.body())
        assertEquals(jsonLong(first.body(), "id"), jsonLong(again.body(), "id"))
        assertEquals(0L, ib.balance(s))
    }

    @Test
    fun `same requestId with a different actor is a conflict and writes nothing`() {
        val s = stocked()
        val rid = UUID.randomUUID()
        assertEquals(201, k.issue("MANAGER", k.line(s, 10), rid = rid).statusCode())
        val r = k.issue("OWNER", k.line(s, 10), rid = rid)
        assertEquals(409, r.statusCode(), r.body())
        assertEquals("IDEMPOTENCY_CONFLICT", jsonString(r.body(), "code"))
        assertEquals(190L, ib.balance(s))
    }

    @Test
    fun `same requestId with a different lot, reason, quantity, time or note is a conflict`() {
        val s = stocked(100, k.ago(5))
        val a = k.lotId(s, "A")
        val b = k.lotId(s, "B")
        val rid = UUID.randomUUID()
        val at = k.ago(2)
        assertEquals(201, k.issue("MANAGER", k.line(s, 10, lot = a, why = "ly do 1"), rid = rid, at = at, note = "ghi chu").statusCode())
        val variants = listOf(
            k.body(k.line(s, 10, lot = b, why = "ly do 1"), rid = rid, at = at, note = "ghi chu"),
            k.body(k.line(s, 10, lot = a, why = "ly do 2"), rid = rid, at = at, note = "ghi chu"),
            k.body(k.line(s, 11, lot = a, why = "ly do 1"), rid = rid, at = at, note = "ghi chu"),
            k.body(k.line(s, 10, lot = a, why = "ly do 1"), rid = rid, at = at.plusSeconds(1), note = "ghi chu"),
            k.body(k.line(s, 10, lot = a, why = "ly do 1"), rid = rid, at = at, note = "khac"),
            k.body(k.line(s, 10), rid = rid, at = at, note = "ghi chu"),
        )
        for (v in variants) {
            val r = ib.post("MANAGER", "/api/issues", v)
            assertEquals(409, r.statusCode(), v + " -> " + r.body())
            assertEquals("IDEMPOTENCY_CONFLICT", jsonString(r.body(), "code"))
        }
        assertEquals(190L, ib.balance(s))
    }

    @Test
    fun `a rejected request does not consume the requestId`() {
        val s = stocked(10)
        val rid = UUID.randomUUID()
        assertEquals(409, k.issue("STAFF", k.line(s, 500), rid = rid).statusCode())
        assertEquals(0L, f.admin().use { it.scalarLong("SELECT count(*) FROM idempotency_keys WHERE request_id = CAST(? AS uuid)", rid.toString()) })
        assertEquals(201, k.issue("STAFF", k.line(s, 5), rid = rid).statusCode())
    }

    @Test
    fun `an issue requestId reused for a receipt is a conflict`() {
        val s = stocked()
        val rid = UUID.randomUUID()
        assertEquals(201, k.issue("MANAGER", k.line(s, 10), rid = rid).statusCode())
        val r = ib.post("MANAGER", "/api/receipts", ib.body(ib.line(s, 1, exp = k.today(90)), rid = rid))
        assertEquals(409, r.statusCode(), r.body())
        assertEquals("IDEMPOTENCY_CONFLICT", jsonString(r.body(), "code"))
    }

    @Test
    fun `concurrent submissions of one requestId create exactly one document and one override audit`() {
        val s = stocked()
        val body = k.body(k.line(s, 20, lot = k.lotId(s, "B"), why = "dong thoi"))
        val n = 8
        val pool = Executors.newFixedThreadPool(n)
        val start = CountDownLatch(1)
        val results = (1..n).map { pool.submit<Pair<Int, Long>> { start.await(); val r = ib.post("MANAGER", "/api/issues", body); r.statusCode() to (if (r.statusCode() < 300) jsonLong(r.body(), "id") else 0L) } }
        start.countDown()
        val out = results.map { it.get(60, TimeUnit.SECONDS) }
        pool.shutdown()
        assertEquals(1, out.count { it.first == 201 }, out.toString())
        assertEquals(n - 1, out.count { it.first == 200 }, out.toString())
        val id = out.first { it.first == 201 }.second
        assertTrue(out.all { it.second == id })
        assertEquals(180L, ib.balance(s))
        assertEquals(1L, f.audits("FEFO_OVERRIDE", "document", id))
    }
}
