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
import java.net.http.HttpResponse
import java.util.UUID
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertTrue

/**
 * Nghiệm thu tích hợp 3.3.4 xuyên suốt OPENING, RECEIPT, ISSUE, WASTE, danh sách phiếu và tra cứu kho (database `si_p33`).
 * Không thêm nghiệp vụ; mọi kiểm tra kết thúc bằng [LedgerInvariants] trên toàn database.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class Phase33IntegrationIT {
    companion object {
        private const val DB = "si_p33"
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

    private fun get(role: String, path: String): HttpResponse<String> = f.http.send("GET", path, null, f.token(role))
    private fun lg(sql: String, vararg p: Any?): Long = f.admin().use { it.scalarLong(sql, *p) }
    private fun assertInvariants() = assertEquals(emptyList(), f.admin().use { LedgerInvariants.violations(it) })
    private fun uniq(p: String) = p + System.nanoTime() % 1_000_000_000

    private fun <T> parallel(n: Int, task: (Int) -> T): List<T> {
        val pool = Executors.newFixedThreadPool(n)
        val start = CountDownLatch(1)
        val fs = (0 until n).map { i -> pool.submit<T> { start.await(); task(i) } }
        start.countDown()
        val out = fs.map { it.get(120, TimeUnit.SECONDS) }
        pool.shutdown()
        return out
    }

    @Test
    fun `lifecycle opening receipt issue waste reconciles across documents, inventory queries and the ledger`() {
        val s = ib.sku()
        val op = ib.post("MANAGER", "/api/openings", ib.body(ib.line(s, 1000, unit = s.baseUnit, lot = "OP", exp = k.today(30))))
        assertEquals(201, op.statusCode(), op.body())
        k.receive(s, 500, "RC", exp = k.today(90))
        val lotOp = k.lotId(s, "OP")
        val iss = k.issue("STAFF", k.line(s, 300))
        assertEquals(201, iss.statusCode(), iss.body())
        val ws = w.waste("STAFF", w.line(s, 100, lotOp))
        assertEquals(201, ws.statusCode(), ws.body())

        assertEquals(1100L, ib.balance(s))
        assertEquals(1100L, lg("SELECT coalesce(sum(qty_delta),0) FROM stock_movements WHERE sku_id = ?", s.id))
        val stock = get("STAFF", "/api/inventory/stock?hasStock=false&q=${s.code}")
        assertEquals(200, stock.statusCode(), stock.body())
        assertEquals(1L, jsonLong(stock.body(), "totalItems"))
        assertEquals(1100L, jsonLong(stock.body(), "quantity"))
        assertEquals(2L, jsonLong(get("STAFF", "/api/inventory/lots?skuId=${s.id}").body(), "totalItems"))
        assertEquals(4L, jsonLong(get("STAFF", "/api/inventory/movements?skuId=${s.id}").body(), "totalItems"))
        val docs = get("STAFF", "/api/documents?skuId=${s.id}")
        assertEquals(4L, jsonLong(docs.body(), "totalItems"), docs.body())
        for (t in listOf("OPENING", "RECEIPT", "ISSUE", "WASTE")) {
            assertEquals(1L, jsonLong(get("STAFF", "/api/documents?skuId=${s.id}&type=$t").body(), "totalItems"), t)
        }
        // FEFO: xuất 300 lấy lô hạn gần (OP, 30 ngày) trước lô RC (90 ngày); chỉ còn 700 - 100 = 600 ở OP.
        assertEquals(600L, k.lotBalance(lotOp))
        assertInvariants()
    }

    @Test
    fun `backdated operations never break the historical non-negative stock of a lot`() {
        val s = ib.sku()
        k.receive(s, 100, "A", at = k.ago(10))
        val a = k.lotId(s, "A")
        assertEquals(201, k.issue("MANAGER", k.line(s, 80), at = k.ago(5)).statusCode())
        // Lùi về 8 giờ trước: chỉ được xuất tối đa 20 (nếu xuất 30 thì sau mốc 5 giờ tồn chạy sẽ âm).
        assertEquals(409, k.issue("MANAGER", k.line(s, 30), at = k.ago(8)).statusCode())
        assertEquals(409, w.waste("MANAGER", w.line(s, 30, a), at = k.ago(8)).statusCode())
        assertEquals(201, w.waste("MANAGER", w.line(s, 20, a), at = k.ago(8)).statusCode())
        assertEquals(409, k.issue("MANAGER", k.line(s, 1), at = k.ago(1)).statusCode())
        assertEquals(0L, k.lotBalance(a))
        assertInvariants()
    }

    @Test
    fun `every posted document has exactly one POST audit, FEFO override is extra, replay creates none`() {
        val s = ib.sku()
        k.receive(s, 100, "OLD", exp = k.today(10))
        k.receive(s, 100, "NEW", exp = k.today(60))
        val newLot = k.lotId(s, "NEW")
        val rid = UUID.randomUUID()
        val first = k.issue("MANAGER", k.line(s, 10, lot = newLot, why = "khach yeu cau lo moi"), rid = rid)
        assertEquals(201, first.statusCode(), first.body())
        val id = jsonLong(first.body(), "id")
        assertEquals(1L, f.audits("POST", "document", id))
        assertEquals(1L, f.audits("FEFO_OVERRIDE", "document", id))
        val replay = k.issue("MANAGER", k.line(s, 10, lot = newLot, why = "khach yeu cau lo moi"), rid = rid)
        assertEquals(200, replay.statusCode(), replay.body())
        assertEquals("true", replay.headers().firstValue("Idempotent-Replayed").orElse(""))
        assertEquals(1L, f.audits("POST", "document", id))
        assertEquals(1L, f.audits("FEFO_OVERRIDE", "document", id))
        val ws = w.waste("STAFF", w.line(s, 5, newLot))
        assertEquals(201, ws.statusCode(), ws.body())
        val wid = jsonLong(ws.body(), "id")
        assertEquals(1L, f.audits("POST", "document", wid))
        assertEquals(0L, f.audits("FEFO_OVERRIDE", "document", wid))
        assertInvariants()
    }

    @Test
    fun `role matrix over every 3-3 endpoint`() {
        val s = ib.sku()
        k.receive(s, 100, "A", cost = 7777)
        val reads = listOf("/api/documents", "/api/inventory/stock", "/api/inventory/lots?skuId=${s.id}", "/api/inventory/movements?skuId=${s.id}")
        for (role in listOf("OWNER", "MANAGER", "STAFF")) for (p in reads) assertEquals(200, get(role, p).statusCode(), "$role $p")
        for (p in reads + listOf("/api/receipts", "/api/issues", "/api/wastes")) {
            val r = f.http.send("GET", p, null, null)
            assertEquals(401, r.statusCode(), p)
        }
        for (path in listOf("/api/openings", "/api/receipts", "/api/issues", "/api/wastes")) {
            assertEquals(401, f.http.send("POST", path, "{}", null).statusCode(), path)
        }
        assertEquals(403, ib.post("STAFF", "/api/openings", ib.body(ib.line(s, 1, exp = k.today(30), lot = uniq("O")))).statusCode())
        assertEquals(201, ib.post("STAFF", "/api/receipts", ib.body(ib.line(s, 1, exp = k.today(30), lot = uniq("R")))).statusCode())
        assertEquals(201, k.issue("STAFF", k.line(s, 1)).statusCode())
        assertEquals(201, w.waste("STAFF", w.line(s, 1, k.lotId(s, "A"))).statusCode())
        assertTrue(get("MANAGER", "/api/inventory/lots?skuId=${s.id}").body().contains("7777"))
        assertFalse(get("STAFF", "/api/inventory/lots?skuId=${s.id}").body().contains("7777"))
        assertInvariants()
    }

    @Test
    fun `error contract is RFC 9457 and errors array appears only for validation`() {
        val s = ib.sku()
        k.receive(s, 10, "A")
        fun problem(r: HttpResponse<String>, status: Int, code: String): String {
            assertEquals(status, r.statusCode(), r.body())
            assertTrue(r.headers().firstValue("Content-Type").orElse("").startsWith("application/problem+json"), r.headers().toString())
            val b = r.body()
            assertEquals(code, jsonString(b, "code"), b)
            assertEquals(status.toLong(), jsonLong(b, "status"), b)
            assertNotNull(jsonString(b, "title"), b)
            assertNotNull(jsonString(b, "type"), b)
            assertNotNull(jsonString(b, "requestId"), b)
            return b
        }
        problem(f.http.send("GET", "/api/documents", null, null), 401, "UNAUTHENTICATED")
        problem(ib.post("STAFF", "/api/openings", ib.body(ib.line(s, 1, exp = k.today(30), lot = uniq("O")))), 403, "FORBIDDEN")
        problem(get("MANAGER", "/api/khong-ton-tai"), 404, "NOT_FOUND")
        problem(f.http.send("DELETE", "/api/receipts", null, f.token("MANAGER")), 405, "METHOD_NOT_ALLOWED")
        val v = problem(get("MANAGER", "/api/documents?page=-1"), 422, "VALIDATION_FAILED")
        assertTrue(v.contains("\"errors\""), v)
        val v2 = problem(ib.post("MANAGER", "/api/receipts", "{\"requestId\":\"" + UUID.randomUUID() + "\",\"lines\":[]}"), 422, "VALIDATION_FAILED")
        assertTrue(v2.contains("\"errors\""), v2)
        val conflict = problem(k.issue("STAFF", k.line(s, 9999)), 409, "INSUFFICIENT_STOCK")
        assertFalse(conflict.contains("\"errors\""), conflict)
        val rid = UUID.randomUUID()
        assertEquals(201, k.issue("STAFF", k.line(s, 1), rid = rid).statusCode())
        val idem = problem(k.issue("STAFF", k.line(s, 2), rid = rid), 409, "IDEMPOTENCY_CONFLICT")
        assertFalse(idem.contains("\"errors\""), idem)
        assertFalse(v.contains("Exception") || v.contains("org.springframework") || v.contains("SELECT "), v)
    }

    @Test
    fun `requestId reused across OPENING RECEIPT ISSUE and WASTE is a conflict, and each replay creates nothing new`() {
        val s = ib.sku()
        k.receive(s, 1000, "STOCK")
        val stockLot = k.lotId(s, "STOCK")
        val rids = mapOf("OPENING" to UUID.randomUUID(), "RECEIPT" to UUID.randomUUID(), "ISSUE" to UUID.randomUUID(), "WASTE" to UUID.randomUUID())
        fun send(type: String, rid: UUID): HttpResponse<String> = when (type) {
            "OPENING" -> ib.post("MANAGER", "/api/openings", ib.body(ib.line(s, 1, exp = k.today(40), lot = "L-O-$type"), rid = rid))
            "RECEIPT" -> ib.post("MANAGER", "/api/receipts", ib.body(ib.line(s, 1, exp = k.today(40), lot = "L-R-$type"), rid = rid))
            "ISSUE" -> k.issue("MANAGER", k.line(s, 5), rid = rid)
            else -> w.waste("MANAGER", w.line(s, 5, stockLot), rid = rid)
        }
        val ids = HashMap<String, Long>()
        for ((t, rid) in rids) {
            val r = send(t, rid)
            assertEquals(201, r.statusCode(), "$t ${r.body()}")
            ids[t] = jsonLong(r.body(), "id")
        }
        val docs0 = ib.docs()
        val mov0 = lg("SELECT count(*) FROM stock_movements")
        val aud0 = lg("SELECT count(*) FROM audit_log")
        for (owner in rids.keys) for (other in rids.keys - owner) {
            // Gửi requestId của [owner] qua endpoint của loại [other]: lệnh [send] dựng dòng hợp lệ cho loại đó.
            val r = send(other, rids.getValue(owner))
            assertEquals(409, r.statusCode(), "$owner -> $other: ${r.body()}")
            assertEquals("IDEMPOTENCY_CONFLICT", jsonString(r.body(), "code"), "$owner -> $other")
        }
        for (t in rids.keys) {
            val r = send(t, rids.getValue(t))
            assertEquals(200, r.statusCode(), "replay $t ${r.body()}")
            assertEquals("true", r.headers().firstValue("Idempotent-Replayed").orElse(""), t)
            assertEquals(ids.getValue(t), jsonLong(r.body(), "id"), t)
        }
        assertEquals(docs0, ib.docs())
        assertEquals(mov0, lg("SELECT count(*) FROM stock_movements"))
        assertEquals(aud0, lg("SELECT count(*) FROM audit_log"))
        // Cùng loại, khác người gọi: xung đột.
        val other = ib.post("OWNER", "/api/receipts", ib.body(ib.line(s, 1, exp = k.today(40), lot = "L-R-RECEIPT"), rid = rids.getValue("RECEIPT")))
        assertEquals(409, other.statusCode(), other.body())
        assertInvariants()
    }

    @Test
    fun `mixed concurrent receipts issues wastes and duplicate requestIds lose nothing and write nothing twice`() {
        val skus = (1..3).map { ib.sku() }
        skus.forEach { k.receive(it, 100_000, "BASE") }
        val lots = skus.map { k.lotId(it, "BASE") }
        val before = skus.map { ib.balance(it) }
        val docs0 = ib.docs()
        val dupRid = UUID.randomUUID()
        val n = 36
        val results = parallel(n) { i ->
            val a = i % 3
            val b = (i + 1) % 3
            when (i % 6) {
                0 -> "R$a" to ib.post("MANAGER", "/api/receipts", ib.body(ib.line(skus[a], 10, unit = skus[a].baseUnit, lot = "C$i", exp = k.today(50)), ib.line(skus[b], 10, unit = skus[b].baseUnit, lot = "C$i", exp = k.today(50))))
                1 -> "I$a" to k.issue("STAFF", k.line(skus[a], 7), k.line(skus[b], 7))
                2 -> "W$a" to w.waste("STAFF", w.line(skus[a], 3, lots[a]), w.line(skus[b], 3, lots[b]))
                3 -> "I$b" to k.issue("STAFF", k.line(skus[b], 4), k.line(skus[a], 4))
                4 -> "D" to k.issue("STAFF", k.line(skus[0], 5), rid = dupRid)
                else -> "W$b" to w.waste("STAFF", w.line(skus[b], 2, lots[b]), w.line(skus[a], 2, lots[a]))
            }
        }
        val codes = results.map { it.second.statusCode() }
        assertTrue(codes.none { it >= 500 }, codes.toString())
        assertTrue(codes.all { it == 200 || it == 201 }, codes.toString())
        val dups = results.filter { it.first == "D" }
        assertEquals(1, dups.count { it.second.statusCode() == 201 }, codes.toString())
        assertEquals(1, dups.map { jsonLong(it.second.body(), "id") }.toSet().size)
        assertEquals(docs0 + (n - dups.size) + 1, ib.docs())
        // Đối soát số lượng: mỗi phiếu có 2 dòng (trừ D); cộng trừ theo từng loại phiếu.
        val expected = before.toMutableList()
        for (i in 0 until n) {
            val a = i % 3
            val b = (i + 1) % 3
            when (i % 6) {
                0 -> { expected[a] += 10; expected[b] += 10 }
                1 -> { expected[a] -= 7; expected[b] -= 7 }
                2 -> { expected[a] -= 3; expected[b] -= 3 }
                3 -> { expected[b] -= 4; expected[a] -= 4 }
                4 -> if (i == results.indexOfFirst { it.first == "D" && it.second.statusCode() == 201 }) expected[0] -= 5
                else -> { expected[b] -= 2; expected[a] -= 2 }
            }
        }
        assertEquals(expected, skus.map { ib.balance(it) })
        assertInvariants()
    }
}
