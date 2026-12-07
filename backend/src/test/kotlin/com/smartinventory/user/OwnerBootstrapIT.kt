package com.smartinventory.user

import com.smartinventory.SmartInventoryApplication
import com.smartinventory.support.SharedCluster
import com.smartinventory.support.TEST_OWNER_PASSWORD
import com.smartinventory.support.TEST_OWNER_USERNAME
import com.smartinventory.support.TestSecrets
import com.smartinventory.support.appProperties
import com.smartinventory.support.scalarLong
import com.smartinventory.support.scalarString
import org.junit.jupiter.api.Test
import org.springframework.boot.builder.SpringApplicationBuilder
import org.springframework.context.ConfigurableApplicationContext
import java.util.concurrent.CyclicBarrier
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertFalse
import kotlin.test.assertTrue

/**
 * Bootstrap OWNER trên database trống / đã có người dùng / nhiều luồng đồng thời. Mỗi kịch bản dùng database riêng.
 * Ứng dụng được khởi động bằng SpringApplicationBuilder để kiểm tra cả trường hợp khởi động thất bại.
 */
class OwnerBootstrapIT {
    private val secret = TestSecrets.jwtSecret()

    private fun start(db: String, props: Map<String, String>): ConfigurableApplicationContext {
        SharedCluster.cluster.createDatabase(db)
        val args = (props + mapOf("server.port" to "0", "spring.main.banner-mode" to "off")).map { (k, v) -> "--$k=$v" }.toTypedArray()
        return SpringApplicationBuilder(SmartInventoryApplication::class.java).run(*args)
    }

    private fun messages(t: Throwable): String {
        val sb = StringBuilder()
        var cur: Throwable? = t
        var depth = 0
        while (cur != null && depth < 20) {
            sb.append(cur.message).append('\n')
            cur = if (cur.cause === cur) null else cur.cause
            depth++
        }
        return sb.toString()
    }

    private fun users(db: String) = SharedCluster.cluster.admin(db).use { it.scalarLong("SELECT count(*) FROM app_users") }

    @Test
    fun `empty database without bootstrap configuration stops startup with a clear message`() {
        val db = "si_boot_missing"
        val c = SharedCluster.cluster
        val ex = assertFailsWith<Exception> {
            start(db, appProperties(c, db, secret, ownerUsername = null, ownerPassword = null, ownerFullName = null))
        }
        val text = messages(ex)
        listOf("SI_BOOTSTRAP_OWNER_USERNAME", "SI_BOOTSTRAP_OWNER_PASSWORD", "SI_BOOTSTRAP_OWNER_FULL_NAME").forEach { assertTrue(text.contains(it), it) }
        assertEquals(0L, users(db), "không tạo người dùng nào")
    }

    @Test
    fun `empty database with a weak password stops startup without printing the password`() {
        val db = "si_boot_weak"
        val c = SharedCluster.cluster
        val ex = assertFailsWith<Exception> { start(db, appProperties(c, db, secret, ownerPassword = "weakpw1")) }
        val text = messages(ex)
        assertTrue(text.contains("SI_BOOTSTRAP_OWNER_PASSWORD"))
        assertFalse(text.contains("weakpw1"))
        assertEquals(0L, users(db))
    }

    @Test
    fun `missing JWT secret stops startup and names SI_JWT_SECRET`() {
        val db = "si_boot_nosecret"
        val c = SharedCluster.cluster
        val ex = assertFailsWith<Exception> { start(db, appProperties(c, db, jwtSecret = "")) }
        assertTrue(messages(ex).contains("SI_JWT_SECRET"))
    }

    @Test
    fun `restart with users present creates nothing and never resets the owner password`() {
        val db = "si_boot_restart"
        val c = SharedCluster.cluster
        start(db, appProperties(c, db, secret)).close()
        val hash1 = c.admin(db).use { it.scalarString("SELECT password_hash FROM app_users WHERE username = ?", TEST_OWNER_USERNAME) }
        assertEquals(1L, users(db))

        // Khởi động lại với cấu hình bootstrap KHÁC: bị bỏ qua hoàn toàn
        start(db, appProperties(c, db, secret, ownerUsername = "owner02", ownerPassword = "Mot-mat-khau-khac-123")).close()
        assertEquals(1L, users(db))
        assertEquals(hash1, c.admin(db).use { it.scalarString("SELECT password_hash FROM app_users WHERE username = ?", TEST_OWNER_USERNAME) })
        assertEquals(1L, c.admin(db).use { it.scalarLong("SELECT count(*) FROM audit_log WHERE action = 'BOOTSTRAP'") })

        // Khởi động lại không cấu hình bootstrap: vẫn chạy bình thường
        start(db, appProperties(c, db, secret, ownerUsername = null, ownerPassword = null, ownerFullName = null)).close()
        assertEquals(1L, users(db))
    }

    @Test
    fun `a locked user still counts so bootstrap does not create another owner`() {
        val db = "si_boot_locked"
        val c = SharedCluster.cluster
        start(db, appProperties(c, db, secret)).close()
        c.admin(db).use { it.createStatement().use { s -> s.executeUpdate("UPDATE app_users SET is_active = false") } }
        start(db, appProperties(c, db, secret, ownerUsername = "owner02")).close()
        assertEquals(1L, users(db))
    }

    @Test
    fun `eight concurrent bootstrap calls on an empty table create exactly one owner and one audit row`() {
        val db = "si_boot_race"
        val c = SharedCluster.cluster
        start(db, appProperties(c, db, secret)).use { ctx ->
            // Đưa bảng về trống bằng kết nối quản trị (superuser của container, chỉ trong test): tắt trigger/khóa ngoại của phiên
            // này bằng session_replication_role rồi xóa; sau đó mới chạy đua.
            c.admin(db).use {
                it.createStatement().use { s ->
                    s.execute("SET session_replication_role = replica")
                    s.execute("DELETE FROM audit_log")
                    s.execute("DELETE FROM app_users")
                }
            }
            assertEquals(0L, users(db))

            val service = ctx.getBean(OwnerBootstrapService::class.java)
            val owner = BootstrapProperties.Owner("owner-race", "Mat-khau-dua-tranh-123", "Chủ đua tranh")
            val threads = 8
            val barrier = CyclicBarrier(threads)
            val pool = Executors.newFixedThreadPool(threads)
            try {
                val futures = (1..threads).map {
                    pool.submit<OwnerBootstrapService.Result> {
                        barrier.await(30, TimeUnit.SECONDS)
                        service.bootstrapIfEmpty(owner)
                    }
                }
                val results = futures.map { it.get(60, TimeUnit.SECONDS) }
                assertEquals(1, results.count { it == OwnerBootstrapService.Result.CREATED })
                assertEquals(threads - 1, results.count { it == OwnerBootstrapService.Result.SKIPPED_USERS_EXIST })
            } finally {
                pool.shutdownNow()
            }
            assertEquals(1L, users(db))
            assertEquals(1L, c.admin(db).use { it.scalarLong("SELECT count(*) FROM audit_log WHERE action = 'BOOTSTRAP'") })
            assertEquals(1L, c.admin(db).use { it.scalarLong("SELECT count(*) FROM app_users WHERE role = 'OWNER'") })
        }
    }

    @Test
    fun `bootstrap password is stored only as a BCrypt hash`() {
        val db = "si_boot_hash"
        val c = SharedCluster.cluster
        start(db, appProperties(c, db, secret)).close()
        c.admin(db).use {
            val hash = it.scalarString("SELECT password_hash FROM app_users WHERE username = ?", TEST_OWNER_USERNAME)!!
            assertTrue(hash.startsWith("$2"))
            assertFalse(hash.contains(TEST_OWNER_PASSWORD))
        }
    }
}
