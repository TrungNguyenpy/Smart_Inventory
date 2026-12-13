package com.smartinventory.inventory

import com.smartinventory.support.ApiFixture
import com.smartinventory.support.SharedCluster
import com.smartinventory.support.TestHttp
import com.smartinventory.support.TestSecrets
import com.smartinventory.support.appProperties
import com.smartinventory.support.exec
import com.smartinventory.support.json
import com.smartinventory.support.jsonLong
import com.smartinventory.support.scalarLong
import com.smartinventory.support.scalarString
import org.junit.jupiter.api.Test
import org.springframework.boot.test.context.SpringBootTest
import org.springframework.boot.test.web.server.LocalServerPort
import org.springframework.test.context.DynamicPropertyRegistry
import org.springframework.test.context.DynamicPropertySource
import java.math.BigDecimal
import java.net.http.HttpResponse
import java.sql.Connection
import java.util.UUID
import java.util.concurrent.CyclicBarrier
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import kotlin.test.assertContains
import kotlin.test.assertEquals
import kotlin.test.assertFalse

/** Gắn đơn đã đặt vào phiếu nhập (3.5.3b): ghi sổ, preview, lỗi, đảo phiếu, tranh chấp với lệnh đóng đơn, gợi ý nhập. */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class ExpectedOrderReceiptIT {
    companion object {
        private const val DB = "si_expected_receipt"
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

    private fun order(s: TestSku, qty: Long): Long {
        val body = json("requestId" to UUID.randomUUID().toString(), "skuId" to s.id, "unitId" to s.baseUnit, "enteredQty" to qty, "expectedDate" to k.today(2))
        val r = ib.post("MANAGER", "/api/expected-orders", body)
        assertEquals(201, r.statusCode(), r.body())
        return jsonLong(r.body(), "id")
    }

    /** Dòng nhập theo đơn vị gốc, gắn đơn [orderId]. */
    private fun line(s: TestSku, qty: Long, orderId: Long?, lot: String = "L1"): String =
        json("skuId" to s.id, "unitId" to s.baseUnit, "enteredQty" to qty, "lotCode" to lot, "expiryDate" to k.today(60), "expectedOrderId" to orderId)

    private fun receipt(vararg lines: String, rid: UUID = UUID.randomUUID(), role: String = "MANAGER") =
        ib.post(role, "/api/receipts", ib.body(*lines, rid = rid))

    private fun received(vararg lines: String): Long {
        val r = receipt(*lines)
        assertEquals(201, r.statusCode(), r.body())
        return jsonLong(r.body(), "id")
    }

    private fun receivedQty(order: Long): Long = f.admin().use { it.scalarLong("SELECT received_qty FROM expected_orders WHERE id = ?", order) }
    private fun status(order: Long): String = f.admin().use { it.scalarString("SELECT status FROM expected_orders WHERE id = ?", order)!! }
    private fun close(order: Long) = assertEquals(200, f.http.send("POST", "/api/expected-orders/$order/close", null, f.token("MANAGER")).statusCode())

    private fun keys(rid: UUID): Long = f.admin().use { it.scalarLong("SELECT count(*) FROM idempotency_keys WHERE request_id = CAST(? AS uuid)", rid.toString()) }

    private fun assertProblem(r: HttpResponse<String>, status: Int, code: String) {
        assertEquals(status, r.statusCode(), r.body())
        assertContains(r.body(), "\"code\":\"$code\"")
    }

    /** Đảo phiếu nhập bằng hai MANAGER khác nhau. */
    private fun reverse(doc: Long) {
        val id = rv.requested(rv.user("MANAGER").token, doc)
        val r = rv.approve(rv.user("MANAGER").token, id)
        assertEquals(200, r.statusCode(), r.body())
    }

    @Test
    fun `partial, full and over receipt add up and leave the order open`() {
        val s = ib.sku()
        val o = order(s, 100)
        val first = receipt(line(s, 40, o), role = "STAFF") // D2: STAFF được gắn đơn khi nhập
        assertEquals(201, first.statusCode(), first.body())
        assertContains(first.body(), "\"expectedOrderId\":$o")
        assertEquals(40L, receivedQty(o))
        val detail = f.http.send("GET", "/api/documents/${jsonLong(first.body(), "id")}", null, f.token("MANAGER")).body()
        assertContains(detail, "\"expectedOrderId\":$o")

        received(line(s, 60, o, "L2"))
        assertEquals(100L, receivedQty(o))
        assertEquals("OPEN", status(o))
        received(line(s, 25, o, "L3")) // E1: nhận dư
        assertEquals(125L, receivedQty(o))
        assertEquals("OPEN", status(o))
        val view = f.http.send("GET", "/api/expected-orders/$o", null, f.token("STAFF")).body()
        assertContains(view, "\"remainingQty\":0")
        assertContains(view, "\"overdue\":false")
        assertEquals(125L, ib.balance(s))
    }

    @Test
    fun `several lines may share an order and one receipt may cover several orders`() {
        val a = ib.sku()
        val b = ib.sku()
        val oa = order(a, 100)
        val ob = order(b, 50)
        val doc = received(line(a, 10, oa, "A1"), line(b, 20, ob, "B1"), line(a, 15, oa, "A2"), line(a, 5, null, "A3"))
        assertEquals(25L, receivedQty(oa))
        assertEquals(20L, receivedQty(ob))
        assertEquals(30L, ib.balance(a))
        val detail = f.http.send("GET", "/api/documents/$doc", null, f.token("MANAGER")).body()
        assertContains(detail, "\"expectedOrderId\":null")
    }

    @Test
    fun `unknown order, another SKU and a closed order are rejected and nothing is written`() {
        val s = ib.sku()
        val other = ib.sku()
        val foreign = order(other, 10)
        val closed = order(s, 10)
        close(closed)
        val open = order(s, 10)
        val docs = ib.docs()
        for ((orderId, status, code) in listOf(
            Triple(999999999L, 422, "EXPECTED_ORDER_MISMATCH"),
            Triple(foreign, 422, "EXPECTED_ORDER_MISMATCH"),
            Triple(closed, 409, "EXPECTED_ORDER_CLOSED"),
        )) {
            val rid = UUID.randomUUID()
            val r = receipt(line(s, 5, open, "OK"), line(s, 5, orderId, "BAD"), rid = rid)
            assertProblem(r, status, code)
            assertContains(r.body(), "lines[1].expectedOrderId")
            assertEquals(0L, keys(rid))
        }
        assertEquals(docs, ib.docs())
        assertEquals(0L, ib.balance(s))
        assertEquals(0L, receivedQty(open))
    }

    @Test
    fun `opening stock cannot be linked to an order`() {
        val s = ib.sku()
        val o = order(s, 10)
        assertProblem(ib.post("MANAGER", "/api/openings", ib.body(line(s, 5, o))), 422, "VALIDATION_FAILED")
        assertEquals(0L, ib.balance(s))
    }

    @Test
    fun `resending after the order was closed returns the first result, another order id conflicts`() {
        val s = ib.sku()
        val o = order(s, 10)
        val other = order(s, 10)
        val rid = UUID.randomUUID()
        val first = receipt(line(s, 5, o), rid = rid)
        assertEquals(201, first.statusCode(), first.body())
        close(o)
        val again = receipt(line(s, 5, o), rid = rid)
        assertEquals(200, again.statusCode(), again.body())
        assertEquals(jsonLong(first.body(), "id"), jsonLong(again.body(), "id"))
        assertProblem(receipt(line(s, 5, other), rid = rid), 409, "IDEMPOTENCY_CONFLICT")
        assertEquals(5L, receivedQty(o))
        assertEquals(0L, receivedQty(other))
        assertEquals(5L, ib.balance(s))
    }

    @Test
    fun `preview shows the order, reports the same errors and writes nothing`() {
        val s = ib.sku()
        val o = order(s, 10)
        val docs = ib.docs()
        fun preview(orderId: Long) = ib.post("STAFF", "/api/receipts/preview", "{\"lines\":[" + line(s, 5, orderId) + "]}")
        val ok = preview(o)
        assertEquals(200, ok.statusCode(), ok.body())
        assertContains(ok.body(), "\"expectedOrderId\":$o")
        assertProblem(preview(999999999L), 422, "EXPECTED_ORDER_MISMATCH")
        close(o)
        assertProblem(preview(o), 409, "EXPECTED_ORDER_CLOSED")
        assertEquals(docs, ib.docs())
        assertEquals(0L, receivedQty(o))
    }

    @Test
    fun `reversing a linked receipt takes the quantity back and a closed order stays closed`() {
        val s = ib.sku()
        val open = order(s, 100)
        val closed = order(s, 100)
        val a = received(line(s, 30, open, "A"))
        val b = received(line(s, 40, closed, "B"))
        close(closed)
        reverse(a)
        reverse(b)
        assertEquals(0L, receivedQty(open))
        assertEquals("OPEN", status(open))
        assertEquals(0L, receivedQty(closed))
        assertEquals("CLOSED", status(closed))
        assertEquals(0L, ib.balance(s))
    }

    @Test
    fun `a lot conflict on a later line rolls back the received quantity`() {
        val s = ib.sku()
        val o = order(s, 100)
        k.receive(s, 10, "FIXED", exp = k.today(30))
        val r = receipt(line(s, 20, o, "NEW"), line(s, 5, o, "FIXED")) // FIXED đã có với hạn khác
        assertProblem(r, 409, "LOT_CONFLICT")
        assertEquals(0L, receivedQty(o))
        assertEquals(10L, ib.balance(s))
    }

    @Test
    fun `a backdated receipt may use an order created later`() {
        val s = ib.sku()
        val o = order(s, 100)
        val r = ib.post("MANAGER", "/api/receipts", ib.body(line(s, 10, o), extra = mapOf("occurredAt" to k.ago(24).toString())))
        assertEquals(201, r.statusCode(), r.body())
        assertEquals(10L, receivedQty(o))
    }

    @Test
    fun `a receipt that waits for a close is refused`() {
        val s = ib.sku()
        val o = order(s, 100)
        val rid = UUID.randomUUID()
        val pool = Executors.newSingleThreadExecutor()
        val token = f.token("MANAGER")
        val payload = ib.body(line(s, 10, o), rid = rid)
        f.admin().use { c: Connection ->
            c.autoCommit = false
            try {
                c.scalarLong("SELECT id FROM expected_orders WHERE id = ? FOR UPDATE", o)
                val fut = pool.submit<HttpResponse<String>> { f.http.send("POST", "/api/receipts", payload, token) }
                Thread.sleep(1500)
                assertFalse(fut.isDone, "phiếu nhập phải đang chờ khóa đơn")
                c.exec("UPDATE expected_orders SET status = 'CLOSED' WHERE id = ?", o)
                c.commit()
                assertProblem(fut.get(30, TimeUnit.SECONDS), 409, "EXPECTED_ORDER_CLOSED")
            } finally {
                c.rollback()
                pool.shutdownNow()
            }
        }
        assertEquals(0L, receivedQty(o))
        assertEquals(0L, ib.balance(s))
        assertEquals(0L, keys(rid))
    }

    @Test
    fun `receipt and close racing never leave a half state`() {
        val s = ib.sku()
        val token = f.token("MANAGER")
        val pool = Executors.newFixedThreadPool(2)
        try {
            repeat(8) { n ->
                val o = order(s, 100)
                val payload = ib.body(line(s, 10, o, "R$n"))
                val gate = CyclicBarrier(2)
                val a = pool.submit<Int> { gate.await(); f.http.send("POST", "/api/receipts", payload, token).statusCode() }
                val b = pool.submit<Int> { gate.await(); f.http.send("POST", "/api/expected-orders/$o/close", null, token).statusCode() }
                val receiptCode = a.get(30, TimeUnit.SECONDS)
                assertEquals(200, b.get(30, TimeUnit.SECONDS))
                assertEquals("CLOSED", status(o))
                assertEquals(if (receiptCode == 201) 10L else 0L, receivedQty(o), "mã phiếu nhập: $receiptCode")
                if (receiptCode != 201) assertEquals(409, receiptCode)
            }
        } finally {
            pool.shutdownNow()
        }
    }

    @Test
    fun `receiving moves quantity from O into stock so IP does not change`() {
        val s = ib.sku()
        f.admin().use { it.exec("UPDATE skus SET lead_time_days = 2, review_days = 7, safety_days = 0, manual_daily_usage = 100 WHERE id = ?", s.id) }
        val o = order(s, 500)
        fun values(): List<BigDecimal> {
            val r = f.http.send("GET", "/api/replenishment/suggestions/${s.id}", null, f.token("MANAGER"))
            assertEquals(200, r.statusCode(), r.body())
            return listOf("onOrderQty", "availableQty", "inventoryPosition").map { BigDecimal(Regex("\"$it\":(-?[0-9.]+)").find(r.body())!!.groupValues[1]) }
        }
        fun check(onOrder: Long, available: Long, ip: Long) {
            val actual = values()
            listOf(onOrder, available, ip).forEachIndexed { i, v -> assertEquals(0, actual[i].compareTo(BigDecimal.valueOf(v)), "$actual") }
        }
        check(500, 0, 500)
        val doc = received(line(s, 200, o))
        check(300, 200, 500)
        reverse(doc)
        check(500, 0, 500)
    }
}
