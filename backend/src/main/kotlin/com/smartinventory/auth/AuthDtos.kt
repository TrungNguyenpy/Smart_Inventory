package com.smartinventory.auth

import jakarta.validation.constraints.NotBlank
import jakarta.validation.constraints.Size

/** Request: lớp thường (không phải data class) nên toString mặc định không in mật khẩu. */
class LoginRequest {
    @field:NotBlank(message = "không được để trống")
    @field:Size(max = 100, message = "tối đa 100 ký tự")
    var username: String? = null

    @field:NotBlank(message = "không được để trống")
    @field:Size(max = 200, message = "tối đa 200 ký tự")
    var password: String? = null
}

class ChangePasswordRequest {
    @field:NotBlank(message = "không được để trống")
    @field:Size(max = 200, message = "tối đa 200 ký tự")
    var currentPassword: String? = null

    @field:NotBlank(message = "không được để trống")
    @field:Size(max = 200, message = "tối đa 200 ký tự")
    var newPassword: String? = null
}

/** Không có password_hash trong bất kỳ response nào. */
class UserSummary(val id: Long, val username: String, val fullName: String, val role: String)

class LoginResponse(val accessToken: String, val tokenType: String, val expiresAt: String, val user: UserSummary)
