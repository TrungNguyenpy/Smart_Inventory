package com.smartinventory.audit

import com.smartinventory.inventory.InboundKit
import com.smartinventory.support.ApiFixture
import com.smartinventory.support.SharedCluster
import com.smartinventory.support.TEST_OWNER_PASSWORD
import com.smartinventory.support.TEST_USER_PASSWORD
import com.smartinventory.support.TestHttp
import com.smartinventory.support.TestSecrets
import com.smartinventory.support.appProperties
import com.smartinventory.support.json
import com.smartinventory.support.jsonLong
import com.smartinventory.support.scalarLong
import org.junit.jupiter.api.Test
import org.springframework.boot.test.context.SpringBootTest
import org.springframework.boot.test.web.server.LocalServerPort
import org.springframework.test.context.DynamicPropertyRegistry
import org.springframework.test.context.DynamicPropertySource
import java.net.http.HttpResponse
import kotlin.test.assertContains
import kotlin.test.assertEquals
import kotlin.test.assertFalse

/** `GET /api/audit-logs` (3.5.4a): phân quyền, nội dung, bộ lọc, thứ tự, phân trang, không lộ bí mật. Database `si_audit_api`. */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class AuditLogApiIT {
    companion object {
        private const val DB = "si_audit_api"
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

    private fun get(query: String, role: String = "OWNER"): HttpResponse<String> = f.http.send("GET", "/api/audit-logs$query", null, f.token(role))

    private fun ok(query: String): String {
        val r = get(query)
        assertEquals(200, r.statusCode(), r.body())
        return r.body()
    }

    private fun ids(body: String): List<Long> = Regex("\"id\":(\\d+),\"actor\"").findAll(body).map { it.groupValues[1].toLong() }.toList()
    private fun total(body: String) = jsonLong(body, "totalItems")
    private fun userId(username: String): Long = f.admin().use { it.scalarLong("SELECT id FROM app_users WHERE username = ?", username) }

    /** Chèn thẳng một dòng nhật ký với thời điểm cho trước; mỗi test dùng [action] riêng. */
    private fun row(action: String, at: String, actor: Long, entityId: Long = 1, type: String = "USER", detail: String? = null): Long = f.admin().use {
        it.scalarLong(
            "INSERT INTO audit_log(actor_id, action, entity_type, entity_id, detail, created_at) " +
                "VALUES (?, ?, ?, ?, CAST(? AS jsonb), CAST(? AS timestamptz)) RETURNING id",
            actor, action, type, entityId, detail, at,
        )
    }

    private fun supplier(name: String): Long {
        val r = f.http.send("POST", "/api/suppliers", json("name" to name, "leadTimeDays" to 3), f.token("MANAGER"))
        assertEquals(201, r.statusCode(), r.body())
        return jsonLong(r.body(), "id")
    }

    @Test
    fun `owner and manager read, staff and anonymous cannot, and there is no write API`() {
        supplier("NCC quyen")
        assertEquals(200, get("", "OWNER").statusCode())
        assertEquals(200, get("", "MANAGER").statusCode())
        assertEquals(403, get("", "STAFF").statusCode())
        assertEquals(401, f.http.send("GET", "/api/audit-logs", null, null).statusCode())
        val before = f.admin().use { it.scalarLong("SELECT count(*) FROM audit_log") }
        assertEquals(405, f.http.send("POST", "/api/audit-logs", "{}", f.token("OWNER")).statusCode())
        assertEquals(403, f.http.send("POST", "/api/audit-logs", "{}", f.token("STAFF")).statusCode())
        assertEquals(before, f.admin().use { it.scalarLong("SELECT count(*) FROM audit_log") })
    }

    @Test
    fun `an item carries the actor, the stored names and detail as a JSON object`() {
        val id = supplier("NCC chi tiet")
        val body = ok("?entityType=SUPPLIER&entityId=$id")
        assertEquals(1L, total(body))
        val manager = userId("fxmanager")
        assertContains(body, "\"actor\":{\"id\":$manager,\"fullName\":\"Fixture MANAGER\"}")
        assertContains(body, "\"action\":\"CREATE\"")
        assertContains(body, "\"entityType\":\"SUPPLIER\"")
        assertContains(body, "\"entityId\":$id")
        assertContains(Regex("\"detail\":\\{[^}]*\\}").find(body)!!.value, "NCC chi tiet")
        assertContains(body, "\"createdAt\":\"")

        row("T_NULL", "2030-05-01T10:00:00+07", manager)
        assertContains(ok("?action=T_NULL"), "\"detail\":null")
    }

    @Test
    fun `a posted receipt appears as POST on a document`() {
        val ib = InboundKit(f)
        val s = ib.sku()
        val r = ib.post("STAFF", "/api/receipts", ib.body(ib.line(s, 5, unit = s.baseUnit, lot = "A", exp = java.time.LocalDate.now().plusDays(60).toString())))
        assertEquals(201, r.statusCode(), r.body())
        val doc = jsonLong(r.body(), "id")
        val body = ok("?entityType=document&entityId=$doc&action=POST")
        assertEquals(1L, total(body))
        assertContains(body, "\"fullName\":\"Fixture STAFF\"")
    }

    @Test
    fun `from and to are inclusive Vietnam days`() {
        val actor = userId("owner01")
        row("T_DAY", "2030-01-01T23:59:59.999999+07", actor)
        val first = row("T_DAY", "2030-01-02T00:00:00+07", actor)
        val last = row("T_DAY", "2030-01-02T23:59:59.999999+07", actor)
        row("T_DAY", "2030-01-03T00:00:00+07", actor)
        assertEquals(listOf(last, first), ids(ok("?action=T_DAY&from=2030-01-02&to=2030-01-02")))
        assertEquals(3L, total(ok("?action=T_DAY&from=2030-01-02")))
        assertEquals(3L, total(ok("?action=T_DAY&to=2030-01-02")))
    }

    @Test
    fun `filters combine and match the stored text exactly`() {
        val owner = userId("owner01")
        f.token("MANAGER")
        val manager = userId("fxmanager")
        val a = row("T_MIX", "2030-02-01T10:00:00+07", owner, entityId = 11, type = "SKU")
        row("T_MIX", "2030-02-01T10:00:00+07", manager, entityId = 11, type = "SKU")
        row("T_MIX", "2030-02-01T10:00:00+07", owner, entityId = 12, type = "SKU")
        row("T_MIX", "2030-02-01T10:00:00+07", owner, entityId = 11, type = "USER")
        assertEquals(listOf(a), ids(ok("?action=T_MIX&actorId=$owner&entityType=SKU&entityId=11")))
        for (q in listOf("?action=t_mix", "?action=T_MIX&entityType=sku", "?actorId=999999999", "?action=T_MIX'%20OR%201=1--")) {
            val body = ok(q)
            assertEquals(0L, total(body), q)
            assertContains(body, "\"items\":[]")
        }
    }

    @Test
    fun `newest first, ties broken by id, and pages do not overlap`() {
        val owner = userId("owner01")
        val old = row("T_PAGE", "2030-03-01T10:00:00+07", owner)
        val tie = (1..3).map { row("T_PAGE", "2030-03-02T10:00:00+07", owner) }
        val expected = tie.reversed() + old
        assertEquals(expected, ids(ok("?action=T_PAGE")))
        val first = ok("?action=T_PAGE&size=3")
        assertEquals(4L, total(first))
        assertContains(first, "\"totalPages\":2")
        assertEquals(expected, ids(first) + ids(ok("?action=T_PAGE&size=3&page=1")))
        assertEquals(emptyList(), ids(ok("?action=T_PAGE&size=3&page=2")))
    }

    @Test
    fun `bad parameters are 422 with field names`() {
        val r = get("?from=abc&actorId=0&size=101&page=-1")
        assertEquals(422, r.statusCode(), r.body())
        assertContains(r.body(), "\"code\":\"VALIDATION_FAILED\"")
        for (field in listOf("from", "actorId", "size", "page")) assertContains(r.body(), "\"field\":\"$field\"")
    }

    @Test
    fun `no password, hash or token is ever returned`() {
        val owner = f.token("OWNER")
        val secretA = "Mat-khau-tam-12345"
        val secretB = "Mat-khau-moi-67890"
        val secretC = "Mat-khau-cuoi-13579"
        val created = f.http.send("POST", "/api/users", json("username" to "nhatky01", "fullName" to "Nhat Ky", "role" to "STAFF", "password" to secretA), owner)
        assertEquals(201, created.statusCode(), created.body())
        val id = jsonLong(created.body(), "id")
        assertEquals(204, f.http.send("POST", "/api/users/$id/reset-password", json("newPassword" to secretB), owner).statusCode())
        val token = f.http.tokenOf("nhatky01", secretB)
        assertEquals(204, f.http.send("POST", "/api/auth/change-password", json("currentPassword" to secretB, "newPassword" to secretC), token).statusCode())

        val body = ok("?entityType=USER&entityId=$id&size=100")
        assertEquals(3L, total(body))
        val all = ok("?size=100")
        for (secret in listOf(secretA, secretB, secretC, TEST_OWNER_PASSWORD, TEST_USER_PASSWORD, owner, token, "\$2a\$", "password_hash")) {
            assertFalse((body + all).contains(secret), "lộ bí mật trong nhật ký")
        }
    }

    @Test
    fun `reading the log writes nothing`() {
        val before = f.admin().use { it.scalarLong("SELECT count(*) FROM audit_log") }
        ok("?size=100")
        ok("?from=1999-01-01&to=1999-01-01")
        assertEquals(before, f.admin().use { it.scalarLong("SELECT count(*) FROM audit_log") })
    }
}
