package com.smartinventory.user

import com.smartinventory.error.ApiException
import org.springframework.http.HttpStatus
import org.springframework.jdbc.core.simple.JdbcClient
import org.springframework.stereotype.Component
import org.springframework.transaction.annotation.Propagation
import org.springframework.transaction.annotation.Transactional

/**
 * Khóa tư vấn (advisory lock, theo transaction) dùng chung cho MỌI thao tác ghi quản trị người dùng và bootstrap OWNER.
 * Serialize các thao tác này nên "OWNER cuối cùng" và "audit đúng một lần" không phụ thuộc thứ tự khóa dòng.
 *
 * Quy tắc cho đợt 3.2.2: sau khi lấy khóa, nghiệp vụ phải đọc lại actor (đã chờ khóa, quyền có thể đã đổi) bằng
 * [acquireAndRequireOwner] rồi mới đọc/sửa đối tượng và đếm OWNER còn hoạt động. Thứ tự cố định:
 * khóa -> kiểm tra lại actor -> đọc đối tượng -> kiểm tra quy tắc -> ghi -> audit.
 */
@Component
class UserAdminLock(private val jdbc: JdbcClient) {

    /** Chỉ lấy khóa (dùng cho bootstrap, nơi chưa có actor). */
    @Transactional(propagation = Propagation.MANDATORY)
    fun acquire() {
        jdbc.sql("SELECT pg_advisory_xact_lock(:key)").param("key", LOCK_KEY).query { _, _ -> 1 }.list()
    }

    /**
     * Lấy khóa, rồi đọc lại actor từ database. Actor phải còn tồn tại, còn hoạt động và đang là OWNER; nếu không:
     * 401 khi actor không còn hoạt động, 403 khi không còn là OWNER (đã bị hạ quyền trong lúc chờ khóa).
     */
    @Transactional(propagation = Propagation.MANDATORY)
    fun acquireAndRequireOwner(actorId: Long) {
        acquire()
        val row = jdbc.sql("SELECT role, is_active FROM app_users WHERE id = :id")
            .param("id", actorId)
            .query { rs, _ -> Pair(rs.getString("role"), rs.getBoolean("is_active")) }
            .optional()
            .orElse(null)
        if (row == null || !row.second) {
            throw ApiException(HttpStatus.UNAUTHORIZED, "UNAUTHENTICATED", "Chưa xác thực", "Tài khoản không còn hoạt động.")
        }
        if (row.first != Role.OWNER.name) {
            throw ApiException(HttpStatus.FORBIDDEN, "FORBIDDEN", "Không đủ quyền", "Bạn không có quyền thực hiện thao tác này.")
        }
    }

    companion object {
        /** Khóa cố định của ứng dụng cho quản trị người dùng ("SI" + 01). */
        const val LOCK_KEY: Long = 0x5349_0001L
    }
}
