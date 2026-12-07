package com.smartinventory.config

import org.springframework.beans.factory.annotation.Value
import org.springframework.context.annotation.Bean
import org.springframework.context.annotation.Configuration
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder
import org.springframework.security.crypto.password.PasswordEncoder
import java.time.Clock

@Configuration
class AppConfig {
    /** Đồng hồ duy nhất của ứng dụng (UTC) để test thay được bằng đồng hồ cố định. */
    @Bean
    fun clock(): Clock = Clock.systemUTC()

    /** BCrypt. Mặc định strength 12; chỉ cho phép 10-14 (test có thể hạ xuống 10 cho nhanh). */
    @Bean
    fun passwordEncoder(@Value("\${smartinventory.security.bcrypt-strength:12}") strength: Int): PasswordEncoder {
        check(strength in 10..14) { "smartinventory.security.bcrypt-strength phải từ 10 đến 14." }
        return BCryptPasswordEncoder(strength)
    }
}
