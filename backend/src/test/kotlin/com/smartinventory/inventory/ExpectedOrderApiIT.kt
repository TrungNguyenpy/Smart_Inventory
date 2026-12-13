package com.smartinventory.inventory

import com.smartinventory.support.ApiFixture
import com.smartinventory.support.SharedCluster
import com.smartinventory.support.TEST_USER_PASSWORD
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
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder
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
import kotlin.test.assertTrue

/** API đơn đã đặt (3.5.3a): quyền, kiểm tra dữ liệu, idempotency, dời ngày, đóng, audit, tranh chấp, ảnh hưởng gợi ý nhập. */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class ExpectedOrderApiIT {
    companion object {
        private const val DB = "si_expected"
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
    private val encoder = BCryptPasswordEncoder(10)

    private fun send(method: String, path: String, body: String? = null, role: String = "MANAGER"): HttpResponse<String> =
        f.http.send(method, path, body, f.token(role))

    private fun body(s: TestSku, qty: Any = 2, unit: Long = s.box, date: String = k.today(3), rid: UUID = UUID.randomUUID()): String =
        json("requestId" to rid.toString(), "skuId" to s.id, "unitId" to unit, "enteredQty" to qty, "expectedDate" to date)

    private fun create(payload: String, role: String = "MANAGER") = send("POST", "/api/expected-orders", payload, role)

    private fun created(s: TestSku, qty: Any = 2, unit: Long = s.box, date: String = k.today(3)): Long {
        val r = create(body(s, qty, unit, date))
        assertEquals(201, r.statusCode(), r.body())
        return jsonLong(r.body(), "id")
    }

    private fun reschedule(id: Long, date: String, role: String = "MANAGER") =
        send("POST", "/api/expected-orders/$id/reschedule", json("expectedDate" to date), role)

    private fun close(id: Long, role: String = "MANAGER") = send("POST", "/api/expected-orders/$id/close", null, role)

    private fun ordersOf(s: TestSku): Long = f.admin().use { it.scalarLong("SELECT count(*) FROM expected_orders WHERE sku_id = ?", s.id) }
    private fun replayed(r: HttpResponse<String>) = r.headers().firstValue("Idempotent-Replayed").orElse(null)
    private fun audits(action: String, id: Long) = f.audits(action, "expected_order", id)

    private fun assertProblem(r: HttpResponse<String>, status: Int, code: String) {
        assertEquals(status, r.statusCode(), r.body())
        assertContains(r.body(), "\"code\":\"$code\"")
        assertContains(r.body(), "requestId")
    }

    private fun newUser(role: String): Pair<String, Long> {
        val name = "eo" + role.lowercase() + System.nanoTime() % 1_000_000_000
        f.admin().use { it.exec("INSERT INTO app_users(username, password_hash, full_name, role) VALUES (?, ?, ?, ?)", name, encoder.encode(TEST_USER_PASSWORD), "Order $role", role) }
        val id = f.admin().use { it.scalarLong("SELECT id FROM app_users WHERE username = ?", name) }
        return f.http.tokenOf(name, TEST_USER_PASSWORD) to id
    }

    private fun backdate(id: Long, days: Long) = f.admin().use { it.exec("UPDATE expected_orders SET expected_date = CAST(? AS date) WHERE id = ?", k.today(-days), id) }

    // ------------------------------------------------------------ tạo

    @Test
    fun `create stores base units, request id, hash and one audit and returns Location`() {
        val s = ib.sku()
        val rid = UUID.randomUUID()
        val r = create(body(s, "1.5", s.box, k.today(0), rid))
        assertEquals(201, r.statusCode(), r.body())
        val id = jsonLong(r.body(), "id")
        assertEquals("/api/expected-orders/$id", r.headers().firstValue("Location").get())
        for (part in listOf("\"orderedQty\":18000", "\"receivedQty\":0", "\"remainingQty\":18000", "\"status\":\"OPEN\"", "\"overdue\":false", "\"expectedDate\":\"${k.today(0)}\"")) {
            assertContains(r.body(), part)
        }
        assertFalse(r.body().contains("unitCost"))
        f.admin().use {
            assertEquals(rid.toString(), it.scalarString("SELECT request_id::text FROM expected_orders WHERE id = ?", id))
            assertTrue(it.scalarString("SELECT payload_hash FROM expected_orders WHERE id = ?", id)!!.startsWith("v1:"))
        }
        assertEquals(1L, audits("EXPECTED_ORDER_CREATE", id))
        assertContains(f.auditDetail("EXPECTED_ORDER_CREATE", "expected_order", id), rid.toString())
    }

    @Test
    fun `validation, unknown ids, wrong unit, past date and inactive SKU write nothing`() {
        val s = ib.sku()
        val other = ib.sku()
        val dead = ib.sku(active = false)
        assertProblem(create("{}"), 422, "VALIDATION_FAILED")
        for (bad in listOf(
            body(s, unit = other.box),
            body(s, date = k.today(-1)),
            body(s, "0.5", s.baseUnit),
            json("requestId" to UUID.randomUUID().toString(), "skuId" to 999999999L, "unitId" to s.box, "enteredQty" to 1, "expectedDate" to k.today(1)),
        )) {
            assertProblem(create(bad), 422, "VALIDATION_FAILED")
        }
        assertProblem(create(body(dead)), 422, "SKU_INACTIVE")
        assertEquals(0L, ordersOf(s) + ordersOf(dead))
    }

    @Test
    fun `resending returns the same order even after the date passed and the SKU was deactivated`() {
        val s = ib.sku()
        val rid = UUID.randomUUID()
        val payload = body(s, rid = rid)
        val id = jsonLong(create(payload).body(), "id")
        backdate(id, 1)
        f.admin().use { it.exec("UPDATE skus SET is_active = false WHERE id = ?", s.id) }
        val again = create(payload)
        assertEquals(200, again.statusCode(), again.body())
        assertEquals("true", replayed(again))
        assertEquals(id, jsonLong(again.body(), "id"))
        assertContains(again.body(), "\"overdue\":true")
        assertEquals(1L, ordersOf(s))
        assertEquals(1L, audits("EXPECTED_ORDER_CREATE", id))
    }

    @Test
    fun `same requestId with another content or another actor is a conflict`() {
        val s = ib.sku()
        val rid = UUID.randomUUID()
        assertEquals(201, create(body(s, 2, rid = rid)).statusCode())
        assertProblem(create(body(s, 3, rid = rid)), 409, "IDEMPOTENCY_CONFLICT")
        assertProblem(create(body(s, 2, rid = rid), "OWNER"), 409, "IDEMPOTENCY_CONFLICT")
        assertEquals(1L, ordersOf(s))
    }

    @Test
    fun `two identical creates at the same time give one order`() {
        val s = ib.sku()
        val payload = body(s)
        val token = f.token("MANAGER")
        val pool = Executors.newFixedThreadPool(2)
        try {
            val gate = CyclicBarrier(2)
            val codes = (1..2).map {
                pool.submit<Int> {
                    gate.await()
                    f.http.send("POST", "/api/expected-orders", payload, token).statusCode()
                }
            }.map { it.get(30, TimeUnit.SECONDS) }
            assertEquals(listOf(200, 201), codes.sorted())
        } finally {
            pool.shutdownNow()
        }
        assertEquals(1L, ordersOf(s))
    }

    // ------------------------------------------------------------ quyền

    @Test
    fun `everyone reads, only OWNER and MANAGER write, anonymous is rejected`() {
        val s = ib.sku()
        val id = created(s)
        for (role in listOf("OWNER", "MANAGER", "STAFF")) {
            assertEquals(200, send("GET", "/api/expected-orders/$id", role = role).statusCode(), role)
            assertEquals(200, send("GET", "/api/expected-orders?skuId=${s.id}", role = role).statusCode(), role)
        }
        assertEquals(403, create(body(s), "STAFF").statusCode())
        assertEquals(403, reschedule(id, k.today(5), "STAFF").statusCode())
        assertEquals(403, close(id, "STAFF").statusCode())
        assertEquals(401, f.http.send("GET", "/api/expected-orders", null, null).statusCode())
        assertEquals(201, create(body(s), "OWNER").statusCode())
        assertEquals(200, reschedule(id, k.today(6), "OWNER").statusCode())
        assertEquals(200, close(id, "OWNER").statusCode())
    }

    // ------------------------------------------------------------ dời ngày, đóng

    @Test
    fun `reschedule audits old and new date and resending writes nothing`() {
        val s = ib.sku()
        val id = created(s)
        val r = reschedule(id, k.today(9))
        assertEquals(200, r.statusCode(), r.body())
        assertContains(r.body(), "\"expectedDate\":\"${k.today(9)}\"")
        assertEquals(null, replayed(r))
        val again = reschedule(id, k.today(9))
        assertEquals("true", replayed(again))
        assertEquals(1L, audits("EXPECTED_ORDER_RESCHEDULE", id))
        val detail = f.auditDetail("EXPECTED_ORDER_RESCHEDULE", "expected_order", id)
        assertContains(detail, k.today(3))
        assertContains(detail, k.today(9))
        assertProblem(reschedule(id, k.today(-1)), 422, "VALIDATION_FAILED")
        assertEquals(200, reschedule(id, k.today(0)).statusCode())
        assertProblem(reschedule(999999999, k.today(1)), 404, "NOT_FOUND")
    }

    @Test
    fun `closing keeps quantities, is safe to repeat and blocks reschedule`() {
        val s = ib.sku()
        val id = created(s)
        val r = close(id)
        assertEquals(200, r.statusCode(), r.body())
        assertContains(r.body(), "\"status\":\"CLOSED\"")
        assertContains(r.body(), "\"remainingQty\":24000")
        val again = close(id, "OWNER")
        assertEquals("true", replayed(again))
        assertEquals(1L, audits("EXPECTED_ORDER_CLOSE", id))
        assertProblem(reschedule(id, k.today(9)), 409, "STATE_CONFLICT")
        assertProblem(reschedule(id, k.today(3)), 409, "STATE_CONFLICT")
        assertProblem(close(999999999), 404, "NOT_FOUND")
    }

    @Test
    fun `list filters by status, sku and overdue with stable paging`() {
        val s = ib.sku()
        val late = created(s, date = k.today(1))
        val soon = created(s, date = k.today(2))
        val done = created(s, date = k.today(1))
        backdate(late, 2)
        backdate(done, 2)
        close(done)
        fun ids(query: String): List<Long> {
            val r = send("GET", "/api/expected-orders?skuId=${s.id}$query", role = "STAFF")
            assertEquals(200, r.statusCode(), r.body())
            return Regex("\"id\":(\\d+),\"sku\"").findAll(r.body()).map { it.groupValues[1].toLong() }.toList()
        }
        assertEquals(listOf(late, soon, done), ids(""))
        assertEquals(listOf(late, soon), ids("&status=OPEN"))
        assertEquals(listOf(done), ids("&status=CLOSED"))
        assertEquals(listOf(late), ids("&overdue=true"))
        assertEquals(listOf(soon, done), ids("&overdue=false"))
        assertEquals(listOf(soon), ids("&page=1&size=1"))
        assertEquals(422, send("GET", "/api/expected-orders?status=DONE").statusCode())
        assertEquals(404, send("GET", "/api/expected-orders/999999999").statusCode())
    }

    // ------------------------------------------------------------ chờ khóa

    /** [hold] mở khóa trong một transaction quản trị; request phải đứng chờ; [meanwhile] đổi dữ liệu rồi commit. */
    private fun blocked(hold: (Connection) -> Unit, meanwhile: (Connection) -> Unit, request: () -> HttpResponse<String>): HttpResponse<String> {
        val pool = Executors.newSingleThreadExecutor()
        f.admin().use { c ->
            c.autoCommit = false
            try {
                hold(c)
                val fut = pool.submit<HttpResponse<String>> { request() }
                Thread.sleep(1500)
                assertFalse(fut.isDone, "request phải đang chờ khóa")
                meanwhile(c)
                c.commit()
                return fut.get(30, TimeUnit.SECONDS)
            } finally {
                c.rollback()
                pool.shutdownNow()
            }
        }
    }

    private fun rowLock(id: Long): (Connection) -> Unit = { it.scalarLong("SELECT id FROM expected_orders WHERE id = ? FOR UPDATE", id) }
    private fun demote(user: Long): (Connection) -> Unit = { _ -> f.admin().use { it.exec("UPDATE app_users SET role = 'STAFF' WHERE id = ?", user) } }

    @Test
    fun `create re-reads the role after waiting for the requestId lock`() {
        val (token, user) = newUser("MANAGER")
        val s = ib.sku()
        val rid = UUID.randomUUID()
        val r = blocked(
            { c -> c.prepareStatement("SELECT pg_advisory_xact_lock(hashtextextended(?, 0))").use { it.setString(1, "si-inv-req:$rid"); it.execute() } },
            demote(user),
        ) { f.http.send("POST", "/api/expected-orders", body(s, rid = rid), token) }
        assertProblem(r, 403, "PERMISSION_DENIED")
        assertEquals(0L, ordersOf(s))
    }

    @Test
    fun `reschedule and close re-read the role after waiting for the order`() {
        val s = ib.sku()
        for (path in listOf("reschedule", "close")) {
            val (token, user) = newUser("MANAGER")
            val id = created(s)
            val r = blocked(rowLock(id), demote(user)) {
                val payload = if (path == "reschedule") json("expectedDate" to k.today(8)) else null
                f.http.send("POST", "/api/expected-orders/$id/$path", payload, token)
            }
            assertProblem(r, 403, "PERMISSION_DENIED")
            f.admin().use { assertEquals("OPEN", it.scalarString("SELECT status FROM expected_orders WHERE id = ?", id)) }
        }
    }

    @Test
    fun `an order closed or moved while a command waited is judged by its new state`() {
        val s = ib.sku()
        val token = f.token("MANAGER")
        val closedElsewhere: (Long) -> (Connection) -> Unit = { id -> { c -> c.exec("UPDATE expected_orders SET status = 'CLOSED' WHERE id = ?", id) } }

        val a = created(s)
        val late = blocked(rowLock(a), closedElsewhere(a)) { f.http.send("POST", "/api/expected-orders/$a/reschedule", json("expectedDate" to k.today(8)), token) }
        assertProblem(late, 409, "STATE_CONFLICT")

        val b = created(s)
        val twice = blocked(rowLock(b), closedElsewhere(b)) { f.http.send("POST", "/api/expected-orders/$b/close", null, token) }
        assertEquals("true", replayed(twice))
        assertEquals(0L, audits("EXPECTED_ORDER_CLOSE", b))

        val c = created(s)
        val moved = blocked(rowLock(c), { it.exec("UPDATE expected_orders SET expected_date = CAST(? AS date) WHERE id = ?", k.today(8), c) }) {
            f.http.send("POST", "/api/expected-orders/$c/reschedule", json("expectedDate" to k.today(8)), token)
        }
        assertEquals("true", replayed(moved))
        assertEquals(0L, audits("EXPECTED_ORDER_RESCHEDULE", c))
    }

    @Test
    fun `parallel closes write one audit`() {
        val s = ib.sku()
        val id = created(s)
        val token = f.token("MANAGER")
        val pool = Executors.newFixedThreadPool(4)
        try {
            val gate = CyclicBarrier(4)
            val codes = (1..4).map {
                pool.submit<Int> {
                    gate.await()
                    f.http.send("POST", "/api/expected-orders/$id/close", null, token).statusCode()
                }
            }.map { it.get(30, TimeUnit.SECONDS) }
            assertEquals(listOf(200, 200, 200, 200), codes)
        } finally {
            pool.shutdownNow()
        }
        assertEquals(1L, audits("EXPECTED_ORDER_CLOSE", id))
    }

    // ------------------------------------------------------------ kho và gợi ý nhập

    /** Nhập 1500 ml cách đây 14 ngày (lùi occurred_at bằng quản trị), mỗi ngày xuất 100: còn 100, d = 100. */
    private fun skuWithHistory(): TestSku {
        val s = ib.sku()
        f.admin().use { it.exec("UPDATE skus SET lead_time_days = 2, review_days = 7, safety_days = 0 WHERE id = ?", s.id) }
        fun shift(doc: Long, daysAgo: Long) = f.admin().use { c ->
            c.createStatement().use { it.execute("SET session_replication_role = replica") }
            val at = "${k.today(-daysAgo)}T10:00:00+07:00"
            c.exec("UPDATE documents SET occurred_at = CAST(? AS timestamptz) WHERE id = ?", at, doc)
            c.exec("UPDATE stock_movements SET occurred_at = CAST(? AS timestamptz) WHERE document_id = ?", at, doc)
        }
        shift(k.receive(s, 1500, "H"), 14)
        for (back in 14L downTo 1) {
            val r = k.issue("MANAGER", k.line(s, 100))
            assertEquals(201, r.statusCode(), r.body())
            shift(jsonLong(r.body(), "id"), back)
        }
        return s
    }

    private fun assertSuggestion(s: TestSku, onOrder: String, ip: String, needs: Boolean, q: String) {
        val r = send("GET", "/api/replenishment/suggestions/${s.id}")
        assertEquals(200, r.statusCode(), r.body())
        fun num(name: String) = BigDecimal(Regex("\"$name\":(-?[0-9.]+)").find(r.body())!!.groupValues[1])
        for ((name, expected) in listOf("onOrderQty" to onOrder, "inventoryPosition" to ip, "suggestedQty" to q)) {
            assertEquals(0, num(name).compareTo(BigDecimal(expected)), "$name cần $expected: ${r.body()}")
        }
        assertContains(r.body(), "\"needsOrder\":$needs")
    }

    @Test
    fun `orders raise O, closing removes the remainder and IP, needsOrder, Q follow - stock is untouched`() {
        val s = skuWithHistory()
        fun ledger() = f.admin().use {
            Triple(
                it.scalarLong("SELECT count(*) FROM stock_movements"),
                it.scalarLong("SELECT coalesce(sum(quantity), 0) FROM stock_balances"),
                it.scalarString("SELECT coalesce(md5(string_agg(b::text, ',' ORDER BY b::text)), '') FROM stock_balances b"),
            )
        }
        val before = ledger()
        assertSuggestion(s, "0", "100", true, "800")

        val first = created(s, 50, s.baseUnit)
        assertSuggestion(s, "50", "150", true, "750")
        val second = created(s, 100, s.baseUnit)
        assertSuggestion(s, "150", "250", false, "0")

        backdate(second, 3) // quá hạn nhưng còn OPEN: vẫn tính vào O
        assertSuggestion(s, "150", "250", false, "0")
        f.admin().use { it.exec("UPDATE expected_orders SET received_qty = 20 WHERE id = ?", first) }
        assertSuggestion(s, "130", "230", false, "0")

        assertEquals(200, reschedule(second, k.today(4)).statusCode())
        assertEquals(200, close(second).statusCode())
        assertSuggestion(s, "30", "130", true, "770")
        assertEquals(200, close(first).statusCode())
        assertSuggestion(s, "0", "100", true, "800")

        assertEquals(before, ledger())
    }
}
