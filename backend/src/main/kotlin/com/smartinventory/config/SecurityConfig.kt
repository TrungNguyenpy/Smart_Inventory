package com.smartinventory.config

import com.smartinventory.error.ProblemSupport
import com.smartinventory.error.RequestIdFilter
import com.smartinventory.security.BearerAuthenticationFilter
import com.smartinventory.security.CurrentUserReader
import com.smartinventory.security.JwtService
import org.slf4j.LoggerFactory
import jakarta.servlet.DispatcherType
import org.springframework.context.annotation.Bean
import org.springframework.context.annotation.Configuration
import org.springframework.http.HttpMethod
import org.springframework.security.config.annotation.web.builders.HttpSecurity
import org.springframework.security.config.annotation.web.configuration.EnableWebSecurity
import org.springframework.security.config.http.SessionCreationPolicy
import org.springframework.security.core.userdetails.UserDetailsService
import org.springframework.security.provisioning.InMemoryUserDetailsManager
import org.springframework.security.web.SecurityFilterChain
import org.springframework.security.web.authentication.UsernamePasswordAuthenticationFilter

/**
 * Cấu hình bảo mật (đợt 3.2.1): công khai chỉ `/actuator/health` và `POST /api/auth/login`; mọi đường khác yêu cầu xác thực.
 * Xác thực bằng JWT Bearer (BearerAuthenticationFilter, đọc người dùng và role từ database mỗi request).
 * Không có HTTP Basic, form login, session hay CSRF (API stateless).
 * Phân quyền theo vai trò (3.2.2): các đường dưới `/api/users` chỉ OWNER. Danh mục (3.2.3): đọc cho mọi vai trò, ghi cho OWNER và MANAGER.
 */
@Configuration
@EnableWebSecurity
class SecurityConfig {
    private val log = LoggerFactory.getLogger(SecurityConfig::class.java)

    @Bean
    fun securityFilterChain(http: HttpSecurity, jwtService: JwtService, currentUsers: CurrentUserReader): SecurityFilterChain {
        http
            .csrf { it.disable() }
            .sessionManagement { it.sessionCreationPolicy(SessionCreationPolicy.STATELESS) }
            .httpBasic { it.disable() }
            .formLogin { it.disable() }
            .logout { it.disable() }
            .authorizeHttpRequests {
                it.dispatcherTypeMatchers(DispatcherType.ERROR).permitAll()
                it.requestMatchers("/actuator/health", "/actuator/health/**").permitAll()
                it.requestMatchers(HttpMethod.POST, "/api/auth/login").permitAll()
                // Ma trận quyền (docs/01 mục 2): quản lý người dùng và vai trò chỉ OWNER. Role đọc từ database mỗi request.
                it.requestMatchers("/api/users", "/api/users/**").hasRole("OWNER")
                // Danh mục (docs/01 mục 2, D5): mọi vai trò đã đăng nhập được ĐỌC; chỉ OWNER và MANAGER được tạo, sửa, vô hiệu NCC, SKU, đơn vị.
                // Địa điểm chỉ đọc (smartinv_app không có quyền ghi `locations`).
                it.requestMatchers(HttpMethod.GET, "/api/locations", "/api/locations/**", "/api/suppliers", "/api/suppliers/**", "/api/skus", "/api/skus/**").authenticated()
                it.requestMatchers("/api/suppliers", "/api/suppliers/**", "/api/skus", "/api/skus/**").hasAnyRole("OWNER", "MANAGER")
                // Kho (3.3.1): tồn đầu kỳ chỉ OWNER và MANAGER (DB V2 cũng kiểm). Nhập kho và xem phiếu: mọi vai trò đã đăng nhập.
                it.requestMatchers("/api/openings", "/api/openings/**").hasAnyRole("OWNER", "MANAGER")
                // Đảo phiếu (3.4.1): lập và duyệt yêu cầu chỉ OWNER, MANAGER (DB V2 cũng kiểm khi duyệt). Hủy DRAFT
                // (`/api/documents/{id}/cancel`) cho mọi vai trò đã đăng nhập; service kiểm người tạo hoặc MANAGER trở lên.
                it.requestMatchers("/api/reversals", "/api/reversals/**").hasAnyRole("OWNER", "MANAGER")
                // Kiểm kê (3.4.2): tạo đợt chỉ OWNER, MANAGER; ghi số đếm và xem: mọi vai trò đã đăng nhập (service kiểm lại quyền sau khi chờ khóa).
                it.requestMatchers(HttpMethod.POST, "/api/stocktakes").hasAnyRole("OWNER", "MANAGER")
                it.requestMatchers(HttpMethod.POST, "/api/stocktakes/*/approve").hasAnyRole("OWNER", "MANAGER")
                it.requestMatchers("/api/replenishment/**").hasAnyRole("OWNER", "MANAGER")
                // Đơn đã đặt (3.5.3a): xem cho mọi vai trò; tạo, dời ngày, đóng chỉ OWNER, MANAGER.
                it.requestMatchers(HttpMethod.POST, "/api/expected-orders", "/api/expected-orders/**").hasAnyRole("OWNER", "MANAGER")
                // Nhật ký thao tác (3.5.4a): chỉ OWNER, MANAGER (BA mục 2).
                it.requestMatchers("/api/audit-logs", "/api/audit-logs/**").hasAnyRole("OWNER", "MANAGER")
                // Import CSV (3.5.4b): danh mục và tồn đầu, kể cả xem trước, chỉ OWNER, MANAGER.
                it.requestMatchers("/api/imports", "/api/imports/**").hasAnyRole("OWNER", "MANAGER")
                it.anyRequest().authenticated()
            }
            .addFilterBefore(BearerAuthenticationFilter(jwtService, currentUsers), UsernamePasswordAuthenticationFilter::class.java)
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
     * in ra log. Xác thực thật dùng JWT + bảng app_users qua BearerAuthenticationFilter, không qua UserDetailsService.
     */
    @Bean
    fun userDetailsService(): UserDetailsService = InMemoryUserDetailsManager()
}
