package com.smartinventory.error

import jakarta.servlet.FilterChain
import jakarta.servlet.http.HttpServletRequest
import jakarta.servlet.http.HttpServletResponse
import org.slf4j.MDC
import org.springframework.core.Ordered
import org.springframework.core.annotation.Order
import org.springframework.stereotype.Component
import org.springframework.web.filter.OncePerRequestFilter
import java.util.UUID

/**
 * Gán một requestId cho mỗi request, nhất quán trong suốt request:
 * - nhận X-Request-Id từ client nếu đúng định dạng (8-64 ký tự A-Z a-z 0-9 . _ -), ngược lại tự sinh UUID;
 * - đặt vào header phản hồi X-Request-Id, thuộc tính request (để ApiExceptionHandler và tầng Security đưa vào lỗi)
 *   và MDC `requestId` (để mọi dòng log trong request mang cùng giá trị, xem logging.pattern.level).
 * Chạy trước Spring Security (thứ tự cao nhất) để cả lỗi 401/403 cũng có requestId.
 * Định dạng bị giới hạn nên không thể chèn xuống dòng hay ký tự điều khiển vào log (log injection).
 */
@Component
@Order(Ordered.HIGHEST_PRECEDENCE)
class RequestIdFilter : OncePerRequestFilter() {

    override fun doFilterInternal(request: HttpServletRequest, response: HttpServletResponse, filterChain: FilterChain) {
        val id = resolve(request.getHeader(HEADER))
        request.setAttribute(ATTRIBUTE, id)
        response.setHeader(HEADER, id)
        MDC.put(MDC_KEY, id)
        try {
            filterChain.doFilter(request, response)
        } finally {
            MDC.remove(MDC_KEY)
        }
    }

    companion object {
        const val HEADER = "X-Request-Id"
        const val ATTRIBUTE = "com.smartinventory.requestId"
        const val MDC_KEY = "requestId"
        private val VALID = Regex("^[A-Za-z0-9._-]{8,64}$")

        fun resolve(inbound: String?): String =
            if (inbound != null && VALID.matches(inbound)) inbound else UUID.randomUUID().toString()

        fun of(request: HttpServletRequest): String? = request.getAttribute(ATTRIBUTE) as? String
    }
}
