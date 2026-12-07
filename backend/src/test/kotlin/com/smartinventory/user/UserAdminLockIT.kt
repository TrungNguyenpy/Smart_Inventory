package com.smartinventory.user

import com.smartinventory.audit.AuditService
import com.smartinventory.error.ApiException
import com.smartinventory.support.SharedCluster
import com.smartinventory.support.TEST_OWNER_USERNAME
import com.smartinventory.support.TestSecrets
import com.smartinventory.support.appProperties
import com.smartinventory.support.exec
import com.smartinventory.support.scalarLong
import com.smartinventory.support.scalarString
import org.junit.jupiter.api.Test
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.test.context.SpringBootTest
import org.springframework.dao.DataIntegrityViolationException
import org.springframework.jdbc.core.simple.JdbcClient
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder
import org.springframework.test.context.DynamicPropertyRegistry
import org.springframework.test.context.DynamicPropertySource
import org.springframework.transaction.IllegalTransactionStateException
import org.springframework.transaction.PlatformTransactionManager
import org.springframework.transaction.support.TransactionTemplate
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertTrue

/**
 * Khóa tư vấn quản trị người dùng (UserAdminLock), kiểm tra lại actor sau khi chờ khóa, và rollback giữa JPA và JdbcClient.
 * Chạy bằng smartinv_app thật qua DataSource của ứng dụng.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.MOCK)
class UserAdminLockIT {
    companion object {
        private const val DB = "si_lock"

        @JvmStatic
        @DynamicPropertySource
        fun properties(registry: DynamicPropertyRegistry) {
            val c = SharedCluster.cluster
            c.createDatabase(DB)
            appProperties(c, DB, TestSecrets.jwtSecret()).forEach { (k, v) -> registry.add(k) { v } }
        }
    }

    @Autowired private lateinit var lock: UserAdminLock
    @Autowired private lateinit var audit: AuditService
    @Autowired private lateinit var users: UserRepository
    @Autowired private lateinit var jdbc: JdbcClient
    @Autowired private lateinit var tm: PlatformTransactionManager

    private fun admin() = SharedCluster.cluster.admin(DB)
    private val tx get() = TransactionTemplate(tm)

    private fun addUser(username: String, role: String, active: Boolean = true): Long = admin().use {
        it.exec(
            "INSERT INTO app_users(username, password_hash, full_name, role, is_active) VALUES (?, ?, ?, ?, ?)",
            username, BCryptPasswordEncoder(10).encode("Mat-khau-test-12345"), "Test $username", role, active,
        )
        it.scalarLong("SELECT id FROM app_users WHERE username = ?", username)
    }

    private fun ownerId() = admin().use { it.scalarLong("SELECT id FROM app_users WHERE username = ?", TEST_OWNER_USERNAME) }

    @Test
    fun `acquireAndRequireOwner accepts an active OWNER`() {
        val id = ownerId()
        tx.execute { lock.acquireAndRequireOwner(id) }
    }

    @Test
    fun `acquireAndRequireOwner rejects STAFF and MANAGER with 403 and inactive or missing actors with 401`() {
        val staff = addUser("lock-staff", "STAFF")
        val manager = addUser("lock-manager", "MANAGER")
        val inactive = addUser("lock-inactive", "OWNER", active = false)
        listOf(staff, manager).forEach { id ->
            val ex = assertFailsWith<ApiException> { tx.execute { lock.acquireAndRequireOwner(id) } }
            assertEquals(403, ex.status.value())
        }
        listOf(inactive, 999_999L).forEach { id ->
            val ex = assertFailsWith<ApiException> { tx.execute { lock.acquireAndRequireOwner(id) } }
            assertEquals(401, ex.status.value())
        }
    }

    @Test
    fun `lock and audit require a running transaction`() {
        assertFailsWith<IllegalTransactionStateException> { lock.acquire() }
        assertFailsWith<IllegalTransactionStateException> { audit.record(ownerId(), "X", "USER", ownerId()) }
    }

    @Test
    fun `actor demoted while waiting for the lock is rejected after the lock is acquired`() {
        val actor = addUser("lock-racer", "OWNER")
        val holderHasLock = CountDownLatch(1)
        val releaseHolder = CountDownLatch(1)
        val pool = Executors.newFixedThreadPool(2)
        try {
            // Luồng A giữ khóa, hạ quyền actor trong cùng transaction rồi mới commit
            val holder = pool.submit<Any?> {
                tx.execute {
                    lock.acquire()
                    jdbc.sql("UPDATE app_users SET role = 'STAFF' WHERE id = :id").param("id", actor).update()
                    holderHasLock.countDown()
                    assertTrue(releaseHolder.await(30, TimeUnit.SECONDS))
                    null
                }
            }
            assertTrue(holderHasLock.await(30, TimeUnit.SECONDS))
            // Luồng B: actor (vẫn là OWNER theo snapshot lúc bắt đầu) chờ khóa
            val waiter = pool.submit<Throwable?> {
                try {
                    tx.execute { lock.acquireAndRequireOwner(actor) }
                    null
                } catch (e: Throwable) {
                    e
                }
            }
            waitUntilSomeoneWaitsOnLock()
            releaseHolder.countDown()
            holder.get(30, TimeUnit.SECONDS)
            val result = waiter.get(30, TimeUnit.SECONDS)
            assertTrue(result is ApiException && result.status.value() == 403, "actor đã bị hạ quyền phải bị từ chối, nhận: $result")
        } finally {
            pool.shutdownNow()
        }
    }

    private fun waitUntilSomeoneWaitsOnLock() {
        val deadline = System.currentTimeMillis() + 15_000
        while (System.currentTimeMillis() < deadline) {
            val waiting = admin().use {
                it.scalarLong("SELECT count(*) FROM pg_locks WHERE locktype = 'advisory' AND NOT granted")
            }
            if (waiting > 0) return
            Thread.sleep(50)
        }
        throw AssertionError("Không thấy phiên nào chờ khóa tư vấn")
    }

    @Test
    fun `JPA write is rolled back when a later JdbcClient write fails`() {
        val id = addUser("rb-jpa-first", "STAFF")
        assertFailsWith<Exception> {
            tx.execute {
                val u = users.findById(id).orElseThrow()
                u.fullName = "ĐÃ SỬA BẰNG JPA"
                users.saveAndFlush(u)
                // actor_id không tồn tại: vi phạm khóa ngoại => audit lỗi => cả transaction rollback
                audit.record(987_654_321L, "TEST", "USER", id)
            }
        }
        assertEquals("Test rb-jpa-first", admin().use { it.scalarString("SELECT full_name FROM app_users WHERE id = ?", id) })
    }

    @Test
    fun `JdbcClient write is rolled back when a later JPA write fails`() {
        val owner = ownerId()
        val before = admin().use { it.scalarLong("SELECT count(*) FROM audit_log WHERE action = 'TEST_JDBC_FIRST'") }
        assertFailsWith<DataIntegrityViolationException> {
            tx.execute {
                audit.record(owner, "TEST_JDBC_FIRST", "USER", owner)
                val dup = UserEntity()
                dup.username = TEST_OWNER_USERNAME // trùng UNIQUE(username)
                dup.passwordHash = "x"
                dup.fullName = "trùng"
                dup.role = Role.STAFF.name
                users.saveAndFlush(dup)
            }
        }
        assertEquals(before, admin().use { it.scalarLong("SELECT count(*) FROM audit_log WHERE action = 'TEST_JDBC_FIRST'") })
    }

    @Test
    fun `JPA and JdbcClient writes commit together when nothing fails`() {
        val id = addUser("rb-commit", "STAFF")
        val owner = ownerId()
        tx.execute {
            val u = users.findById(id).orElseThrow()
            u.fullName = "Đã sửa thành công"
            users.saveAndFlush(u)
            audit.record(owner, "TEST_COMMIT", "USER", id)
        }
        admin().use {
            assertEquals(1L, it.scalarLong("SELECT count(*) FROM audit_log WHERE action = 'TEST_COMMIT' AND entity_id = ?", id))
            assertEquals(1L, it.scalarLong("SELECT count(*) FROM app_users WHERE id = ? AND full_name = 'Đã sửa thành công'", id))
        }
    }
}
