package com.smartinventory.security

import com.smartinventory.user.Role
import org.springframework.jdbc.core.simple.JdbcClient
import org.springframework.stereotype.Component

/**
 * Đọc người dùng từ database cho mỗi request đã xác thực (không tin role trong token).
 * Chỉ đọc các cột cần thiết, không đọc password_hash.
 */
@Component
class CurrentUserReader(private val jdbc: JdbcClient) {

    /** @return người dùng đang hoạt động, hoặc null nếu không tồn tại hoặc đã bị khóa. */
    fun findActive(id: Long): AuthenticatedUser? =
        jdbc.sql("SELECT id, username, full_name, role FROM app_users WHERE id = :id AND is_active")
            .param("id", id)
            .query { rs, _ ->
                AuthenticatedUser(rs.getLong("id"), rs.getString("username"), rs.getString("full_name"), Role.parse(rs.getString("role")))
            }
            .optional()
            .orElse(null)
}
