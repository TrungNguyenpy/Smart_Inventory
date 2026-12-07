package com.smartinventory.security

import org.springframework.boot.context.properties.ConfigurationProperties
import java.time.Duration

/**
 * Cấu hình JWT. Không có secret mặc định: `secret` rỗng thì JwtService từ chối khởi động.
 * Đây là lớp thường (không phải data class) để toString không bao giờ in secret.
 */
@ConfigurationProperties("smartinventory.security.jwt")
class JwtProperties(
    /** Base64 của khóa ngẫu nhiên, tối thiểu 32 byte (256 bit). Biến môi trường SI_JWT_SECRET. */
    val secret: String = "",
    val issuer: String = "smart-inventory",
    /** Thời hạn access token. Quyết định đã duyệt: 8 giờ. Chỉ chấp nhận từ 1 phút đến 8 giờ. */
    val ttl: Duration = Duration.ofHours(8),
) {
    override fun toString(): String = "JwtProperties(issuer=$issuer, ttl=$ttl)"
}

/** Giới hạn đăng nhập thất bại (đã duyệt: 5 lần / 15 phút theo (username, IP), khóa 15 phút; trần theo IP 30 lần). */
@ConfigurationProperties("smartinventory.security.login-throttle")
class LoginThrottleProperties(
    val maxFailures: Int = 5,
    val ipMaxFailures: Int = 30,
    val window: Duration = Duration.ofMinutes(15),
    val lockDuration: Duration = Duration.ofMinutes(15),
    val maxEntries: Int = 10_000,
)
