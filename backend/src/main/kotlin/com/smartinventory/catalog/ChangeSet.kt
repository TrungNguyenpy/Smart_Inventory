package com.smartinventory.catalog

import java.math.BigDecimal

/** Ghi lại các trường thật sự đổi (từ -> đến) để audit; không đổi gì thì [isEmpty] và nghiệp vụ không ghi audit. */
internal class ChangeSet {
    private val changes = LinkedHashMap<String, Any?>()

    fun <T> track(field: String, from: T, to: T, apply: () -> Unit) {
        val a = norm(from)
        val b = norm(to)
        if (a != b) {
            changes[field] = mapOf("from" to a, "to" to b)
            apply()
        }
    }

    fun isEmpty(): Boolean = changes.isEmpty()

    fun detail(): Map<String, Any?> = mapOf("changes" to changes)

    /** BigDecimal so sánh theo giá trị (12.5 và 12.500 như nhau) và ghi dạng chuỗi thập phân thường. */
    private fun norm(v: Any?): Any? = if (v is BigDecimal) v.stripTrailingZeros().toPlainString() else v
}
