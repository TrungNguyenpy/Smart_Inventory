package com.smartinventory.user

import jakarta.persistence.Column
import jakarta.persistence.Entity
import jakarta.persistence.GeneratedValue
import jakarta.persistence.GenerationType
import jakarta.persistence.Id
import jakarta.persistence.Table
import org.hibernate.annotations.DynamicUpdate
import java.time.OffsetDateTime

/**
 * Entity cho bảng `app_users` (smartinv_app có SELECT, INSERT, UPDATE; không có DELETE).
 * - Thuộc tính khai báo trong thân lớp (không trong constructor) để annotation JPA chắc chắn áp lên field.
 * - `@DynamicUpdate`: chỉ UPDATE các cột thực sự đổi.
 * - `id` và `created_at` do database sinh (IDENTITY, DEFAULT now()), không ghi từ ứng dụng.
 * - Không có toString/equals chứa password_hash.
 */
@Entity
@Table(name = "app_users")
@DynamicUpdate
class UserEntity {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    @Column(name = "id", nullable = false, updatable = false)
    var id: Long? = null

    @Column(name = "username", nullable = false)
    var username: String = ""

    @Column(name = "password_hash", nullable = false)
    var passwordHash: String = ""

    @Column(name = "full_name", nullable = false)
    var fullName: String = ""

    @Column(name = "role", nullable = false)
    var role: String = Role.STAFF.name

    @Column(name = "is_active", nullable = false)
    var active: Boolean = true

    @Column(name = "created_at", nullable = false, insertable = false, updatable = false)
    var createdAt: OffsetDateTime? = null

    override fun toString(): String = "UserEntity(id=$id, role=$role, active=$active)"
}
