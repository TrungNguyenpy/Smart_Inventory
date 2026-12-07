package com.smartinventory.auth

import com.smartinventory.security.AuthenticatedUser
import jakarta.servlet.http.HttpServletRequest
import jakarta.validation.Valid
import org.springframework.http.HttpStatus
import org.springframework.security.core.Authentication
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.PostMapping
import org.springframework.web.bind.annotation.RequestBody
import org.springframework.web.bind.annotation.RequestMapping
import org.springframework.web.bind.annotation.ResponseStatus
import org.springframework.web.bind.annotation.RestController

/**
 * Authentication API. Quyền: login công khai (SecurityConfig); /me và /change-password cho mọi vai trò đã đăng nhập.
 * Actor luôn là người dùng đã xác thực (đọc từ database trong request), không bao giờ lấy từ body.
 */
@RestController
@RequestMapping("/api/auth")
class AuthController(private val auth: AuthService) {

    @PostMapping("/login")
    fun login(@Valid @RequestBody body: LoginRequest, request: HttpServletRequest): LoginResponse =
        auth.login(body.username!!, body.password!!, request.remoteAddr ?: "unknown")

    @GetMapping("/me")
    fun me(authentication: Authentication): UserSummary {
        val u = authentication.principal as AuthenticatedUser
        return UserSummary(u.id, u.username, u.fullName, u.role.name)
    }

    @PostMapping("/change-password")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    fun changePassword(@Valid @RequestBody body: ChangePasswordRequest, authentication: Authentication, request: HttpServletRequest) {
        auth.changePassword(authentication.principal as AuthenticatedUser, request.remoteAddr ?: "unknown", body.currentPassword!!, body.newPassword!!)
    }
}
