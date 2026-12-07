package com.smartinventory.config

import com.smartinventory.error.ProblemSupport
import com.smartinventory.error.RequestIdFilter
import org.slf4j.LoggerFactory
import jakarta.servlet.DispatcherType
import org.springframework.context.annotation.Bean
import org.springframework.context.annotation.Configuration
import org.springframework.security.config.annotation.web.builders.HttpSecurity
import org.springframework.security.config.annotation.web.configuration.EnableWebSecurity
import org.springframework.security.config.http.SessionCreationPolicy
import org.springframework.security.core.userdetails.UserDetailsService
import org.springframework.security.provisioning.InMemoryUserDetailsManager
import org.springframework.security.web.SecurityFilterChain

/**
 * Cấu hình bảo mật tối thiểu của đợt 3.1: chỉ `/actuator/health` công khai, mọi đường khác yêu cầu xác thực.
 * Chưa có cơ chế xác thực nào (JWT thuộc đợt 3.2) nên mọi đường khác hiện trả 401.
 * Không có HTTP Basic, form login, session hay CSRF (API stateless).
 */
@Configuration
@EnableWebSecurity
class SecurityConfig {
    private val log = LoggerFactory.getLogger(SecurityConfig::class.java)

    @Bean
    fun securityFilterChain(http: HttpSecurity): SecurityFilterChain {
        http
            .csrf { it.disable() }
            .sessionManagement { it.sessionCreationPolicy(SessionCreationPolicy.STATELESS) }
            .httpBasic { it.disable() }
            .formLogin { it.disable() }
            .logout { it.disable() }
            .authorizeHttpRequests {
                it.dispatcherTypeMatchers(DispatcherType.ERROR).permitAll()
                it.requestMatchers("/actuator/health", "/actuator/health/**").permitAll()
                it.anyRequest().authenticated()
            }
            .exceptionHandling {
                it.authenticationEntryPoint { request, response, _ ->
                    // requestId nằm trong MDC (RequestIdFilter chạy trước Security) nên dòng log này mang cùng requestId với phản hồi
                    log.info("401 chưa xác thực: {} {}", request.method, request.requestURI)
                    ProblemSupport.write(
                        response, 401, "UNAUTHENTICATED", "Chưa xác thực",
                        "Cần đăng nhập để thực hiện thao tác này.", request.requestURI ?: "/", RequestIdFilter.of(request),
                    )
                }
                it.accessDeniedHandler { request, response, _ ->
                    log.info("403 không đủ quyền: {} {}", request.method, request.requestURI)
                    ProblemSupport.write(
                        response, 403, "FORBIDDEN", "Không đủ quyền",
                        "Bạn không có quyền thực hiện thao tác này.", request.requestURI ?: "/", RequestIdFilter.of(request),
                    )
                }
            }
        return http.build()
    }

    /**
     * Khai báo rõ một UserDetailsService rỗng để Spring Boot không tạo người dùng mặc định "user" với mật khẩu sinh ngẫu nhiên
     * in ra log. Người dùng thật đến từ bảng app_users ở đợt 3.2.
     */
    @Bean
    fun userDetailsService(): UserDetailsService = InMemoryUserDetailsManager()
}
