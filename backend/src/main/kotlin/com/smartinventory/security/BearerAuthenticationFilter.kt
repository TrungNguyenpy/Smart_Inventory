package com.smartinventory.security

import com.smartinventory.error.ProblemSupport
import com.smartinventory.error.RequestIdFilter
import jakarta.servlet.FilterChain
import jakarta.servlet.http.HttpServletRequest
import jakarta.servlet.http.HttpServletResponse
import org.slf4j.LoggerFactory
import org.springframework.dao.DataAccessException
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken
import org.springframework.security.core.authority.SimpleGrantedAuthority
import org.springframework.security.core.context.SecurityContextHolder
import org.springframework.web.filter.OncePerRequestFilter

/**
 * Xác thực `Authorization: Bearer <jwt>`. KHÔNG khai báo là bean để Spring Boot không đăng ký thêm vào servlet filter chain;
 * SecurityConfig tạo trực tiếp và đặt trong chuỗi Spring Security.
 *
 * Token hợp lệ thì đọc người dùng từ database; chỉ khi người dùng tồn tại và đang hoạt động mới đặt Authentication.
 * Mọi trường hợp khác để request ở trạng thái chưa xác thực: đường cần xác thực trả 401 qua authenticationEntryPoint.
 */
class BearerAuthenticationFilter(
    private val jwt: JwtService,
    private val users: CurrentUserReader,
) : OncePerRequestFilter() {
    private val log = LoggerFactory.getLogger(BearerAuthenticationFilter::class.java)

    override fun doFilterInternal(request: HttpServletRequest, response: HttpServletResponse, chain: FilterChain) {
        val token = bearerToken(request.getHeader("Authorization"))
        if (token != null) {
            val userId = jwt.verify(token)
            if (userId != null) {
                val user = try {
                    users.findActive(userId)
                } catch (e: DataAccessException) {
                    log.error("Không đọc được người dùng từ database khi xác thực", e)
                    ProblemSupport.write(
                        response, 500, "INTERNAL_ERROR", "Lỗi hệ thống", "Đã xảy ra lỗi. Vui lòng thử lại sau.",
                        request.requestURI ?: "/", RequestIdFilter.of(request),
                    )
                    return
                }
                if (user != null) {
                    val auth = UsernamePasswordAuthenticationToken(user, null, listOf(SimpleGrantedAuthority("ROLE_" + user.role.name)))
                    SecurityContextHolder.getContext().authentication = auth
                } else {
                    log.info("Token hợp lệ nhưng tài khoản không tồn tại hoặc đã bị khóa (userId={})", userId)
                }
            }
        }
        chain.doFilter(request, response)
    }

    companion object {
        private const val PREFIX = "Bearer "

        fun bearerToken(header: String?): String? {
            if (header == null || header.length <= PREFIX.length) return null
            if (!header.regionMatches(0, PREFIX, 0, PREFIX.length, ignoreCase = true)) return null
            return header.substring(PREFIX.length).trim().ifEmpty { null }
        }
    }
}
