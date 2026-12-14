package com.smartinventory.inventory

import com.smartinventory.support.ApiFixture
import com.smartinventory.support.SharedCluster
import com.smartinventory.support.TEST_USER_PASSWORD
import com.smartinventory.support.TestHttp
import com.smartinventory.support.TestSecrets
import com.smartinventory.support.appProperties
import com.smartinventory.support.exec
import com.smartinventory.support.jsonLong
import com.smartinventory.support.scalarLong
import org.junit.jupiter.api.Test
import org.springframework.boot.test.context.SpringBootTest
import org.springframework.boot.test.web.server.LocalServerPort
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder
import org.springframework.test.context.DynamicPropertyRegistry
import org.springframework.test.context.DynamicPropertySource
import java.util.UUID
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import kotlin.test.assertContains
import kotlin.test.assertEquals
import kotlin.test.assertFalse

/** Quyền, ẩn giá nhập và đọc lại quyền sau khi chờ khóa của hủy hàng (database `si_waste_guard`). */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class WasteGuardsIT {
    companion object {
        private const val DB = "si_waste_guard"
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
    private val encoder = BCryptPasswordEncoder(10)

    private fun newUser(role: String): Pair<String, Long> {
        val name = "w" + role.lowercase() + System.nanoTime() % 1_000_000_000
        f.admin().use { it.exec("INSERT INTO app_users(username, password_hash, full_name, role) VALUES (?, ?, ?, ?)", name, encoder.encode(TEST_USER_PASSWORD), "Waste $role", role) }
        val id = f.admin().use { it.scalarLong("SELECT id FROM app_users WHERE username = ?", name) }
        return f.http.tokenOf(name, TEST_USER_PASSWORD) to id
    }

    /** Giữ khóa tư vấn của requestId để request bị chặn ở bước đầu tiên, rồi đổi dữ liệu trong lúc nó chờ. */
    private fun <T> holdingRequestLock(rid: UUID, whileBlocked: () -> Unit, request: () -> T): T {
        val pool = Executors.newSingleThreadExecutor()
        f.admin().use { c ->
            c.prepareStatement("SELECT pg_advisory_lock(hashtextextended(?, 0))").use { it.setString(1, "si-inv-req:$rid"); it.execute() }
            try {
                val fut = pool.submit<T> { request() }
                Thread.sleep(1500)
                assertFalse(fut.isDone, "request phải đang chờ khóa")
                whileBlocked()
                c.prepareStatement("SELECT pg_advisory_unlock(hashtextextended(?, 0))").use { it.setString(1, "si-inv-req:$rid"); it.execute() }
                return fut.get(30, TimeUnit.SECONDS)
            } finally {
                pool.shutdownNow()
            }
        }
    }

    @Test
    fun `staff never sees unit cost in waste responses, document detail, preview or errors`() {
        val s = ib.sku()
        k.receive(s, 100, "A", cost = 4242)
        val a = k.lotId(s, "A")
        val r = w.waste("STAFF", w.line(s, 10, a))
        assertEquals(201, r.statusCode(), r.body())
        assertContains(r.body(), "\"unitCost\":null")
        assertFalse(r.body().contains("4242"))
        val id = jsonLong(r.body(), "id")
        assertFalse(f.http.send("GET", "/api/documents/$id", null, f.token("STAFF")).body().contains("4242"))
        assertContains(f.http.send("GET", "/api/documents/$id", null, f.token("MANAGER")).body(), "4242")
        assertFalse(w.preview("STAFF", w.line(s, 10, a)).body().contains("4242"))
        val err = w.waste("STAFF", w.line(s, 5000, a))
        assertEquals(409, err.statusCode())
        assertFalse(err.body().contains("4242"))
    }

    @Test
    fun `staff needs no override right - any role wastes any lot and no override audit is written`() {
        val s = ib.sku()
        k.receive(s, 100, "A", exp = k.today(30))
        k.receive(s, 100, "B", exp = k.today(60))
        val b = k.lotId(s, "B")
        val ids = listOf("STAFF", "MANAGER", "OWNER").map {
            val r = w.waste(it, w.line(s, 10, b))
            assertEquals(201, r.statusCode(), "$it: ${r.body()}")
            jsonLong(r.body(), "id")
        }
        for (id in ids) assertEquals(0L, f.audits("FEFO_OVERRIDE", "document", id))
        assertEquals(0L, f.admin().use { it.scalarLong("SELECT count(*) FROM audit_log WHERE action = 'FEFO_OVERRIDE'") })
        assertEquals(70L, k.lotBalance(b))
    }

    @Test
    fun `permission is re-read after waiting for the lock - deactivated actor is rejected and nothing is written`() {
        val (token, id) = newUser("STAFF")
        val s = ib.sku()
        k.receive(s, 100, "A")
        val a = k.lotId(s, "A")
        val rid = UUID.randomUUID()
        val r = holdingRequestLock(rid, { f.admin().use { it.exec("UPDATE app_users SET is_active = false WHERE id = ?", id) } }) {
            f.http.send("POST", "/api/wastes", w.body(w.line(s, 10, a), rid = rid), token)
        }
        assertEquals(401, r.statusCode(), r.body())
        assertEquals(100L, ib.balance(s))
        assertEquals(0L, f.admin().use { it.scalarLong("SELECT count(*) FROM idempotency_keys WHERE request_id = CAST(? AS uuid)", rid.toString()) })
    }

    @Test
    fun `an actor demoted while waiting can still waste and loses cost visibility`() {
        val (token, id) = newUser("MANAGER")
        val s = ib.sku()
        k.receive(s, 100, "A", cost = 9191)
        val a = k.lotId(s, "A")
        val rid = UUID.randomUUID()
        val r = holdingRequestLock(rid, { f.admin().use { it.exec("UPDATE app_users SET role = 'STAFF' WHERE id = ?", id) } }) {
            f.http.send("POST", "/api/wastes", w.body(w.line(s, 10, a), rid = rid), token)
        }
        assertEquals(201, r.statusCode(), r.body())
        // Kiểm đúng trường giá: tìm "9191" trong cả JSON có thể trùng ngẫu nhiên với mốc thời gian hoặc mã sinh ra.
        val costs = Regex("\"unitCost\":([^,}]+)").findAll(r.body()).map { it.groupValues[1] }.toList()
        assertEquals(listOf("null"), costs, r.body())
        assertEquals(90L, ib.balance(s))
    }

    @Test
    fun `unauthenticated requests are rejected`() {
        assertEquals(401, f.http.send("POST", "/api/wastes", "{}", null).statusCode())
        assertEquals(401, f.http.send("POST", "/api/wastes/preview", "{}", null).statusCode())
    }
}
