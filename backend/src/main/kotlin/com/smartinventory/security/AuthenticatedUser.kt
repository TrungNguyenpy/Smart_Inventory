package com.smartinventory.security

import com.smartinventory.user.Role

/** Người dùng đã xác thực của request hiện tại. Mọi trường được đọc từ database trong chính request này. */
class AuthenticatedUser(
    val id: Long,
    val username: String,
    val fullName: String,
    val role: Role,
) {
    override fun toString(): String = "AuthenticatedUser(id=$id, role=$role)"
}
