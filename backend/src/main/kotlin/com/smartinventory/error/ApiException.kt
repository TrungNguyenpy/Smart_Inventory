package com.smartinventory.error

import org.springframework.http.HttpStatus

/** Một vi phạm validation gắn với một trường của request. */
class FieldViolation(val field: String, val message: String)

/**
 * Lỗi nghiệp vụ do Backend chủ động ném ra; ApiExceptionHandler chuyển thành RFC 9457 với `code` ổn định.
 * Không đưa dữ liệu nhạy cảm (mật khẩu, token) vào [detail].
 */
class ApiException(
    val status: HttpStatus,
    val code: String,
    val title: String,
    val detail: String,
    val violations: List<FieldViolation> = emptyList(),
    val headers: Map<String, String> = emptyMap(),
) : RuntimeException("$code: $title")
