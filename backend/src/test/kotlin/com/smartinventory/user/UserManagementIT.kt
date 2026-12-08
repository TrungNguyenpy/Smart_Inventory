package com.smartinventory.user

import com.smartinventory.support.SharedCluster
import com.smartinventory.support.TEST_OWNER_PASSWORD
import com.smartinventory.support.TEST_OWNER_USERNAME
import com.smartinventory.support.TEST_USER_PASSWORD
import com.smartinventory.support.TestHttp
import com.smartinventory.support.TestSecrets
import com.smartinventory.support.appProperties
import com.smartinventory.support.exec
import com.smartinventory.support.jsonString
import com.smartinventory.support.scalarLong
import com.smartinventory.support.scalarString
import org.junit.jupiter.api.Test
import org.springframework.boot.test.context.SpringBootTest
import org.springframework.boot.test.web.server.LocalServerPort
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder
import org.springframework.test.context.DynamicPropertyRegistry
import org.springframework.test.context.DynamicPropertySource
import java.util.concurrent.atomic.AtomicInteger
import kotlin.test.assertContains
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertTrue

/**
 * API quản trị người dùng trên database TRỐNG `si_users` (bootstrap tạo OWNER `owner01`). Các test độc lập thứ tự:
 * mỗi test tạo người dùng có tên riêng; test cần "OWNER duy nhất" tự đưa trạng thái về đúng như vậy bằng kết nối quản trị.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class UserManagementIT {
    companion object {
        private const val DB = "si_users"
        private val SECRET = TestSecrets.jwtSecret()
        private val encoder = BCryptPasswordEncoder(10)
        private val seq = AtomicInteger()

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

    private val http by lazy { TestHttp(port) }
    private fun admin() = SharedCluster.cluster.admin(DB)
    private fun ownerToken() = http.tokenOf(TEST_OWNER_USERNAME, TEST_OWNER_PASSWORD)
    private fun uniq(prefix: String) = "$prefix${seq.incrementAndGet()}x${System.nanoTime() % 100000}"

    private fun seed(username: String, role: String, password: String = TEST_USER_PASSWORD): Long = admin().use {
        it.exec("INSERT INTO app_users(username, password_hash, full_name, role) VALUES (?, ?, ?, ?)", username, encoder.encode(password), "Tên $username", role)
        it.scalarLong("SELECT id FROM app_users WHERE username = ?", username)
    }

    private fun audits(action: String, entityId: Long): Long =
        admin().use { it.scalarLong("SELECT count(*) FROM audit_log WHERE action = ? AND entity_type = 'USER' AND entity_id = ?", action, entityId) }

    private fun body(vararg pairs: Pair<String, String>) = pairs.joinToString(",", "{", "}") { "\"${it.first}\":\"${it.second}\"" }

    private fun createBody(username: String, role: String = "STAFF", password: String = TEST_USER_PASSWORD, fullName: String = "Nhân viên mới") =
        body("username" to username, "fullName" to fullName, "role" to role, "password" to password)

    @Test
    fun `owner creates a user with BCrypt hash, audit without secrets, and the user can log in`() {
        val t = ownerToken()
        val name = uniq("nv")
        val r = http.send("POST", "/api/users", createBody("  " + name.uppercase() + " "), t)
        assertEquals(201, r.statusCode(), r.body())
        val id = assertNotNull(jsonString(r.body(), "id") ?: Regex("\"id\"\\s*:\\s*(\\d+)").find(r.body())?.groupValues?.get(1)).toLong()
        assertEquals(name, jsonString(r.body(), "username"))
        assertEquals("STAFF", jsonString(r.body(), "role"))
        listOf("password", "hash", "\$2a", "\$2b").forEach { assertFalse(r.body().contains(it), it) }
        admin().use {
            val hash = it.scalarString("SELECT password_hash FROM app_users WHERE id = ?", id)!!
            assertTrue(hash.startsWith("$2") && !hash.contains(TEST_USER_PASSWORD))
            val detail = it.scalarString("SELECT detail::text FROM audit_log WHERE action = 'CREATE' AND entity_id = ?", id)!!
            assertFalse(detail.contains(TEST_USER_PASSWORD) || detail.contains("$2"), detail)
            assertEquals(ownerId(), it.scalarLong("SELECT actor_id FROM audit_log WHERE action = 'CREATE' AND entity_id = ?", id))
        }
        assertEquals(200, http.login(name, TEST_USER_PASSWORD).statusCode())
    }

    private fun ownerId(): Long = admin().use { it.scalarLong("SELECT id FROM app_users WHERE username = ?", TEST_OWNER_USERNAME) }

    @Test
    fun `duplicate username is 409 even with different case and spaces`() {
        val t = ownerToken()
        val name = uniq("trung")
        assertEquals(201, http.send("POST", "/api/users", createBody(name), t).statusCode())
        val dup = http.send("POST", "/api/users", createBody(" " + name.uppercase()), t)
        assertEquals(409, dup.statusCode())
        assertEquals("USERNAME_TAKEN", jsonString(dup.body(), "code"))
    }

    @Test
    fun `invalid create body is 422 with field errors and never echoes the password`() {
        val t = ownerToken()
        val weak = "ngan"
        // Trường trống: bị chặn bởi Bean Validation trước khi vào service
        val blank = http.send("POST", "/api/users", body("username" to " ", "fullName" to " ", "role" to " ", "password" to " "), t)
        assertEquals(422, blank.statusCode())
        assertEquals("VALIDATION_FAILED", jsonString(blank.body(), "code"))
        listOf("username", "fullName", "role", "password").forEach { assertContains(blank.body(), it) }
        // Giá trị không trống nhưng sai quy tắc: service trả danh sách vi phạm
        val r = http.send("POST", "/api/users", body("username" to "A", "fullName" to "Hợp lệ", "role" to "BOSS", "password" to weak), t)
        assertEquals(422, r.statusCode())
        assertEquals("VALIDATION_FAILED", jsonString(r.body(), "code"))
        listOf("username", "role", "password").forEach { assertContains(r.body(), it) }
        assertFalse(r.body().contains("\"$weak\""))
        val r2 = http.send("POST", "/api/users", createBody("trungtenmatkhau", password = "trungtenmatkhau"), t)
        assertEquals(422, r2.statusCode())
        assertContains(r2.body(), "password")
    }

    @Test
    fun `STAFF and MANAGER get 403 on every user endpoint and anonymous gets 401`() {
        val staff = uniq("staff"); val manager = uniq("mgr")
        seed(staff, "STAFF"); seed(manager, "MANAGER")
        val target = seed(uniq("muctieu"), "STAFF")
        val calls = listOf(
            Triple("GET", "/api/users", null as String?),
            Triple("GET", "/api/users/$target", null),
            Triple("POST", "/api/users", createBody(uniq("x"))),
            Triple("PATCH", "/api/users/$target", body("fullName" to "Doi ten")),
            Triple("PUT", "/api/users/$target/role", body("role" to "MANAGER")),
            Triple("POST", "/api/users/$target/deactivate", null),
            Triple("POST", "/api/users/$target/activate", null),
            Triple("POST", "/api/users/$target/reset-password", body("newPassword" to "Mat-khau-moi-12345")),
        )
        for (who in listOf(staff, manager)) {
            val tk = http.tokenOf(who, TEST_USER_PASSWORD)
            for ((m, p, b) in calls) {
                val r = http.send(m, p, b, tk)
                assertEquals(403, r.statusCode(), "$who $m $p")
                assertEquals("FORBIDDEN", jsonString(r.body(), "code"))
            }
        }
        for ((m, p, b) in calls) assertEquals(401, http.send(m, p, b).statusCode(), "$m $p")
        admin().use { assertEquals("STAFF", it.scalarString("SELECT role FROM app_users WHERE id = ?", target)) }
    }

    @Test
    fun `list supports filters, paging and never exposes secrets`() {
        val t = ownerToken()
        val tag = uniq("loc")
        repeat(3) { seed("${tag}a$it", "STAFF") }
        seed("${tag}m", "MANAGER")
        val inactive = seed("${tag}z", "STAFF")
        admin().use { it.exec("UPDATE app_users SET is_active = false WHERE id = ?", inactive) }

        val all = http.send("GET", "/api/users?q=$tag&size=100", token = t)
        assertEquals(200, all.statusCode())
        assertEquals(5, Regex("\"username\"").findAll(all.body()).count())
        listOf("password", "hash", "\$2a").forEach { assertFalse(all.body().contains(it), it) }

        assertEquals(1, Regex("\"username\"").findAll(http.send("GET", "/api/users?q=$tag&role=MANAGER", token = t).body()).count())
        assertEquals(1, Regex("\"username\"").findAll(http.send("GET", "/api/users?q=$tag&active=false", token = t).body()).count())
        assertEquals(4, Regex("\"username\"").findAll(http.send("GET", "/api/users?q=$tag&active=true", token = t).body()).count())

        val p0 = http.send("GET", "/api/users?q=$tag&size=2&page=0", token = t)
        assertEquals(2, Regex("\"username\"").findAll(p0.body()).count())
        assertContains(p0.body(), "\"totalItems\":5")
        assertContains(p0.body(), "\"totalPages\":3")
        assertEquals(1, Regex("\"username\"").findAll(http.send("GET", "/api/users?q=$tag&size=2&page=2", token = t).body()).count())

        assertEquals(0, Regex("\"username\"").findAll(http.send("GET", "/api/users?q=%25", token = t).body()).count(), "% là ký tự thường")
        assertEquals(422, http.send("GET", "/api/users?size=0", token = t).statusCode())
        assertEquals(422, http.send("GET", "/api/users?size=101", token = t).statusCode())
        assertEquals(422, http.send("GET", "/api/users?page=-1", token = t).statusCode())
        assertEquals(422, http.send("GET", "/api/users?role=BOSS", token = t).statusCode())
    }

    @Test
    fun `get returns one user and 404 for a missing id`() {
        val t = ownerToken()
        val id = seed(uniq("doc"), "STAFF")
        val ok = http.send("GET", "/api/users/$id", token = t)
        assertEquals(200, ok.statusCode())
        assertFalse(ok.body().contains("password") || ok.body().contains("hash"))
        val missing = http.send("GET", "/api/users/999999999", token = t)
        assertEquals(404, missing.statusCode())
        assertEquals("NOT_FOUND", jsonString(missing.body(), "code"))
        assertEquals(400, http.send("GET", "/api/users/abc", token = t).statusCode())
    }

    @Test
    fun `update full name writes audit once and the same name is a no-op`() {
        val t = ownerToken()
        val id = seed(uniq("ten"), "STAFF")
        val r = http.send("PATCH", "/api/users/$id", body("fullName" to "  Nguyễn Văn A  "), t)
        assertEquals(200, r.statusCode())
        assertEquals("Nguyễn Văn A", jsonString(r.body(), "fullName"))
        assertEquals(1, audits("UPDATE", id))
        assertEquals(200, http.send("PATCH", "/api/users/$id", body("fullName" to "Nguyễn Văn A"), t).statusCode())
        assertEquals(1, audits("UPDATE", id))
        assertEquals(422, http.send("PATCH", "/api/users/$id", body("fullName" to " "), t).statusCode())
        assertEquals(404, http.send("PATCH", "/api/users/999999999", body("fullName" to "X"), t).statusCode())
    }

    @Test
    fun `role change takes effect on the existing token immediately and the same role is a no-op`() {
        val t = ownerToken()
        val name = uniq("doivt")
        val id = seed(name, "STAFF")
        val userToken = http.tokenOf(name, TEST_USER_PASSWORD)
        assertEquals(403, http.send("GET", "/api/users", token = userToken).statusCode())

        val r = http.send("PUT", "/api/users/$id/role", body("role" to "OWNER"), t)
        assertEquals(200, r.statusCode())
        assertEquals("OWNER", jsonString(r.body(), "role"))
        assertEquals(1, audits("CHANGE_ROLE", id))
        assertEquals("OWNER", jsonString(http.send("GET", "/api/auth/me", token = userToken).body(), "role"))
        assertEquals(200, http.send("GET", "/api/users", token = userToken).statusCode())

        assertEquals(200, http.send("PUT", "/api/users/$id/role", body("role" to "OWNER"), t).statusCode())
        assertEquals(1, audits("CHANGE_ROLE", id))
        assertEquals(422, http.send("PUT", "/api/users/$id/role", body("role" to "BOSS"), t).statusCode())
        val detail = admin().use { it.scalarString("SELECT detail::text FROM audit_log WHERE action = 'CHANGE_ROLE' AND entity_id = ?", id)!! }
        assertContains(detail, "STAFF"); assertContains(detail, "OWNER")
    }

    @Test
    fun `the only active OWNER cannot be demoted or deactivated, but can once another OWNER exists`() {
        val t = ownerToken()
        val me = ownerId()
        admin().use { it.exec("UPDATE app_users SET is_active = false WHERE role = 'OWNER' AND id <> ?", me) }

        val demote = http.send("PUT", "/api/users/$me/role", body("role" to "MANAGER"), t)
        assertEquals(409, demote.statusCode())
        assertEquals("LAST_OWNER", jsonString(demote.body(), "code"))
        val off = http.send("POST", "/api/users/$me/deactivate", token = t)
        assertEquals(409, off.statusCode())
        assertEquals("LAST_OWNER", jsonString(off.body(), "code"))
        admin().use {
            assertEquals("OWNER", it.scalarString("SELECT role FROM app_users WHERE id = ?", me))
            assertEquals(0L, it.scalarLong("SELECT count(*) FROM audit_log WHERE entity_id = ? AND action IN ('CHANGE_ROLE','DEACTIVATE')", me))
        }

        seed(uniq("owner2"), "OWNER")
        assertEquals(200, http.send("PUT", "/api/users/$me/role", body("role" to "MANAGER"), t).statusCode())
        // owner01 đã là MANAGER: token cũ không còn quyền; chuyển sang OWNER thứ hai để dọn
        assertEquals(403, http.send("GET", "/api/users", token = t).statusCode())
        admin().use {
            assertEquals(1L, it.scalarLong("SELECT count(*) FROM app_users WHERE role = 'OWNER' AND is_active"))
            it.exec("UPDATE app_users SET role = 'OWNER' WHERE id = ?", me)
        }
    }

    @Test
    fun `deactivate and activate are idempotent, audit once, and a locked user loses access immediately`() {
        val t = ownerToken()
        val name = uniq("khoa")
        val id = seed(name, "STAFF")
        val userToken = http.tokenOf(name, TEST_USER_PASSWORD)
        assertEquals(200, http.send("GET", "/api/auth/me", token = userToken).statusCode())

        val off = http.send("POST", "/api/users/$id/deactivate", token = t)
        assertEquals(200, off.statusCode())
        assertContains(off.body(), "\"active\":false")
        assertEquals(1, audits("DEACTIVATE", id))
        assertEquals(401, http.send("GET", "/api/auth/me", token = userToken).statusCode())
        assertEquals(401, http.login(name, TEST_USER_PASSWORD).statusCode())

        assertEquals(200, http.send("POST", "/api/users/$id/deactivate", token = t).statusCode())
        assertEquals(1, audits("DEACTIVATE", id), "khóa lần hai là no-op")

        val on = http.send("POST", "/api/users/$id/activate", token = t)
        assertEquals(200, on.statusCode())
        assertContains(on.body(), "\"active\":true")
        assertEquals(1, audits("ACTIVATE", id))
        assertEquals(200, http.send("POST", "/api/users/$id/activate", token = t).statusCode())
        assertEquals(1, audits("ACTIVATE", id))
        assertEquals(200, http.login(name, TEST_USER_PASSWORD).statusCode())
        assertEquals(404, http.send("POST", "/api/users/999999999/deactivate", token = t).statusCode())
    }

    @Test
    fun `reset password replaces the credentials, audits without secrets and enforces the policy`() {
        val t = ownerToken()
        val name = uniq("datlai")
        val id = seed(name, "STAFF")
        val newPassword = "Mat-khau-moi-9876"

        val weak = http.send("POST", "/api/users/$id/reset-password", body("newPassword" to "ngan"), t)
        assertEquals(422, weak.statusCode())
        assertFalse(weak.body().contains("\"ngan\""))
        val sameAsUser = http.send("POST", "/api/users/$id/reset-password", body("newPassword" to name), t)
        assertEquals(422, sameAsUser.statusCode())

        val ok = http.send("POST", "/api/users/$id/reset-password", body("newPassword" to newPassword), t)
        assertEquals(204, ok.statusCode())
        assertEquals(401, http.login(name, TEST_USER_PASSWORD).statusCode())
        assertEquals(200, http.login(name, newPassword).statusCode())
        assertEquals(1, audits("RESET_PASSWORD", id))
        admin().use {
            val detail = it.scalarString("SELECT coalesce(detail::text, '') FROM audit_log WHERE action = 'RESET_PASSWORD' AND entity_id = ?", id)!!
            assertFalse(detail.contains(newPassword) || detail.contains("$2"), detail)
            val hash = it.scalarString("SELECT password_hash FROM app_users WHERE id = ?", id)!!
            assertTrue(hash.startsWith("$2") && !hash.contains(newPassword))
        }
        assertEquals(404, http.send("POST", "/api/users/999999999/reset-password", body("newPassword" to newPassword), t).statusCode())

        val self = http.send("POST", "/api/users/${ownerId()}/reset-password", body("newPassword" to newPassword), t)
        assertEquals(422, self.statusCode())
        assertEquals("SELF_RESET_NOT_ALLOWED", jsonString(self.body(), "code"))
        assertEquals(200, http.login(TEST_OWNER_USERNAME, TEST_OWNER_PASSWORD).statusCode())
    }

    @Test
    fun `actor comes from the token, a body actorId is ignored`() {
        val t = ownerToken()
        val other = seed(uniq("gia"), "OWNER")
        val name = uniq("tao")
        val r = http.send("POST", "/api/users", """{"username":"$name","fullName":"A","role":"STAFF","password":"$TEST_USER_PASSWORD","actorId":$other,"createdBy":$other}""", t)
        assertEquals(201, r.statusCode(), r.body())
        admin().use {
            assertEquals(ownerId(), it.scalarLong("SELECT actor_id FROM audit_log WHERE action = 'CREATE' AND detail->>'username' = ?", name))
        }
    }
}
