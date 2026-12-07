package com.smartinventory.error

import jakarta.servlet.http.HttpServletResponse
import java.net.URI

/** Định danh loại lỗi (RFC 9457 `type`) và mã lỗi ổn định cho client. */
object ProblemSupport {
    const val TYPE_PREFIX = "urn:smartinventory:problem:"

    fun typeUri(code: String): URI = URI.create(TYPE_PREFIX + code.lowercase().replace('_', '-'))

    /**
     * Ghi một phản hồi application/problem+json trực tiếp (dùng cho tầng Spring Security, nơi @RestControllerAdvice
     * không chạy). Cùng cấu trúc với ProblemDetail do ApiExceptionHandler trả: type, title, status, detail, instance, code, requestId.
     */
    fun write(
        response: HttpServletResponse,
        status: Int,
        code: String,
        title: String,
        detail: String,
        instance: String,
        requestId: String? = null,
    ) {
        response.status = status
        response.contentType = "application/problem+json"
        response.characterEncoding = "UTF-8"
        response.writer.write(
            "{\"type\":\"${escape(typeUri(code).toString())}\"," +
                "\"title\":\"${escape(title)}\"," +
                "\"status\":$status," +
                "\"detail\":\"${escape(detail)}\"," +
                "\"instance\":\"${escape(instance)}\"," +
                "\"code\":\"${escape(code)}\"" +
                (if (requestId != null) ",\"requestId\":\"${escape(requestId)}\"" else "") +
                "}",
        )
    }

    internal fun escape(value: String): String {
        val sb = StringBuilder(value.length + 8)
        for (ch in value) {
            when {
                ch == '"' -> sb.append("\\\"")
                ch == '\\' -> sb.append("\\\\")
                ch == '\n' -> sb.append("\\n")
                ch == '\r' -> sb.append("\\r")
                ch == '\t' -> sb.append("\\t")
                ch < ' ' -> sb.append(String.format("\\u%04x", ch.code))
                else -> sb.append(ch)
            }
        }
        return sb.toString()
    }
}
