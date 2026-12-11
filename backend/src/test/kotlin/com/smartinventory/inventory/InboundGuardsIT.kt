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

/** Quyền, ẩn giá nhập với STAFF, đọc lại quyền sau khi chờ khóa và rollback khi audit lỗi (database `si_inbound_guard`). */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class InboundGuardsIT {
    companion object {
        private const val DB = "si_inbound_guard"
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
    private val encoder = BCryptPasswordEncoder(10)

    private fun newUser(role: String): Pair<String, Long> {
        val name = "g" + role.lowercase() + System.nanoTime() % 1_000_000_000
        f.admin().use { it.exec("INSERT INTO app_users(username, password_hash, full_name, role) VALUES (?, ?, ?, ?)", name, encoder.encode(TEST_USER_PASSWORD), "Guard $role", role) }
        val id = f.admin().use { it.scalarLong("SELECT id FROM app_users WHERE username = ?", name) }
        return f.http.tokenOf(name, TEST_USER_PASSWORD) to id
    }

    /** Giữ khóa tư vấn của requestId trên một kết nối riêng để request bị chặn ở bước đầu tiên của transaction. */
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
    fun `staff never sees unit cost in write responses, document detail or preview`() {
        val s = k.sku()
        assertEquals(201, k.post("MANAGER", "/api/receipts", k.body(k.line(s, 1, lot = "C1", exp = future, cost = 4242))).statusCode())
        val r = k.post("STAFF", "/api/receipts", k.body(k.line(s, 1, lot = "C1", exp = future)))
        assertEquals(201, r.statusCode(), r.body())
        assertContains(r.body(), "\"unitCost\":null")
        assertFalse(r.body().contains("4242"))
        val id = jsonLong(r.body(), "id")
        val g = f.http.send("GET", "/api/documents/$id", null, f.token("STAFF"))
        assertFalse(g.body().contains("4242"))
        val m = f.http.send("GET", "/api/documents/$id", null, f.token("MANAGER"))
        assertContains(m.body(), "4242")
        val p = f.http.send("POST", "/api/receipts/preview", "{\"lines\":[" + k.line(s, 1, exp = future) + "]}", f.token("STAFF"))
        assertFalse(p.body().contains("4242"))
        assertFalse(p.body().contains("unitCost"))
    }

    @Test
    fun `movement data never contains cost for any role`() {
        val s = k.sku()
        val r = k.post("OWNER", "/api/receipts", k.body(k.line(s, 1, exp = future, cost = 31337)))
        assertEquals(201, r.statusCode())
        val id = jsonLong(r.body(), "id")
        val mv = r.body().substringAfter("\"movements\"").substringBefore("\"warnings\"")
        assertFalse(Regex("\"unitCost\"\\s*:\\s*31337").containsMatchIn(mv), mv)
        assertContains(f.http.send("GET", "/api/documents/$id", null, f.token("OWNER")).body(), "31337")
    }

    @Test
    fun `staff cost on an existing lot is rejected the same way for right and wrong values`() {
        val s = k.sku()
        assertEquals(201, k.post("MANAGER", "/api/receipts", k.body(k.line(s, 1, lot = "P", exp = future, cost = 10))).statusCode())
        val right = k.post("STAFF", "/api/receipts", k.body(k.line(s, 1, lot = "P", exp = future, cost = 10)))
        val wrong = k.post("STAFF", "/api/receipts", k.body(k.line(s, 1, lot = "P", exp = future, cost = 99)))
        assertEquals(422, right.statusCode(), right.body())
        assertEquals(422, wrong.statusCode(), wrong.body())
        assertEquals(jsonString(right.body(), "code"), jsonString(wrong.body(), "code"))
        assertEquals("UNIT_COST_NOT_ALLOWED", jsonString(right.body(), "code"))
        assertEquals(12_000L, k.balance(s))
    }

    @Test
    fun `staff may set cost on a brand new lot but cannot read it back`() {
        val s = k.sku()
        val r = k.post("STAFF", "/api/receipts", k.body(k.line(s, 1, lot = "NEW", exp = future, cost = 555)))
        assertEquals(201, r.statusCode(), r.body())
        assertFalse(Regex("\"unitCost\"\\s*:\\s*555").containsMatchIn(r.body()), r.body())
        assertEquals(1L, f.admin().use { it.scalarLong("SELECT count(*) FROM lots WHERE sku_id = ? AND unit_cost = 555", s.id) })
    }

    @Test
    fun `permission is re-read after waiting for the lock - deactivated actor is rejected and nothing is written`() {
        val (token, id) = newUser("MANAGER")
        val s = k.sku()
        val rid = UUID.randomUUID()
        val r = holdingRequestLock(rid, { f.admin().use { it.exec("UPDATE app_users SET is_active = false WHERE id = ?", id) } }) {
            f.http.send("POST", "/api/receipts", k.body(k.line(s, 1, exp = future), rid = rid), token)
        }
        assertEquals(401, r.statusCode(), r.body())
        assertEquals(0L, k.movements(s))
        assertEquals(0L, f.admin().use { it.scalarLong("SELECT count(*) FROM idempotency_keys WHERE request_id = CAST(? AS uuid)", rid.toString()) })
    }

    @Test
    fun `permission is re-read after waiting for the lock - demoted actor cannot post an opening`() {
        val (token, id) = newUser("MANAGER")
        val s = k.sku()
        val rid = UUID.randomUUID()
        val r = holdingRequestLock(rid, { f.admin().use { it.exec("UPDATE app_users SET role = 'STAFF' WHERE id = ?", id) } }) {
            f.http.send("POST", "/api/openings", k.body(k.line(s, 1, exp = future), rid = rid), token)
        }
        assertEquals(403, r.statusCode(), r.body())
        assertEquals("PERMISSION_DENIED", jsonString(r.body(), "code"))
        assertEquals(0L, k.movements(s))
    }

    @Test
    fun `an actor demoted while waiting loses cost visibility in the response`() {
        val (token, id) = newUser("MANAGER")
        val s = k.sku()
        val rid = UUID.randomUUID()
        val r = holdingRequestLock(rid, { f.admin().use { it.exec("UPDATE app_users SET role = 'STAFF' WHERE id = ?", id) } }) {
            f.http.send("POST", "/api/receipts", k.body(k.line(s, 1, lot = "DM", exp = future, cost = 8888), rid = rid), token)
        }
        assertEquals(201, r.statusCode(), r.body())
        assertFalse(r.body().contains("8888"))
    }

    @Test
    fun `everything rolls back when the audit insert fails`() {
        val s = k.sku()
        val docsBefore = k.docs()
        val lotsBefore = f.admin().use { it.scalarLong("SELECT count(*) FROM lots") }
        f.admin().use { it.exec("REVOKE INSERT ON audit_log FROM smartinv_app") }
        try {
            val r = k.post("MANAGER", "/api/receipts", k.body(k.line(s, 1, exp = future)))
            assertEquals(500, r.statusCode(), r.body())
            assertFalse(r.body().contains("audit_log"))
        } finally {
            f.admin().use { it.exec("GRANT INSERT ON audit_log TO smartinv_app") }
        }
        assertEquals(docsBefore, k.docs())
        assertEquals(lotsBefore, f.admin().use { it.scalarLong("SELECT count(*) FROM lots") })
        assertEquals(0L, k.movements(s))
        assertEquals(0L, k.balance(s))
    }
}
