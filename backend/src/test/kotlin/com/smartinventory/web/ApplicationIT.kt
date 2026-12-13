package com.smartinventory.web

import com.smartinventory.support.APP_ROLE
import com.smartinventory.support.OWNER_ROLE
import com.smartinventory.support.SharedCluster
import com.smartinventory.support.TestSecrets
import com.smartinventory.support.appProperties
import com.smartinventory.support.query
import com.smartinventory.support.scalarString
import jakarta.persistence.EntityManagerFactory
import org.flywaydb.core.Flyway
import org.junit.jupiter.api.Test
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.test.context.SpringBootTest
import org.springframework.boot.test.web.server.LocalServerPort
import org.springframework.context.ApplicationContext
import org.springframework.security.core.userdetails.UserDetailsService
import org.springframework.security.core.userdetails.UsernameNotFoundException
import org.springframework.test.context.DynamicPropertyRegistry
import org.springframework.test.context.DynamicPropertySource
import java.net.URI
import java.net.http.HttpClient
import java.net.http.HttpRequest
import java.net.http.HttpResponse
import javax.sql.DataSource
import kotlin.test.assertContains
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertTrue

/**
 * Khởi động cả ứng dụng trên database TRỐNG `si_app`: Flyway (smartinv_owner) tạo schema, DataSource chạy bằng smartinv_app,
 * Hibernate `validate` chạy sau Flyway. Không thay đổi role ở cấp cluster nên dùng cluster chung.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class ApplicationIT {
    companion object {
        private const val DB = "si_app"

        @JvmStatic
        @DynamicPropertySource
        fun properties(registry: DynamicPropertyRegistry) {
            val c = SharedCluster.cluster
            c.createDatabase(DB) // chỉ tạo database trống; migrate do chính ứng dụng (Flyway) thực hiện
            registry.add("spring.datasource.url") { c.url(DB) }
            registry.add("spring.datasource.username") { APP_ROLE }
            registry.add("spring.datasource.password") { c.appPassword }
            registry.add("spring.flyway.url") { c.url(DB) }
            registry.add("spring.flyway.user") { OWNER_ROLE }
            registry.add("spring.flyway.password") { c.ownerPassword }
            // Từ 3.2.1: JWT secret bắt buộc và DB trống cần cấu hình bootstrap OWNER
            appProperties(c, DB, TestSecrets.jwtSecret()).forEach { (k, v) -> registry.add(k) { v } }
        }
    }

    @LocalServerPort
    private var port: Int = 0

    @Autowired
    private lateinit var dataSource: DataSource

    @Autowired
    private lateinit var flyway: Flyway

    @Autowired
    private lateinit var context: ApplicationContext

    @Autowired
    private lateinit var entityManagerFactory: EntityManagerFactory

    private val client = HttpClient.newHttpClient()

    private fun get(path: String, accept: String = "application/json"): HttpResponse<String> =
        client.send(
            HttpRequest.newBuilder(URI.create("http://localhost:$port$path")).header("Accept", accept).GET().build(),
            HttpResponse.BodyHandlers.ofString(),
        )

    @Test
    fun `health endpoint is public and exposes only overall status`() {
        val r = get("/actuator/health")
        assertEquals(200, r.statusCode())
        assertContains(r.body(), "\"status\":\"UP\"")
        listOf("components", "details", "postgres", "jdbc", "diskSpace").forEach { assertFalse(r.body().contains(it), it) }
    }

    @Test
    fun `protected path returns RFC 9457 problem json with 401 and no Basic challenge`() {
        val r = get("/api/anything")
        assertEquals(401, r.statusCode())
        assertTrue(r.headers().firstValue("Content-Type").orElse("").startsWith("application/problem+json"))
        assertEquals(false, r.headers().firstValue("WWW-Authenticate").isPresent)
        val body = r.body()
        listOf(
            "\"type\":\"urn:smartinventory:problem:unauthenticated\"",
            "\"status\":401",
            "\"code\":\"UNAUTHENTICATED\"",
            "\"instance\":\"/api/anything\"",
        ).forEach { assertContains(body, it) }
        listOf("Exception", "at com.", "org.springframework").forEach { assertFalse(body.contains(it), it) }
    }

    @Test
    fun `requestId is generated, consistent between header and error body`() {
        val r = get("/api/anything")
        val header = r.headers().firstValue("X-Request-Id").orElseThrow()
        assertContains(r.body(), "\"requestId\":\"$header\"")
        assertTrue(Regex("^[0-9a-f-]{36}$").matches(header), "tự sinh UUID khi client không gửi")
        assertTrue(get("/actuator/health").headers().firstValue("X-Request-Id").isPresent)
    }

    @Test
    fun `valid inbound requestId is echoed and invalid one is replaced`() {
        fun call(id: String): HttpResponse<String> = client.send(
            HttpRequest.newBuilder(URI.create("http://localhost:$port/api/anything")).header("X-Request-Id", id).GET().build(),
            HttpResponse.BodyHandlers.ofString(),
        )
        val ok = call("test-request-12345")
        assertEquals("test-request-12345", ok.headers().firstValue("X-Request-Id").orElseThrow())
        assertContains(ok.body(), "\"requestId\":\"test-request-12345\"")
        val bad = call("x")
        assertTrue(bad.headers().firstValue("X-Request-Id").orElseThrow() != "x")
    }

    @Test
    fun `other actuator endpoints are not exposed`() {
        assertTrue(get("/actuator/env").statusCode() in listOf(401, 404))
        assertTrue(get("/actuator/beans").statusCode() in listOf(401, 404))
    }

    @Test
    fun `no default Spring Security user and password`() {
        val services = context.getBeansOfType(UserDetailsService::class.java)
        assertEquals(1, services.size)
        assertFailsWith<UsernameNotFoundException> { services.values.single().loadUserByUsername("user") }
    }

    @Test
    fun `datasource runs as smartinv_app and Flyway ran as smartinv_owner`() {
        dataSource.connection.use { c ->
            assertEquals(APP_ROLE, c.scalarString("SELECT current_user"))
        }
        SharedCluster.cluster.asOwner(DB).use { c ->
            val rows = c.query("SELECT version, installed_by, success FROM flyway_schema_history WHERE version IS NOT NULL ORDER BY installed_rank") {
                Triple(it.getString(1), it.getString(2), it.getBoolean(3))
            }
            assertEquals(listOf("1", "2", "3", "4"), rows.map { it.first })
            assertTrue(rows.all { it.second == OWNER_ROLE && it.third })
        }
    }

    @Test
    fun `Flyway is configured safely`() {
        val cfg = flyway.configuration
        assertTrue(cfg.isCleanDisabled)
        assertFalse(cfg.isBaselineOnMigrate)
        assertTrue(cfg.isValidateOnMigrate)
        assertFalse(cfg.isOutOfOrder)
    }

    @Test
    fun `Hibernate started after Flyway and validated the schema it created`() {
        // Context chỉ khởi động được khi `locations` đã tồn tại lúc Hibernate validate => Flyway chạy trước Hibernate.
        assertNotNull(entityManagerFactory)
        assertTrue(entityManagerFactory.metamodel.entities.any { it.name == "LocationEntity" })
        assertEquals("validate", context.environment.getProperty("spring.jpa.hibernate.ddl-auto"))
    }
}
