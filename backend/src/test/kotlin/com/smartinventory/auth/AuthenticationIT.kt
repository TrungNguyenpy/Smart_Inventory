package com.smartinventory.auth

import ch.qos.logback.classic.Logger
import ch.qos.logback.classic.spi.ILoggingEvent
import ch.qos.logback.core.read.ListAppender
import com.nimbusds.jose.JWSAlgorithm
import com.nimbusds.jose.JWSHeader
import com.nimbusds.jose.crypto.MACSigner
import com.nimbusds.jwt.JWTClaimsSet
import com.nimbusds.jwt.PlainJWT
import com.nimbusds.jwt.SignedJWT
import com.smartinventory.security.JwtProperties
import com.smartinventory.security.JwtService
import com.smartinventory.support.MutableClock
import com.smartinventory.support.SharedCluster
import com.smartinventory.support.TEST_OWNER_PASSWORD
import com.smartinventory.support.TEST_OWNER_USERNAME
import com.smartinventory.support.TEST_USER_PASSWORD
import com.smartinventory.support.TestHttp
import com.smartinventory.support.TestSecrets
import com.smartinventory.support.appProperties
import com.smartinventory.support.exec
import com.smartinventory.support.jsonString
import com.smartinventory.support.query
import com.smartinventory.support.scalarLong
import com.smartinventory.support.scalarString
import org.junit.jupiter.api.AfterEach
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.slf4j.LoggerFactory
import org.springframework.boot.test.context.SpringBootTest
import org.springframework.boot.test.web.server.LocalServerPort
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder
import org.springframework.test.context.DynamicPropertyRegistry
import org.springframework.test.context.DynamicPropertySource
import java.time.Duration
import java.time.Instant
import java.util.Base64
import java.util.Date
import kotlin.test.assertContains
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertTrue

/**
 * Chạy cả ứng dụng trên database TRỐNG `si_auth`: Flyway tạo schema, bootstrap tạo OWNER đầu tiên, rồi gọi API thật qua HTTP.
 * Người dùng phụ được thêm bằng kết nối quản trị của container (chỉ để chuẩn bị dữ liệu test).
 * Ngưỡng theo IP được nâng lên 1000 để các test không ảnh hưởng nhau (ngưỡng IP được test riêng ở LoginThrottleTest).
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class AuthenticationIT {
    companion object {
        private const val DB = "si_auth"
        private val SECRET = TestSecrets.jwtSecret()
        private val encoder = BCryptPasswordEncoder(10)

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
    private val captured = ListAppender<ILoggingEvent>()
    private val rootLogger get() = LoggerFactory.getLogger(org.slf4j.Logger.ROOT_LOGGER_NAME) as Logger

    @BeforeEach
    fun startCapture() {
        captured.start()
        rootLogger.addAppender(captured)
    }

    @AfterEach
    fun stopCapture() {
        rootLogger.detachAppender(captured)
        captured.stop()
    }

    private fun admin() = SharedCluster.cluster.admin(DB)

    private fun createUser(username: String, role: String = "STAFF", password: String = TEST_USER_PASSWORD): Long =
        admin().use {
            it.exec("INSERT INTO app_users(username, password_hash, full_name, role) VALUES (?, ?, ?, ?)", username, encoder.encode(password), "Người dùng $username", role)
            it.scalarLong("SELECT id FROM app_users WHERE username = ?", username)
        }

    private fun tokenWith(clock: MutableClock = MutableClock(Instant.now()), secret: String = SECRET, issuer: String = "smart-inventory", sub: Long = 1) =
        JwtService(JwtProperties(secret, issuer, Duration.ofHours(8)), clock).issue(sub).token

    @Test
    fun `bootstrap created exactly one OWNER with a BCrypt hash and one audit row without secrets`() {
        admin().use {
            assertEquals(1L, it.scalarLong("SELECT count(*) FROM app_users WHERE role = 'OWNER' AND username = ?", TEST_OWNER_USERNAME))
            val hash = it.scalarString("SELECT password_hash FROM app_users WHERE username = ?", TEST_OWNER_USERNAME)!!
            assertTrue(hash.startsWith("$2"), "BCrypt")
            assertFalse(hash.contains(TEST_OWNER_PASSWORD))
            assertEquals(1L, it.scalarLong("SELECT count(*) FROM audit_log WHERE action = 'BOOTSTRAP' AND entity_type = 'USER'"))
            val detail = it.scalarString("SELECT detail::text FROM audit_log WHERE action = 'BOOTSTRAP'")!!
            assertFalse(detail.contains(TEST_OWNER_PASSWORD) || detail.contains("$2"), detail)
        }
    }

    @Test
    fun `login succeeds and me returns the current user without secrets`() {
        val r = http.login(TEST_OWNER_USERNAME, TEST_OWNER_PASSWORD)
        assertEquals(200, r.statusCode())
        val token = assertNotNull(jsonString(r.body(), "accessToken"))
        assertEquals("Bearer", jsonString(r.body(), "tokenType"))
        assertEquals("OWNER", jsonString(r.body(), "role"))
        assertNotNull(jsonString(r.body(), "expiresAt"))
        listOf("password", "hash", "\$2a", "\$2b").forEach { assertFalse(r.body().contains(it), it) }
        assertTrue(r.headers().firstValue("X-Request-Id").isPresent)

        val me = http.send("GET", "/api/auth/me", token = token)
        assertEquals(200, me.statusCode())
        assertEquals(TEST_OWNER_USERNAME, jsonString(me.body(), "username"))
        assertEquals("OWNER", jsonString(me.body(), "role"))
        listOf("password", "hash").forEach { assertFalse(me.body().contains(it), it) }
    }

    @Test
    fun `username is case-insensitive and trimmed at login`() {
        assertEquals(200, http.login("  " + TEST_OWNER_USERNAME.uppercase() + " ", TEST_OWNER_PASSWORD).statusCode())
    }

    @Test
    fun `wrong password and unknown user give the same 401 and requestId matches the header`() {
        val wrong = http.login(TEST_OWNER_USERNAME, "Sai-mat-khau-12345")
        val unknown = http.login("khongtontai99", "Sai-mat-khau-12345")
        listOf(wrong, unknown).forEach {
            assertEquals(401, it.statusCode())
            assertTrue(it.headers().firstValue("Content-Type").orElse("").startsWith("application/problem+json"))
            assertEquals("INVALID_CREDENTIALS", jsonString(it.body(), "code"))
            assertEquals(it.headers().firstValue("X-Request-Id").orElseThrow(), jsonString(it.body(), "requestId"))
        }
        assertEquals(jsonString(wrong.body(), "detail"), jsonString(unknown.body(), "detail"))
    }

    @Test
    fun `invalid login body is 422 with field errors`() {
        val r = http.send("POST", "/api/auth/login", """{"username":"","password":""}""")
        assertEquals(422, r.statusCode())
        assertEquals("VALIDATION_FAILED", jsonString(r.body(), "code"))
        assertContains(r.body(), "\"errors\"")
        assertContains(r.body(), "username")
        assertEquals(400, http.send("POST", "/api/auth/login", "{khong phai json").statusCode())
    }

    @Test
    fun `requests without a valid token are 401`() {
        assertEquals(401, http.send("GET", "/api/auth/me").statusCode())
        assertEquals(401, http.send("GET", "/api/auth/me", token = "garbage").statusCode())
        assertEquals(401, http.send("GET", "/api/auth/me", token = "a.b.c").statusCode())
        assertEquals(200, http.send("GET", "/actuator/health").statusCode())
    }

    @Test
    fun `expired token wrong signature wrong issuer and alg none are rejected`() {
        val ownerId = admin().use { it.scalarLong("SELECT id FROM app_users WHERE username = ?", TEST_OWNER_USERNAME) }
        val good = tokenWith(sub = ownerId)
        assertEquals(200, http.send("GET", "/api/auth/me", token = good).statusCode())

        val expired = tokenWith(MutableClock(Instant.now().minus(Duration.ofHours(9))), sub = ownerId)
        assertEquals(401, http.send("GET", "/api/auth/me", token = expired).statusCode())
        assertEquals(401, http.send("GET", "/api/auth/me", token = tokenWith(secret = TestSecrets.jwtSecret(), sub = ownerId)).statusCode())
        assertEquals(401, http.send("GET", "/api/auth/me", token = tokenWith(issuer = "ke-gia-mao", sub = ownerId)).statusCode())

        val claims = JWTClaimsSet.Builder().subject(ownerId.toString()).issuer("smart-inventory")
            .issueTime(Date()).expirationTime(Date(System.currentTimeMillis() + 3_600_000)).build()
        assertEquals(401, http.send("GET", "/api/auth/me", token = PlainJWT(claims).serialize()).statusCode())
        val signed512 = SignedJWT(JWSHeader.Builder(JWSAlgorithm.HS512).build(), claims).also { it.sign(MACSigner(ByteArray(64) { 7 })) }.serialize()
        assertEquals(401, http.send("GET", "/api/auth/me", token = signed512).statusCode())
    }

    @Test
    fun `locked user cannot login and an existing token stops working immediately`() {
        val id = createUser("locked01")
        val token = http.tokenOf("locked01", TEST_USER_PASSWORD)
        assertEquals(200, http.send("GET", "/api/auth/me", token = token).statusCode())
        admin().use { it.exec("UPDATE app_users SET is_active = false WHERE id = ?", id) }
        val r = http.send("GET", "/api/auth/me", token = token)
        assertEquals(401, r.statusCode())
        assertEquals("UNAUTHENTICATED", jsonString(r.body(), "code"))
        val login = http.login("locked01", TEST_USER_PASSWORD)
        assertEquals(401, login.statusCode())
        assertEquals("INVALID_CREDENTIALS", jsonString(login.body(), "code"))
        admin().use { it.exec("UPDATE app_users SET is_active = true WHERE id = ?", id) }
        assertEquals(200, http.send("GET", "/api/auth/me", token = token).statusCode())
    }

    @Test
    fun `role change in the database takes effect on an existing token`() {
        val id = createUser("role01")
        val token = http.tokenOf("role01", TEST_USER_PASSWORD)
        assertEquals("STAFF", jsonString(http.send("GET", "/api/auth/me", token = token).body(), "role"))
        admin().use { it.exec("UPDATE app_users SET role = 'MANAGER' WHERE id = ?", id) }
        assertEquals("MANAGER", jsonString(http.send("GET", "/api/auth/me", token = token).body(), "role"))
    }

    @Test
    fun `five failures block the sixth attempt with 429 even with the right password`() {
        createUser("thr01")
        repeat(5) { assertEquals(401, http.login("thr01", "Sai-mat-khau-12345").statusCode()) }
        val blocked = http.login("thr01", TEST_USER_PASSWORD)
        assertEquals(429, blocked.statusCode())
        assertEquals("LOGIN_THROTTLED", jsonString(blocked.body(), "code"))
        val retry = blocked.headers().firstValue("Retry-After").orElseThrow().toLong()
        assertTrue(retry in 1..900, "Retry-After=$retry")
        assertEquals(200, http.login(TEST_OWNER_USERNAME, TEST_OWNER_PASSWORD).statusCode(), "người dùng khác không bị ảnh hưởng")
    }

    @Test
    fun `change password verifies the current password and enforces the policy`() {
        val id = createUser("chg01")
        val token = http.tokenOf("chg01", TEST_USER_PASSWORD)
        val newPassword = "Mat-khau-moi-98765"

        val wrong = http.send("POST", "/api/auth/change-password", """{"currentPassword":"Sai-mat-khau-12345","newPassword":"$newPassword"}""", token)
        assertEquals(422, wrong.statusCode())
        assertEquals("INVALID_CURRENT_PASSWORD", jsonString(wrong.body(), "code"))

        val weak = http.send("POST", "/api/auth/change-password", """{"currentPassword":"$TEST_USER_PASSWORD","newPassword":"ngan"}""", token)
        assertEquals(422, weak.statusCode())
        assertEquals("VALIDATION_FAILED", jsonString(weak.body(), "code"))

        val same = http.send("POST", "/api/auth/change-password", """{"currentPassword":"$TEST_USER_PASSWORD","newPassword":"$TEST_USER_PASSWORD"}""", token)
        assertEquals(422, same.statusCode())

        assertEquals(401, http.send("POST", "/api/auth/change-password", """{"currentPassword":"a","newPassword":"b"}""").statusCode())

        val ok = http.send("POST", "/api/auth/change-password", """{"currentPassword":"$TEST_USER_PASSWORD","newPassword":"$newPassword"}""", token)
        assertEquals(204, ok.statusCode())
        assertEquals(401, http.login("chg01", TEST_USER_PASSWORD).statusCode())
        assertEquals(200, http.login("chg01", newPassword).statusCode())
        // Giới hạn đã biết (docs/04 mục 1): token cũ vẫn dùng được tới khi hết hạn
        assertEquals(200, http.send("GET", "/api/auth/me", token = token).statusCode())

        admin().use {
            assertEquals(1L, it.scalarLong("SELECT count(*) FROM audit_log WHERE action = 'CHANGE_PASSWORD' AND entity_id = ? AND actor_id = ?", id, id))
            val detail = it.scalarString("SELECT detail::text FROM audit_log WHERE action = 'CHANGE_PASSWORD' AND entity_id = ?", id)!!
            assertFalse(detail.contains(newPassword) || detail.contains(TEST_USER_PASSWORD) || detail.contains("$2"), detail)
        }
    }

    @Test
    fun `actor is taken from the token and not from the request body`() {
        val victimId = createUser("victim01")
        val attackerToken = http.tokenOf(TEST_OWNER_USERNAME, TEST_OWNER_PASSWORD)
        // Trường lạ trong body bị bỏ qua; đổi mật khẩu luôn áp dụng cho chính người đang đăng nhập
        val r = http.send("POST", "/api/auth/change-password",
            """{"userId":$victimId,"actorId":$victimId,"currentPassword":"$TEST_USER_PASSWORD","newPassword":"Mat-khau-moi-98765"}""", attackerToken)
        assertEquals(422, r.statusCode())
        assertEquals(200, http.login("victim01", TEST_USER_PASSWORD).statusCode())
    }

    @Test
    fun `passwords and tokens never appear in logs`() {
        createUser("log01")
        val bad = "Sai-mat-khau-LOG-12345"
        http.login("log01", bad)
        val login = http.login("log01", TEST_USER_PASSWORD)
        val token = assertNotNull(jsonString(login.body(), "accessToken"))
        http.send("POST", "/api/auth/change-password", """{"currentPassword":"$TEST_USER_PASSWORD","newPassword":"Mat-khau-moi-LOG-1"}""", token)
        http.send("GET", "/api/auth/me", token = "$token.broken")
        val text = captured.list.joinToString("\n") { it.formattedMessage + " " + (it.throwableProxy?.message ?: "") }
        listOf(bad, TEST_USER_PASSWORD, "Mat-khau-moi-LOG-1", token, TEST_OWNER_PASSWORD, SECRET).forEach {
            assertFalse(text.contains(it), "log chứa giá trị nhạy cảm")
        }
        assertTrue(text.contains("Đăng nhập thất bại"), "vẫn có log sự kiện")
    }

    @Test
    fun `decoded token claims contain no role`() {
        val token = http.tokenOf(TEST_OWNER_USERNAME, TEST_OWNER_PASSWORD)
        val payload = String(Base64.getUrlDecoder().decode(token.split(".")[1]))
        assertFalse(payload.contains("role") || payload.contains("OWNER"), payload)
    }
}
