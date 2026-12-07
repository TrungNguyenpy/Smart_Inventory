package com.smartinventory.auth

import com.smartinventory.audit.AuditAction
import com.smartinventory.audit.AuditEntity
import com.smartinventory.audit.AuditService
import com.smartinventory.error.ApiException
import com.smartinventory.error.FieldViolation
import com.smartinventory.security.AuthenticatedUser
import com.smartinventory.security.JwtService
import com.smartinventory.security.LoginThrottle
import com.smartinventory.user.PasswordPolicy
import com.smartinventory.user.UserRepository
import com.smartinventory.user.UsernamePolicy
import org.slf4j.LoggerFactory
import org.springframework.http.HttpStatus
import org.springframework.security.crypto.password.PasswordEncoder
import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Transactional
import java.time.Duration

/**
 * Đăng nhập và tự đổi mật khẩu.
 * - Sai mật khẩu, không có user và user bị khóa đều trả cùng một 401 INVALID_CREDENTIALS; luôn chạy một lần BCrypt (hash giả khi
 *   không có user) để thời gian phản hồi không lộ tài khoản có tồn tại hay không.
 * - Giới hạn đăng nhập thất bại theo (username, IP) và theo IP (LoginThrottle). Đổi mật khẩu dùng chung bộ đếm này để
 *   kẻ giữ token bị đánh cắp không dò được mật khẩu hiện tại.
 * - Không ghi mật khẩu, hash hay token vào log hay audit. Username không đăng nhập được không bị ghi log.
 * - Đổi mật khẩu KHÔNG vô hiệu các token đã cấp (giới hạn đã biết, tối đa 8 giờ); khi nghi lộ token hãy khóa tài khoản.
 */
@Service
class AuthService(
    private val users: UserRepository,
    private val encoder: PasswordEncoder,
    private val jwt: JwtService,
    private val throttle: LoginThrottle,
    private val audit: AuditService,
) {
    private val log = LoggerFactory.getLogger(AuthService::class.java)
    private val dummyHash: String = encoder.encode("khong-phai-mat-khau-that-chi-de-can-bang-thoi-gian")!!

    fun login(rawUsername: String, password: String, ip: String): LoginResponse {
        val username = UsernamePolicy.normalize(rawUsername)
        throttle.blockedFor(username, ip)?.let { throw throttled(it) }

        val user = users.findByUsername(username)
        val matches = passwordMatches(password, user?.passwordHash ?: dummyHash)
        if (user == null || !user.active || !matches) {
            throttle.recordFailure(username, ip)
            log.info("Đăng nhập thất bại")
            throw ApiException(HttpStatus.UNAUTHORIZED, "INVALID_CREDENTIALS", "Đăng nhập thất bại", "Sai tên đăng nhập hoặc mật khẩu, hoặc tài khoản bị khóa.")
        }
        throttle.recordSuccess(username, ip)
        val id = user.id!!
        val token = jwt.issue(id)
        log.info("Đăng nhập thành công (userId={})", id)
        return LoginResponse(token.token, "Bearer", token.expiresAt.toString(), UserSummary(id, user.username, user.fullName, user.role))
    }

    @Transactional
    fun changePassword(actor: AuthenticatedUser, ip: String, currentPassword: String, newPassword: String) {
        throttle.blockedFor(actor.username, ip)?.let { throw throttled(it) }

        val violations = ArrayList<FieldViolation>(PasswordPolicy.violations("newPassword", newPassword, actor.username))
        if (violations.isNotEmpty()) throw validation(violations)

        val entity = users.findById(actor.id).orElseThrow {
            ApiException(HttpStatus.UNAUTHORIZED, "UNAUTHENTICATED", "Chưa xác thực", "Tài khoản không còn tồn tại.")
        }
        if (!passwordMatches(currentPassword, entity.passwordHash)) {
            throttle.recordFailure(actor.username, ip)
            throw ApiException(HttpStatus.UNPROCESSABLE_CONTENT, "INVALID_CURRENT_PASSWORD", "Mật khẩu hiện tại không đúng", "Mật khẩu hiện tại không đúng.")
        }
        if (passwordMatches(newPassword, entity.passwordHash)) {
            throw validation(listOf(FieldViolation("newPassword", "phải khác mật khẩu hiện tại")))
        }
        throttle.recordSuccess(actor.username, ip)
        entity.passwordHash = encoder.encode(newPassword)!!
        users.saveAndFlush(entity)
        audit.record(actor.id, AuditAction.CHANGE_PASSWORD, AuditEntity.USER, actor.id)
        log.info("Người dùng đã đổi mật khẩu (userId={})", actor.id)
    }

    /** BCrypt chỉ dùng 72 byte đầu, nên mật khẩu dài hơn không bao giờ khớp (và không được đưa vào encoder). */
    private fun passwordMatches(raw: String, hash: String): Boolean =
        if (PasswordPolicy.byteLength(raw) > PasswordPolicy.MAX_BYTES) {
            encoder.matches("x", hash)
            false
        } else {
            encoder.matches(raw, hash)
        }

    private fun validation(v: List<FieldViolation>) =
        ApiException(HttpStatus.UNPROCESSABLE_CONTENT, "VALIDATION_FAILED", "Dữ liệu không hợp lệ", "Dữ liệu gửi lên không hợp lệ.", v)

    private fun throttled(remaining: Duration): ApiException {
        val seconds = maxOf(1L, (remaining.toMillis() + 999) / 1000)
        return ApiException(
            HttpStatus.TOO_MANY_REQUESTS, "LOGIN_THROTTLED", "Thử quá nhiều lần",
            "Đã thử quá nhiều lần. Vui lòng thử lại sau $seconds giây.",
            headers = mapOf("Retry-After" to seconds.toString()),
        )
    }
}
