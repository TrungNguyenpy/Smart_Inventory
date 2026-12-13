package com.smartinventory.audit

import com.fasterxml.jackson.annotation.JsonRawValue
import com.smartinventory.common.Paging
import com.smartinventory.error.FieldViolation
import com.smartinventory.error.Problems
import com.smartinventory.inventory.ExpiryRules
import com.smartinventory.inventory.UserRef
import java.time.LocalDate
import java.time.OffsetDateTime
import java.time.format.DateTimeParseException

/** Bộ lọc đã kiểm tra của `GET /api/audit-logs`. `from` tính từ 00:00, `toExclusive` là 00:00 ngày sau `to`, theo Asia/Ho_Chi_Minh. */
class AuditLogQuery(
    val from: OffsetDateTime?,
    val toExclusive: OffsetDateTime?,
    val actorId: Long?,
    val action: String?,
    val entityType: String?,
    val entityId: Long?,
    val page: Int,
    val size: Int,
)

/** Một dòng nhật ký, đúng như đã lưu. [detail] là jsonb được trả nguyên dạng đối tượng JSON (null nếu không lưu). */
class AuditItem(
    val id: Long,
    val actor: UserRef,
    val action: String,
    val entityType: String,
    val entityId: Long,
    @get:JsonRawValue val detail: String?,
    val createdAt: String,
)

/**
 * Kiểm tra tham số lọc (thuần, không chạm DB), cùng kiểu lỗi 422 như các API danh sách khác.
 * `action` và `entityType` khớp chính xác (phân biệt hoa thường) giá trị đã lưu; giá trị lạ cho trang rỗng.
 */
object AuditLogParser {
    const val DEFAULT_SIZE = 20
    const val MAX_TEXT = 50

    fun parse(
        from: String?, to: String?, actorId: String?, action: String?,
        entityType: String?, entityId: String?, page: String?, size: String?,
    ): AuditLogQuery {
        val v = ArrayList<FieldViolation>()
        val fromDate = date("from", from, v)
        val toDate = date("to", to, v)
        if (fromDate != null && toDate != null && fromDate.isAfter(toDate)) v.add(FieldViolation("from", "không được sau to"))
        val actor = id("actorId", actorId, v)
        val act = text("action", action, v)
        val type = text("entityType", entityType, v)
        val entity = id("entityId", entityId, v)
        val pg = int("page", page, 0, v)
        val sz = int("size", size, DEFAULT_SIZE, v)
        if (pg != null && sz != null) v.addAll(Paging.violations(pg, sz))
        if (v.isNotEmpty()) throw Problems.validation(v)
        return AuditLogQuery(
            fromDate?.atStartOfDay(ExpiryRules.ZONE)?.toOffsetDateTime(),
            toDate?.plusDays(1)?.atStartOfDay(ExpiryRules.ZONE)?.toOffsetDateTime(),
            actor, act, type, entity, pg!!, sz!!,
        )
    }

    private fun date(field: String, raw: String?, v: MutableList<FieldViolation>): LocalDate? {
        if (raw == null) return null
        val d = try {
            LocalDate.parse(raw.trim())
        } catch (e: DateTimeParseException) {
            null
        }
        if (d == null || d.year !in 1..9999) {
            v.add(FieldViolation(field, "phải là ngày dạng yyyy-MM-dd"))
            return null
        }
        return d
    }

    private fun text(field: String, raw: String?, v: MutableList<FieldViolation>): String? {
        if (raw == null) return null
        val t = raw.trim()
        if (t.isEmpty() || t.length > MAX_TEXT || t.any { it.isISOControl() }) {
            v.add(FieldViolation(field, "phải có 1-$MAX_TEXT ký tự"))
            return null
        }
        return t
    }

    private fun id(field: String, raw: String?, v: MutableList<FieldViolation>): Long? {
        if (raw == null) return null
        val n = raw.trim().toLongOrNull()
        if (n == null || n < 1) {
            v.add(FieldViolation(field, "phải là số nguyên dương"))
            return null
        }
        return n
    }

    private fun int(field: String, raw: String?, default: Int, v: MutableList<FieldViolation>): Int? {
        if (raw == null) return default
        val n = raw.trim().toIntOrNull()
        if (n == null) v.add(FieldViolation(field, "phải là số nguyên"))
        return n
    }
}
