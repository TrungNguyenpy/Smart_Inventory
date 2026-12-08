package com.smartinventory.user

import jakarta.validation.constraints.NotBlank
import jakarta.validation.constraints.Size

/** Request là lớp thường (không phải data class) nên toString mặc định không in mật khẩu. */
class CreateUserRequest {
    @field:NotBlank(message = "không được để trống")
    @field:Size(max = 100, message = "tối đa 100 ký tự")
    var username: String? = null

    @field:NotBlank(message = "không được để trống")
    @field:Size(max = 100, message = "tối đa 100 ký tự")
    var fullName: String? = null

    @field:NotBlank(message = "không được để trống")
    var role: String? = null

    @field:NotBlank(message = "không được để trống")
    @field:Size(max = 200, message = "tối đa 200 ký tự")
    var password: String? = null
}

class UpdateUserRequest {
    @field:NotBlank(message = "không được để trống")
    @field:Size(max = 100, message = "tối đa 100 ký tự")
    var fullName: String? = null
}

class ChangeRoleRequest {
    @field:NotBlank(message = "không được để trống")
    var role: String? = null
}

class ResetPasswordRequest {
    @field:NotBlank(message = "không được để trống")
    @field:Size(max = 200, message = "tối đa 200 ký tự")
    var newPassword: String? = null
}

/** Không có password_hash trong bất kỳ response nào. */
class UserDetail(
    val id: Long,
    val username: String,
    val fullName: String,
    val role: String,
    val active: Boolean,
    val createdAt: String,
)
