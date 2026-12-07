package com.smartinventory.audit

import com.smartinventory.error.ProblemSupport

/**
 * Bộ ghi JSON tối giản cho `audit_log.detail`: chỉ hỗ trợ null, chuỗi, số, boolean, Map<String, *> và List<*>.
 * Dùng thay vì thư viện JSON để không phụ thuộc phiên bản Jackson. Giá trị khác kiểu trên bị từ chối (không đoán).
 */
object MiniJson {
    fun write(value: Any?): String = StringBuilder().also { append(it, value) }.toString()

    private fun append(sb: StringBuilder, value: Any?) {
        when (value) {
            null -> sb.append("null")
            is String -> sb.append('"').append(ProblemSupport.escape(value)).append('"')
            is Boolean -> sb.append(value.toString())
            is Int, is Long, is Short, is Byte -> sb.append(value.toString())
            is Number -> {
                val d = value.toDouble()
                require(d.isFinite()) { "Số không hữu hạn không ghi được vào JSON" }
                sb.append(value.toString())
            }
            is Map<*, *> -> {
                sb.append('{')
                var first = true
                for ((k, v) in value) {
                    require(k is String) { "Khóa JSON phải là chuỗi" }
                    if (!first) sb.append(',')
                    first = false
                    sb.append('"').append(ProblemSupport.escape(k)).append("\":")
                    append(sb, v)
                }
                sb.append('}')
            }
            is List<*> -> {
                sb.append('[')
                value.forEachIndexed { i, v ->
                    if (i > 0) sb.append(',')
                    append(sb, v)
                }
                sb.append(']')
            }
            else -> throw IllegalArgumentException("Kiểu ${value.javaClass.simpleName} không được hỗ trợ trong audit detail")
        }
    }
}
