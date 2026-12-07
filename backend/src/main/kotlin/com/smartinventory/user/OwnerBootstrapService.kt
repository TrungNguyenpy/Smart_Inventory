package com.smartinventory.user

import com.smartinventory.audit.AuditAction
import com.smartinventory.audit.AuditEntity
import com.smartinventory.audit.AuditService
import org.springframework.jdbc.core.simple.JdbcClient
import org.springframework.security.crypto.password.PasswordEncoder
import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Transactional

/**
 * Tạo OWNER đầu tiên khi (và chỉ khi) bảng app_users trống. Toàn bộ trong một transaction:
 * khóa tư vấn dùng chung với quản trị người dùng -> đếm mọi dòng app_users (kể cả bị khóa) -> tạo OWNER -> ghi audit.
 * Hai instance khởi động đồng thời: instance sau chờ khóa, thấy bảng đã có dữ liệu và bỏ qua. UNIQUE(username) là chốt chặn cuối.
 * Không bao giờ đổi mật khẩu của người dùng đã tồn tại. Không ghi mật khẩu vào log hay audit.
 */
@Service
class OwnerBootstrapService(
    private val lock: UserAdminLock,
    private val users: UserRepository,
    private val jdbc: JdbcClient,
    private val encoder: PasswordEncoder,
    private val audit: AuditService,
) {
    enum class Result { CREATED, SKIPPED_USERS_EXIST }

    /** @throws IllegalStateException khi bảng trống nhưng cấu hình bootstrap thiếu hoặc không hợp lệ (ứng dụng dừng khởi động). */
    @Transactional
    fun bootstrapIfEmpty(owner: BootstrapProperties.Owner): Result {
        lock.acquire()
        val count = jdbc.sql("SELECT count(*) FROM app_users").query { rs, _ -> rs.getLong(1) }.single()
        if (count > 0) return Result.SKIPPED_USERS_EXIST

        val problems = validate(owner)
        check(problems.isEmpty()) {
            "Cơ sở dữ liệu chưa có người dùng nào nhưng cấu hình tạo OWNER đầu tiên không hợp lệ: " + problems.joinToString("; ") +
                ". Đặt các biến môi trường SI_BOOTSTRAP_OWNER_USERNAME, SI_BOOTSTRAP_OWNER_PASSWORD, SI_BOOTSTRAP_OWNER_FULL_NAME rồi khởi động lại."
        }

        val username = UsernamePolicy.normalize(owner.username)
        val entity = UserEntity()
        entity.username = username
        entity.passwordHash = encoder.encode(owner.password)!!
        entity.fullName = owner.fullName.trim()
        entity.role = Role.OWNER.name
        entity.active = true
        val saved = users.saveAndFlush(entity)
        val id = saved.id!!
        audit.record(id, AuditAction.BOOTSTRAP, AuditEntity.USER, id, mapOf("username" to username, "role" to Role.OWNER.name))
        return Result.CREATED
    }

    companion object {
        /** Thông báo nêu tên biến môi trường, không bao giờ chứa giá trị. */
        fun validate(owner: BootstrapProperties.Owner): List<String> {
            val out = ArrayList<String>()
            val username = UsernamePolicy.normalize(owner.username)
            if (owner.username.isBlank()) out.add("thiếu SI_BOOTSTRAP_OWNER_USERNAME")
            else if (!UsernamePolicy.isValid(username)) out.add("SI_BOOTSTRAP_OWNER_USERNAME không hợp lệ (3-50 ký tự a-z, 0-9, '.', '_', '-', bắt đầu bằng chữ hoặc số)")
            if (owner.password.isEmpty()) out.add("thiếu SI_BOOTSTRAP_OWNER_PASSWORD")
            else PasswordPolicy.violations("password", owner.password, username).forEach { out.add("SI_BOOTSTRAP_OWNER_PASSWORD ${it.message}") }
            if (owner.fullName.isBlank()) out.add("thiếu SI_BOOTSTRAP_OWNER_FULL_NAME")
            else if (owner.fullName.trim().length > 100) out.add("SI_BOOTSTRAP_OWNER_FULL_NAME tối đa 100 ký tự")
            return out
        }
    }
}
