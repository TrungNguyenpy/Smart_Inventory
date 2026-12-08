package com.smartinventory.user

import com.smartinventory.support.SharedCluster
import com.smartinventory.support.TEST_USER_PASSWORD
import com.smartinventory.support.TestHttp
import com.smartinventory.support.TestSecrets
import com.smartinventory.support.appProperties
import com.smartinventory.support.exec
import com.smartinventory.support.scalarLong
import org.junit.jupiter.api.Test
import org.springframework.boot.test.context.SpringBootTest
import org.springframework.boot.test.web.server.LocalServerPort
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder
import org.springframework.test.context.DynamicPropertyRegistry
import org.springframework.test.context.DynamicPropertySource
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import kotlin.test.assertEquals
import kotlin.test.assertTrue

/**
 * Tranh chấp OWNER cuối cùng (docs/04 mục 12): các request quản trị đồng thời không bao giờ để hệ thống hết OWNER hoạt động.
 * Dùng database riêng `si_lastowner` để trạng thái OWNER không bị test khác làm nhiễu.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class LastOwnerRaceIT {
    companion object {
        private const val DB = "si_lastowner"
        private val SECRET = TestSecrets.jwtSecret()
        private val encoder = BCryptPasswordEncoder(10)
        private const val ROUNDS = 6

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

    private fun seedOwner(username: String): Long = admin().use {
        it.exec("INSERT INTO app_users(username, password_hash, full_name, role) VALUES (?, ?, ?, 'OWNER')", username, encoder.encode(TEST_USER_PASSWORD), "Owner $username")
        it.scalarLong("SELECT id FROM app_users WHERE username = ?", username)
    }

    private fun activeOwners(): Long = admin().use { it.scalarLong("SELECT count(*) FROM app_users WHERE role = 'OWNER' AND is_active") }

    private fun resetOwners() = admin().use { it.exec("UPDATE app_users SET is_active = false WHERE role = 'OWNER'") }

    /** Chạy các lệnh gọi cùng lúc (rào chắn) và trả về mã trạng thái theo thứ tự. */
    private fun concurrently(vararg calls: () -> Int): List<Int> {
        val pool = Executors.newFixedThreadPool(calls.size)
        try {
            val ready = CountDownLatch(calls.size)
            val go = CountDownLatch(1)
            val futures = calls.map { call ->
                pool.submit<Int> {
                    ready.countDown()
                    go.await()
                    call()
                }
            }
            assertTrue(ready.await(10, TimeUnit.SECONDS))
            go.countDown()
            return futures.map { it.get(60, TimeUnit.SECONDS) }
        } finally {
            pool.shutdownNow()
        }
    }

    @Test
    fun `two OWNERs demoting or deactivating each other concurrently always leave one active OWNER`() {
        repeat(ROUNDS) { round ->
            resetOwners()
            val a = "ra$round"; val b = "rb$round"
            val idA = seedOwner(a); val idB = seedOwner(b)
            val tokenA = http.tokenOf(a, TEST_USER_PASSWORD)
            val tokenB = http.tokenOf(b, TEST_USER_PASSWORD)
            val demote = round % 2 == 0
            val results = concurrently(
                { if (demote) http.send("PUT", "/api/users/$idB/role", """{"role":"STAFF"}""", tokenA).statusCode() else http.send("POST", "/api/users/$idB/deactivate", token = tokenA).statusCode() },
                { if (demote) http.send("PUT", "/api/users/$idA/role", """{"role":"STAFF"}""", tokenB).statusCode() else http.send("POST", "/api/users/$idA/deactivate", token = tokenB).statusCode() },
            )
            assertEquals(1, results.count { it == 200 }, "vòng $round: $results")
            // Người thua đã bị hạ quyền (403) hoặc bị khóa (401) trước khi lấy được khóa, hoặc bị chặn bởi OWNER cuối (409)
            assertTrue(results.filter { it != 200 }.all { it in listOf(401, 403, 409) }, "vòng $round: $results")
            assertEquals(1L, activeOwners(), "vòng $round: $results")
        }
    }

    @Test
    fun `parallel demote and deactivate of the single OWNER are both refused`() {
        resetOwners()
        val name = "solo"
        val id = seedOwner(name)
        val token = http.tokenOf(name, TEST_USER_PASSWORD)
        repeat(ROUNDS) {
            val results = concurrently(
                { http.send("PUT", "/api/users/$id/role", """{"role":"STAFF"}""", token).statusCode() },
                { http.send("POST", "/api/users/$id/deactivate", token = token).statusCode() },
            )
            assertEquals(listOf(409, 409), results)
            assertEquals(1L, activeOwners())
        }
        admin().use {
            assertEquals(0L, it.scalarLong("SELECT count(*) FROM audit_log WHERE entity_id = ? AND action IN ('CHANGE_ROLE','DEACTIVATE')", id))
        }
    }
}
