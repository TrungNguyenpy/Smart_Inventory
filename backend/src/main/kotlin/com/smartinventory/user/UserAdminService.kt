package com.smartinventory.user

import com.smartinventory.audit.AuditAction
import com.smartinventory.audit.AuditEntity
import com.smartinventory.audit.AuditService
import com.smartinventory.common.PageResponse
import com.smartinventory.error.ApiException
import com.smartinventory.error.FieldViolation
import com.smartinventory.security.AuthenticatedUser
import org.slf4j.LoggerFactory
import org.springframework.http.HttpStatus
import org.springframework.jdbc.core.simple.JdbcClient
import org.springframework.security.crypto.password.PasswordEncoder
import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Transactional
import java.time.OffsetDateTime

/**
 * Quản trị người dùng (chỉ OWNER). Mọi thao tác GHI đi theo thứ tự cố định của [UserAdminLock]:
 * khóa tư vấn -> đọc lại actor (còn là OWNER đang hoạt động) -> đọc đối tượng -> kiểm tra quy tắc -> ghi -> audit.
 * - Không bao giờ để hệ thống không còn OWNER hoạt động: hạ quyền hoặc khóa OWNER hoạt động cuối cùng bị từ chối (409 LAST_OWNER).
 * - Thao tác lặp lại (khóa tài khoản đã khóa, mở lại tài khoản đang hoạt động, đặt cùng vai trò hoặc cùng tên) là no-op:
 *   trả về trạng thái hiện tại và KHÔNG ghi audit lần hai.
 * - Không có xóa người dùng (smartinv_app không có DELETE); khóa tài khoản là cách vô hiệu.
 * - Không ghi mật khẩu, hash hay token vào log hoặc audit.
 */
@Service
class UserAdminService(
    private val lock: UserAdminLock,
    private val users: UserRepository,
    private val jdbc: JdbcClient,
    private val encoder: PasswordEncoder,
    private val audit: AuditService,
) {
    private val log = LoggerFactory.getLogger(UserAdminService::class.java)

    // ---------------------------------------------------------------- đọc (không cần khóa)

    @Transactional(readOnly = true)
    fun list(q: String?, role: String?, active: Boolean?, page: Int, size: Int): PageResponse<UserDetail> {
        val violations = ArrayList<FieldViolation>()
        if (page < 0) violations.add(FieldViolation("page", "phải >= 0"))
        if (size < 1 || size > MAX_PAGE_SIZE) violations.add(FieldViolation("size", "phải từ 1 đến $MAX_PAGE_SIZE"))
        if (role != null && !Role.isValid(role)) violations.add(FieldViolation("role", "phải là OWNER, MANAGER hoặc STAFF"))
        if (violations.isNotEmpty()) throw validation(violations)

        val where = ArrayList<String>()
        val params = LinkedHashMap<String, Any>()
        val needle = q?.trim().orEmpty()
        if (needle.isNotEmpty()) {
            where.add("(lower(username) LIKE :q ESCAPE '\\' OR lower(full_name) LIKE :q ESCAPE '\\')")
            params["q"] = "%" + escapeLike(needle.lowercase()) + "%"
        }
        if (role != null) {
            where.add("role = :role")
            params["role"] = role
        }
        if (active != null) {
            where.add("is_active = :active")
            params["active"] = active
        }
        val clause = if (where.isEmpty()) "" else " WHERE " + where.joinToString(" AND ")

        val total = bind(jdbc.sql("SELECT count(*) FROM app_users$clause"), params).query { rs, _ -> rs.getLong(1) }.single()
        val items = bind(
            jdbc.sql("$SELECT_USER$clause ORDER BY username, id LIMIT :limit OFFSET :offset"),
            params + mapOf("limit" to size, "offset" to page.toLong() * size),
        ).query { rs, _ -> mapRow(rs) }.list()
        return PageResponse(items, page, size, total)
    }

    @Transactional(readOnly = true)
    fun get(id: Long): UserDetail = find(id) ?: throw notFound()

    // ---------------------------------------------------------------- ghi

    @Transactional
    fun create(actor: AuthenticatedUser, req: CreateUserRequest): UserDetail {
        val username = UsernamePolicy.normalize(req.username.orEmpty())
        val fullName = req.fullName.orEmpty().trim()
        val role = req.role.orEmpty()
        val password = req.password.orEmpty()
        val violations = ArrayList<FieldViolation>()
        if (!UsernamePolicy.isValid(username)) {
            violations.add(FieldViolation("username", "3-50 ký tự a-z, 0-9, '.', '_', '-', bắt đầu bằng chữ hoặc số"))
        }
        if (fullName.isEmpty() || fullName.length > 100) violations.add(FieldViolation("fullName", "từ 1 đến 100 ký tự"))
        if (!Role.isValid(role)) violations.add(FieldViolation("role", "phải là OWNER, MANAGER hoặc STAFF"))
        violations.addAll(PasswordPolicy.violations("password", password, username))
        if (violations.isNotEmpty()) throw validation(violations)

        lock.acquireAndRequireOwner(actor.id)
        if (users.findByUsername(username) != null) {
            throw ApiException(HttpStatus.CONFLICT, "USERNAME_TAKEN", "Tên đăng nhập đã tồn tại", "Tên đăng nhập này đã được sử dụng.")
        }
        val entity = UserEntity()
        entity.username = username
        entity.passwordHash = encoder.encode(password)!!
        entity.fullName = fullName
        entity.role = role
        entity.active = true
        val id = users.saveAndFlush(entity).id!!
        audit.record(actor.id, AuditAction.CREATE, AuditEntity.USER, id, mapOf("username" to username, "role" to role))
        log.info("Tạo người dùng (userId={}, actorId={})", id, actor.id)
        return get(id)
    }

    @Transactional
    fun updateFullName(actor: AuthenticatedUser, id: Long, req: UpdateUserRequest): UserDetail {
        val fullName = req.fullName.orEmpty().trim()
        if (fullName.isEmpty() || fullName.length > 100) throw validation(listOf(FieldViolation("fullName", "từ 1 đến 100 ký tự")))

        lock.acquireAndRequireOwner(actor.id)
        val target = users.findById(id).orElseThrow { notFound() }
        if (target.fullName != fullName) {
            val before = target.fullName
            target.fullName = fullName
            users.saveAndFlush(target)
            audit.record(actor.id, AuditAction.UPDATE, AuditEntity.USER, id, mapOf("field" to "fullName", "from" to before, "to" to fullName))
        }
        return get(id)
    }

    @Transactional
    fun changeRole(actor: AuthenticatedUser, id: Long, req: ChangeRoleRequest): UserDetail {
        val newRole = req.role.orEmpty()
        if (!Role.isValid(newRole)) throw validation(listOf(FieldViolation("role", "phải là OWNER, MANAGER hoặc STAFF")))

        lock.acquireAndRequireOwner(actor.id)
        val target = users.findById(id).orElseThrow { notFound() }
        if (target.role != newRole) {
            if (target.role == Role.OWNER.name && target.active) requireAnotherActiveOwner(id)
            val before = target.role
            target.role = newRole
            users.saveAndFlush(target)
            audit.record(actor.id, AuditAction.CHANGE_ROLE, AuditEntity.USER, id, mapOf("from" to before, "to" to newRole))
            log.info("Đổi vai trò (userId={}, actorId={})", id, actor.id)
        }
        return get(id)
    }

    @Transactional
    fun deactivate(actor: AuthenticatedUser, id: Long): UserDetail {
        lock.acquireAndRequireOwner(actor.id)
        val target = users.findById(id).orElseThrow { notFound() }
        if (target.active) {
            if (target.role == Role.OWNER.name) requireAnotherActiveOwner(id)
            target.active = false
            users.saveAndFlush(target)
            audit.record(actor.id, AuditAction.DEACTIVATE, AuditEntity.USER, id)
            log.info("Khóa tài khoản (userId={}, actorId={})", id, actor.id)
        }
        return get(id)
    }

    @Transactional
    fun activate(actor: AuthenticatedUser, id: Long): UserDetail {
        lock.acquireAndRequireOwner(actor.id)
        val target = users.findById(id).orElseThrow { notFound() }
        if (!target.active) {
            target.active = true
            users.saveAndFlush(target)
            audit.record(actor.id, AuditAction.ACTIVATE, AuditEntity.USER, id)
            log.info("Mở lại tài khoản (userId={}, actorId={})", id, actor.id)
        }
        return get(id)
    }

    /** OWNER đặt lại mật khẩu cho người khác. Tự đổi mật khẩu của mình phải dùng POST /api/auth/change-password (cần mật khẩu hiện tại). */
    @Transactional
    fun resetPassword(actor: AuthenticatedUser, id: Long, req: ResetPasswordRequest) {
        val newPassword = req.newPassword.orEmpty()

        lock.acquireAndRequireOwner(actor.id)
        val target = users.findById(id).orElseThrow { notFound() }
        if (target.id == actor.id) {
            throw ApiException(
                HttpStatus.UNPROCESSABLE_CONTENT, "SELF_RESET_NOT_ALLOWED", "Không đặt lại mật khẩu của chính mình",
                "Dùng /api/auth/change-password để tự đổi mật khẩu.",
            )
        }
        val violations = PasswordPolicy.violations("newPassword", newPassword, target.username)
        if (violations.isNotEmpty()) throw validation(violations)

        target.passwordHash = encoder.encode(newPassword)!!
        users.saveAndFlush(target)
        audit.record(actor.id, AuditAction.RESET_PASSWORD, AuditEntity.USER, id)
        log.info("Đặt lại mật khẩu (userId={}, actorId={})", id, actor.id)
    }

    // ---------------------------------------------------------------- nội bộ

    /** Gọi sau khi đã giữ khóa: phải còn ít nhất một OWNER hoạt động khác [excludeId]. */
    private fun requireAnotherActiveOwner(excludeId: Long) {
        val others = jdbc.sql("SELECT count(*) FROM app_users WHERE role = 'OWNER' AND is_active AND id <> :id")
            .param("id", excludeId).query { rs, _ -> rs.getLong(1) }.single()
        if (others < 1) {
            throw ApiException(
                HttpStatus.CONFLICT, "LAST_OWNER", "Không thể bỏ OWNER cuối cùng",
                "Hệ thống phải còn ít nhất một OWNER đang hoạt động. Tạo hoặc nâng một OWNER khác trước.",
            )
        }
    }

    private fun find(id: Long): UserDetail? =
        jdbc.sql("$SELECT_USER WHERE id = :id").param("id", id).query { rs, _ -> mapRow(rs) }.optional().orElse(null)

    private fun mapRow(rs: java.sql.ResultSet) = UserDetail(
        id = rs.getLong("id"),
        username = rs.getString("username"),
        fullName = rs.getString("full_name"),
        role = rs.getString("role"),
        active = rs.getBoolean("is_active"),
        createdAt = rs.getObject("created_at", OffsetDateTime::class.java).toString(),
    )

    private fun bind(spec: JdbcClient.StatementSpec, params: Map<String, Any>): JdbcClient.StatementSpec {
        var s = spec
        params.forEach { (k, v) -> s = s.param(k, v) }
        return s
    }

    private fun notFound() = ApiException(HttpStatus.NOT_FOUND, "NOT_FOUND", "Không tìm thấy", "Không tìm thấy người dùng.")

    private fun validation(v: List<FieldViolation>) =
        ApiException(HttpStatus.UNPROCESSABLE_CONTENT, "VALIDATION_FAILED", "Dữ liệu không hợp lệ", "Dữ liệu gửi lên không hợp lệ.", v)

    companion object {
        const val MAX_PAGE_SIZE = 100
        private const val SELECT_USER = "SELECT id, username, full_name, role, is_active, created_at FROM app_users"

        /** Thoát ký tự đặc biệt của LIKE (ESCAPE '\') để tìm kiếm là chuỗi con theo nghĩa đen. */
        fun escapeLike(s: String): String = s.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
    }
}
