package com.smartinventory.auth

import com.smartinventory.config.SecurityConfig
import com.smartinventory.support.SharedCluster
import com.smartinventory.support.TEST_OWNER_PASSWORD
import com.smartinventory.support.TEST_OWNER_USERNAME
import com.smartinventory.support.TestHttp
import com.smartinventory.support.TestSecrets
import com.smartinventory.support.appProperties
import com.smartinventory.support.jsonString
import com.smartinventory.support.scalarLong
import com.smartinventory.support.scalarString
import com.smartinventory.user.OwnerBootstrapRunner
import org.junit.jupiter.api.Test
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.test.context.SpringBootTest
import org.springframework.boot.test.web.server.LocalServerPort
import org.springframework.context.ApplicationContext
import org.springframework.test.context.DynamicPropertyRegistry
import org.springframework.test.context.DynamicPropertySource
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

/**
 * Audit bắt buộc thất bại thì nghiệp vụ rollback (kể cả phần ghi bằng JPA). Cách gây lỗi: quản trị viên tạm thu quyền INSERT
 * trên audit_log của smartinv_app (chỉ trong database riêng `si_auditfail` của test này), gọi API đổi mật khẩu, rồi cấp lại.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class AuditFailureRollbackIT {
    companion object {
        private const val DB = "si_auditfail"

        @JvmStatic
        @DynamicPropertySource
        fun properties(registry: DynamicPropertyRegistry) {
            val c = SharedCluster.cluster
            c.createDatabase(DB)
            appProperties(c, DB, TestSecrets.jwtSecret()).forEach { (k, v) -> registry.add(k) { v } }
        }
    }

    @LocalServerPort
    private var port: Int = 0

    @Autowired
    private lateinit var context: ApplicationContext

    @Test
    fun `password change is rolled back when the audit insert fails`() {
        // Chẩn đoán cho lần chập chờn ở docs/23 mục 8: nếu context khởi động thiếu thành phần thì báo đúng nguyên nhân thay vì 401.
        val scanned = "context thiếu thành phần của ứng dụng (docs/23 mục 8); giữ lại backend/build/test-results trước khi chạy lại"
        assertTrue(context.getBeanNamesForType(SecurityConfig::class.java).isNotEmpty(), "SecurityConfig: $scanned")
        assertTrue(context.getBeanNamesForType(OwnerBootstrapRunner::class.java).isNotEmpty(), "OwnerBootstrapRunner: $scanned")
        assertEquals(
            1L,
            SharedCluster.cluster.admin(DB).use { it.scalarLong("SELECT count(*) FROM app_users WHERE username = ?", TEST_OWNER_USERNAME) },
            "chưa tạo OWNER bootstrap",
        )
        val http = TestHttp(port)
        val token = http.tokenOf(TEST_OWNER_USERNAME, TEST_OWNER_PASSWORD)
        val c = SharedCluster.cluster
        val hashBefore = c.admin(DB).use { it.scalarString("SELECT password_hash FROM app_users WHERE username = ?", TEST_OWNER_USERNAME) }
        c.admin(DB).use { it.createStatement().use { s -> s.execute("REVOKE INSERT ON audit_log FROM smartinv_app") } }
        try {
            val r = http.send("POST", "/api/auth/change-password",
                """{"currentPassword":"$TEST_OWNER_PASSWORD","newPassword":"Mat-khau-moi-98765"}""", token)
            assertEquals(500, r.statusCode())
            assertEquals("INTERNAL_ERROR", jsonString(r.body(), "code"))
            assertFalse(r.body().contains("audit_log") || r.body().contains("permission"), "không lộ chi tiết SQL")
        } finally {
            c.admin(DB).use { it.createStatement().use { s -> s.execute("GRANT INSERT ON audit_log TO smartinv_app") } }
        }
        assertEquals(hashBefore, c.admin(DB).use { it.scalarString("SELECT password_hash FROM app_users WHERE username = ?", TEST_OWNER_USERNAME) })
        assertEquals(0L, c.admin(DB).use { it.scalarLong("SELECT count(*) FROM audit_log WHERE action = 'CHANGE_PASSWORD'") })
        assertEquals(200, http.login(TEST_OWNER_USERNAME, TEST_OWNER_PASSWORD).statusCode(), "mật khẩu cũ vẫn dùng được")
        assertTrue(http.login(TEST_OWNER_USERNAME, "Mat-khau-moi-98765").statusCode() == 401)
    }
}
