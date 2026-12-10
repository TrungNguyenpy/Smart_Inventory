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
import com.smartinventory.support.TEST_USER_PASSWORD
import com.smartinventory.support.exec
import com.smartinventory.support.jsonString
import com.smartinventory.support.scalarLong
import org.junit.jupiter.api.Test
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder
import java.util.UUID
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import kotlin.test.assertContains
import kotlin.test.assertEquals
import kotlin.test.assertFalse

/** Quyền, ẩn giá nhập, đọc lại quyền sau khi chờ khóa và rollback khi audit lỗi của phiếu xuất (database `si_outbound_guard`). */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class OutboundGuardsIT {
    companion object {
        private const val DB = "si_outbound_guard"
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

    private fun newUser(role: String): Pair<String, Long> {
        val name = "o" + role.lowercase() + System.nanoTime() % 1_000_000_000
        f.admin().use { it.exec("INSERT INTO app_users(username, password_hash, full_name, role) VALUES (?, ?, ?, ?)", name, encoder.encode(TEST_USER_PASSWORD), "Out $role", role) }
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
    fun `staff never sees unit cost in issue responses, document detail, preview or errors`() {
        val s = ib.sku()
        k.receive(s, 100, "A", cost = 4242)
        val r = k.issue("STAFF", k.line(s, 10))
        assertEquals(201, r.statusCode(), r.body())
        assertContains(r.body(), "\"unitCost\":null")
        assertFalse(r.body().contains("4242"))
        val id = com.smartinventory.support.jsonLong(r.body(), "id")
        assertFalse(f.http.send("GET", "/api/documents/$id", null, f.token("STAFF")).body().contains("4242"))
        assertContains(f.http.send("GET", "/api/documents/$id", null, f.token("MANAGER")).body(), "4242")
        assertFalse(k.preview("STAFF", k.line(s, 10)).body().contains("4242"))
        val err = k.issue("STAFF", k.line(s, 5000))
        assertEquals(409, err.statusCode())
        assertFalse(err.body().contains("4242"))
        val mv = r.body().substringAfter("\"movements\"").substringBefore("\"warnings\"")
        assertFalse(mv.contains("4242"))
    }

    @Test
    fun `permission is re-read after waiting for the lock - deactivated actor is rejected and nothing is written`() {
        val (token, id) = newUser("MANAGER")
        val s = ib.sku()
        k.receive(s, 100, "A")
        val rid = UUID.randomUUID()
        val r = holdingRequestLock(rid, { f.admin().use { it.exec("UPDATE app_users SET is_active = false WHERE id = ?", id) } }) {
            f.http.send("POST", "/api/issues", k.body(k.line(s, 10), rid = rid), token)
        }
        assertEquals(401, r.statusCode(), r.body())
        assertEquals(100L, ib.balance(s))
        assertEquals(0L, f.admin().use { it.scalarLong("SELECT count(*) FROM idempotency_keys WHERE request_id = CAST(? AS uuid)", rid.toString()) })
    }

    @Test
    fun `permission is re-read after waiting for the lock - demoted actor cannot override fefo`() {
        val (token, id) = newUser("MANAGER")
        val s = ib.sku()
        k.receive(s, 100, "A")
        val lot = k.lotId(s, "A")
        val rid = UUID.randomUUID()
        val r = holdingRequestLock(rid, { f.admin().use { it.exec("UPDATE app_users SET role = 'STAFF' WHERE id = ?", id) } }) {
            f.http.send("POST", "/api/issues", k.body(k.line(s, 10, lot = lot, why = "ghi de"), rid = rid), token)
        }
        assertEquals(403, r.statusCode(), r.body())
        assertEquals("PERMISSION_DENIED", jsonString(r.body(), "code"))
        assertEquals(100L, ib.balance(s))
        assertEquals(0L, f.admin().use { it.scalarLong("SELECT count(*) FROM audit_log WHERE action = 'FEFO_OVERRIDE' AND actor_id = ?", id) })
    }

    @Test
    fun `an actor demoted while waiting can still issue without override but loses cost visibility`() {
        val (token, id) = newUser("MANAGER")
        val s = ib.sku()
        k.receive(s, 100, "A", cost = 9191)
        val rid = UUID.randomUUID()
        val r = holdingRequestLock(rid, { f.admin().use { it.exec("UPDATE app_users SET role = 'STAFF' WHERE id = ?", id) } }) {
            f.http.send("POST", "/api/issues", k.body(k.line(s, 10), rid = rid), token)
        }
        assertEquals(201, r.statusCode(), r.body())
        assertFalse(r.body().contains("9191"))
    }

    @Test
    fun `everything rolls back when the audit insert fails`() {
        val s = ib.sku()
        k.receive(s, 100, "A")
        val docs = ib.docs()
        val moves = ib.movements(s)
        f.admin().use { it.exec("REVOKE INSERT ON audit_log FROM smartinv_app") }
        try {
            val r = k.issue("MANAGER", k.line(s, 10, lot = k.lotId(s, "A"), why = "audit loi"))
            assertEquals(500, r.statusCode(), r.body())
            assertFalse(r.body().contains("audit_log"))
        } finally {
            f.admin().use { it.exec("GRANT INSERT ON audit_log TO smartinv_app") }
        }
        assertEquals(docs, ib.docs())
        assertEquals(moves, ib.movements(s))
        assertEquals(100L, ib.balance(s))
    }

    @Test
    fun `unauthenticated requests are rejected`() {
        assertEquals(401, f.http.send("POST", "/api/issues", "{}", null).statusCode())
        assertEquals(401, f.http.send("POST", "/api/issues/preview", "{}", null).statusCode())
    }
}
