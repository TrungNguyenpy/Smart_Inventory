package com.smartinventory.support

import java.net.URI
import java.net.http.HttpClient
import java.net.http.HttpRequest
import java.net.http.HttpResponse
import java.security.SecureRandom
import java.time.Clock
import java.time.Instant
import java.time.ZoneId
import java.util.Base64

object TestSecrets {
    private val random = SecureRandom()

    /** Base64 của [bytes] byte ngẫu nhiên, dùng làm JWT secret trong test (không có bí mật nào trong mã nguồn). */
    fun jwtSecret(bytes: Int = 32): String = Base64.getEncoder().encodeToString(ByteArray(bytes).also { random.nextBytes(it) })
}

/** Mật khẩu cố định của test (không phải bí mật, chỉ tồn tại trong database dùng một lần của Testcontainers). */
const val TEST_OWNER_USERNAME = "owner01"
const val TEST_OWNER_PASSWORD = "Owner-Passw0rd-123"
const val TEST_USER_PASSWORD = "User-Passw0rd-4567"

/** Thuộc tính cấu hình để ứng dụng chạy trên [db] của [cluster]: Flyway bằng smartinv_owner, DataSource bằng smartinv_app. */
fun appProperties(
    cluster: TestCluster,
    db: String,
    jwtSecret: String,
    ownerUsername: String? = TEST_OWNER_USERNAME,
    ownerPassword: String? = TEST_OWNER_PASSWORD,
    ownerFullName: String? = "Chủ cửa hàng",
): Map<String, String> {
    val m = linkedMapOf(
        "spring.datasource.url" to cluster.url(db),
        "spring.datasource.username" to APP_ROLE,
        "spring.datasource.password" to cluster.appPassword,
        "spring.flyway.url" to cluster.url(db),
        "spring.flyway.user" to OWNER_ROLE,
        "spring.flyway.password" to cluster.ownerPassword,
        "smartinventory.security.jwt.secret" to jwtSecret,
        "smartinventory.security.bcrypt-strength" to "10",
        "smartinventory.security.login-throttle.ip-max-failures" to "1000",
        // Mỗi ApplicationContext được cache suốt lần chạy Gradle; pool mặc định (10 kết nối, giữ nguyên) của ~20 context vượt max_connections của PostgreSQL.
        "spring.datasource.hikari.maximum-pool-size" to "8",
        "spring.datasource.hikari.minimum-idle" to "1",
    )
    if (ownerUsername != null) m["smartinventory.bootstrap.owner.username"] = ownerUsername
    if (ownerPassword != null) m["smartinventory.bootstrap.owner.password"] = ownerPassword
    if (ownerFullName != null) m["smartinventory.bootstrap.owner.full-name"] = ownerFullName
    return m
}

class TestHttp(private val port: Int) {
    private val client = HttpClient.newHttpClient()

    fun send(method: String, path: String, body: String? = null, token: String? = null): HttpResponse<String> {
        val b = HttpRequest.newBuilder(URI.create("http://localhost:$port$path")).header("Accept", "application/json")
        if (body != null) b.header("Content-Type", "application/json")
        if (token != null) b.header("Authorization", "Bearer $token")
        val publisher = if (body == null) HttpRequest.BodyPublishers.noBody() else HttpRequest.BodyPublishers.ofString(body)
        return client.send(b.method(method, publisher).build(), HttpResponse.BodyHandlers.ofString())
    }

    fun login(username: String, password: String): HttpResponse<String> =
        send("POST", "/api/auth/login", """{"username":"$username","password":"$password"}""")

    fun tokenOf(username: String, password: String): String {
        val r = login(username, password)
        check(r.statusCode() == 200) { "Đăng nhập test thất bại: ${r.statusCode()}" }
        return checkNotNull(jsonString(r.body(), "accessToken"))
    }
}

/** Lấy giá trị chuỗi của trường JSON phẳng hoặc lồng nhau đầu tiên có tên [name] (đủ cho test, không phải parser JSON). */
fun jsonString(body: String, name: String): String? =
    Regex("\"" + Regex.escape(name) + "\"\\s*:\\s*\"((?:[^\"\\\\]|\\\\.)*)\"").find(body)?.groupValues?.get(1)

class MutableClock(var now: Instant) : Clock() {
    override fun getZone(): ZoneId = ZoneId.of("UTC")
    override fun withZone(zone: ZoneId): Clock = this
    override fun instant(): Instant = now
}
