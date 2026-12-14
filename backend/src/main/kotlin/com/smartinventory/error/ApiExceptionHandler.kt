package com.smartinventory.error

import jakarta.servlet.http.HttpServletRequest
import org.slf4j.LoggerFactory
import org.springframework.http.HttpHeaders
import org.springframework.http.HttpStatus
import org.springframework.http.HttpStatusCode
import org.springframework.http.MediaType
import org.springframework.http.ProblemDetail
import org.springframework.http.ResponseEntity
import org.springframework.security.access.AccessDeniedException
import org.springframework.security.core.AuthenticationException
import org.springframework.web.bind.MethodArgumentNotValidException
import org.springframework.web.bind.annotation.ExceptionHandler
import org.springframework.web.bind.annotation.RestControllerAdvice
import org.springframework.web.context.request.RequestAttributes
import org.springframework.web.context.request.WebRequest
import org.springframework.web.servlet.mvc.method.annotation.ResponseEntityExceptionHandler

/**
 * Định dạng lỗi duy nhất cho mọi endpoint: RFC 9457 (application/problem+json) với thêm thuộc tính `code`.
 * Không trả stack trace, SQL, tên bảng hay giá trị dữ liệu.
 */
@RestControllerAdvice
class ApiExceptionHandler : ResponseEntityExceptionHandler() {
    private val log = LoggerFactory.getLogger(ApiExceptionHandler::class.java)

    @ExceptionHandler(AuthenticationException::class)
    fun handleAuthentication(ex: AuthenticationException, request: HttpServletRequest): ResponseEntity<ProblemDetail> =
        problem(HttpStatus.UNAUTHORIZED, "UNAUTHENTICATED", "Chưa xác thực", "Cần đăng nhập để thực hiện thao tác này.", request)

    @ExceptionHandler(AccessDeniedException::class)
    fun handleAccessDenied(ex: AccessDeniedException, request: HttpServletRequest): ResponseEntity<ProblemDetail> =
        problem(HttpStatus.FORBIDDEN, "FORBIDDEN", "Không đủ quyền", "Bạn không có quyền thực hiện thao tác này.", request)

    @ExceptionHandler(ApiException::class)
    fun handleApi(ex: ApiException, request: HttpServletRequest): ResponseEntity<ProblemDetail> {
        val response = problem(ex.status, ex.code, ex.title, ex.detail, request, ex.violations)
        ex.extras.forEach { (k, v) -> response.body?.setProperty(k, v) }
        if (ex.headers.isEmpty()) return response
        val headers = HttpHeaders()
        ex.headers.forEach { (k, v) -> headers.set(k, v) }
        return ResponseEntity.status(ex.status).headers(headers).contentType(MediaType.APPLICATION_PROBLEM_JSON).body(response.body)
    }

    /** Validation của body (@Valid): 422 VALIDATION_FAILED kèm danh sách `errors` (field, message); không lặp lại giá trị người dùng nhập. */
    override fun handleMethodArgumentNotValid(
        ex: MethodArgumentNotValidException,
        headers: HttpHeaders,
        status: HttpStatusCode,
        request: WebRequest,
    ): ResponseEntity<Any>? {
        val violations = ex.bindingResult.fieldErrors
            .map { FieldViolation(it.field, it.defaultMessage ?: "không hợp lệ") }
            .sortedBy { it.field }
        val pd = ProblemDetail.forStatusAndDetail(HttpStatus.UNPROCESSABLE_CONTENT, "Dữ liệu gửi lên không hợp lệ.")
        pd.title = "Dữ liệu không hợp lệ"
        pd.type = ProblemSupport.typeUri("VALIDATION_FAILED")
        pd.setProperty("code", "VALIDATION_FAILED")
        pd.setProperty("errors", violations.map { mapOf("field" to it.field, "message" to it.message) })
        (request.getAttribute(RequestIdFilter.ATTRIBUTE, RequestAttributes.SCOPE_REQUEST) as? String)
            ?.let { pd.setProperty("requestId", it) }
        return ResponseEntity.status(HttpStatus.UNPROCESSABLE_CONTENT).contentType(MediaType.APPLICATION_PROBLEM_JSON).body(pd)
    }

    @ExceptionHandler(Exception::class)
    fun handleOther(ex: Exception, request: HttpServletRequest): ResponseEntity<ProblemDetail> {
        val mapped = SqlErrorMapper.map(ex)
        if (mapped != null) {
            return problem(mapped.status, mapped.code, mapped.title, mapped.detail, request)
        }
        // Chi tiết chỉ ghi vào log phía server (dòng log mang requestId qua MDC), không trả cho client
        log.error("Lỗi không xử lý được tại {} {}", request.method, request.requestURI, ex)
        return problem(HttpStatus.INTERNAL_SERVER_ERROR, "INTERNAL_ERROR", "Lỗi hệ thống", "Đã xảy ra lỗi. Vui lòng thử lại sau.", request)
    }

    /** Các lỗi MVC chuẩn (400, 404, 405, 415...) do lớp cha tạo ProblemDetail; bổ sung `type` và `code` cho thống nhất. */
    override fun handleExceptionInternal(
        ex: Exception,
        body: Any?,
        headers: HttpHeaders,
        statusCode: HttpStatusCode,
        request: WebRequest,
    ): ResponseEntity<Any>? {
        val response = super.handleExceptionInternal(ex, body, headers, statusCode, request)
        val pd = response?.body as? ProblemDetail
        if (pd != null) {
            val code = codeFor(statusCode.value())
            pd.type = ProblemSupport.typeUri(code)
            pd.setProperty("code", code)
            (request.getAttribute(RequestIdFilter.ATTRIBUTE, RequestAttributes.SCOPE_REQUEST) as? String)
                ?.let { pd.setProperty("requestId", it) }
        }
        return response
    }

    private fun problem(
        status: HttpStatus,
        code: String,
        title: String,
        detail: String,
        request: HttpServletRequest,
        violations: List<FieldViolation> = emptyList(),
    ): ResponseEntity<ProblemDetail> {
        val pd = ProblemDetail.forStatusAndDetail(status, detail)
        pd.title = title
        pd.type = ProblemSupport.typeUri(code)
        pd.instance = java.net.URI.create(safePath(request.requestURI))
        pd.setProperty("code", code)
        if (violations.isNotEmpty()) {
            pd.setProperty("errors", violations.map { mapOf("field" to it.field, "message" to it.message) })
        }
        RequestIdFilter.of(request)?.let { pd.setProperty("requestId", it) }
        return ResponseEntity.status(status).contentType(MediaType.APPLICATION_PROBLEM_JSON).body(pd)
    }

    private fun safePath(path: String?): String = (path ?: "/").replace(" ", "%20").ifEmpty { "/" }

    companion object {
        fun codeFor(status: Int): String = when (status) {
            400 -> "BAD_REQUEST"
            404 -> "NOT_FOUND"
            405 -> "METHOD_NOT_ALLOWED"
            406 -> "NOT_ACCEPTABLE"
            413 -> "FILE_TOO_LARGE"
            422 -> "VALIDATION_FAILED"
            415 -> "UNSUPPORTED_MEDIA_TYPE"
            else -> "HTTP_$status"
        }
    }
}
