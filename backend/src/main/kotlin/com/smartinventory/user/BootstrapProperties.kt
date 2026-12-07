package com.smartinventory.user

import org.springframework.boot.context.properties.ConfigurationProperties

/**
 * Cấu hình tạo OWNER đầu tiên (biến môi trường SI_BOOTSTRAP_OWNER_USERNAME / _PASSWORD / _FULL_NAME).
 * Chỉ dùng khi bảng app_users trống. Lớp thường (không phải data class) để toString không in mật khẩu.
 */
@ConfigurationProperties("smartinventory.bootstrap")
class BootstrapProperties(val owner: Owner = Owner()) {
    class Owner(
        val username: String = "",
        val password: String = "",
        val fullName: String = "",
    ) {
        override fun toString(): String = "Owner(configured=${username.isNotBlank()})"
    }

    override fun toString(): String = "BootstrapProperties(owner=$owner)"
}
