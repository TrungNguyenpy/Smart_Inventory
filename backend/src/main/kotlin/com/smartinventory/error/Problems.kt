package com.smartinventory.error

import org.springframework.http.HttpStatus

/** Các lỗi nghiệp vụ thường gặp, để code danh mục không lặp lại cách dựng [ApiException]. */
object Problems {
    fun validation(violations: List<FieldViolation>) =
        ApiException(HttpStatus.UNPROCESSABLE_CONTENT, "VALIDATION_FAILED", "Dữ liệu không hợp lệ", "Dữ liệu gửi lên không hợp lệ.", violations)

    fun notFound(what: String) = ApiException(HttpStatus.NOT_FOUND, "NOT_FOUND", "Không tìm thấy", "Không tìm thấy $what.")

    fun conflict(code: String, title: String, detail: String) = ApiException(HttpStatus.CONFLICT, code, title, detail)
}
