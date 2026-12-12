package com.smartinventory.inventory

import com.smartinventory.common.Paging
import com.smartinventory.error.FieldViolation
import com.smartinventory.error.Problems
import java.time.LocalDate
import java.time.OffsetDateTime
import java.time.format.DateTimeParseException

/** Bộ lọc đã kiểm tra của `GET /api/documents`. `from` tính từ 00:00 và `toExclusive` là 00:00 của ngày sau `to`, theo Asia/Ho_Chi_Minh. */
class DocumentListQuery(
    val types: List<String>,
    val statuses: List<String>,
    val from: OffsetDateTime?,
    val toExclusive: OffsetDateTime?,
    val skuId: Long?,
    val lotId: Long?,
    val createdBy: Long?,
    val page: Int,
    val size: Int,
)

/** Một dòng danh sách. Không có dòng hàng, biến động hay giá nhập: chi tiết xem ở `GET /api/documents/{id}`. */
class DocumentListItem(
    val id: Long,
    val type: String,
    val status: String,
    val locationCode: String,
    val occurredAt: String,
    val createdAt: String,
    val createdBy: UserRef,
    val postedAt: String?,
    val reason: String?,
    val lineCount: Int,
)

/**
 * Kiểm tra tham số lọc (thuần, không chạm DB). Mọi tham số nhận dạng chuỗi để lỗi định dạng luôn là 422 VALIDATION_FAILED
 * cùng dạng với các API khác, thay vì lỗi ép kiểu của Spring.
 */
object DocumentListParser {
    /** Loại phiếu có thể lọc (dùng chung cho `/api/inventory/movements`). STOCKTAKE và REVERSAL thêm ở 3.4.1. */
    val TYPES: Set<String> = linkedSetOf("OPENING", "RECEIPT", "ISSUE", "WASTE", "STOCKTAKE", "REVERSAL")
    val STATUSES: Set<String> = linkedSetOf("DRAFT", "POSTED", "REVERSED", "CANCELLED")
    const val DEFAULT_SIZE = 20

    fun parse(
        type: String?, status: String?, from: String?, to: String?,
        skuId: String?, lotId: String?, createdBy: String?, page: String?, size: String?,
    ): DocumentListQuery {
        val v = ArrayList<FieldViolation>()
        val types = enumList("type", type, TYPES, v)
        val statuses = enumList("status", status, STATUSES, v)
        val fromDate = date("from", from, v)
        val toDate = date("to", to, v)
        if (fromDate != null && toDate != null && fromDate.isAfter(toDate)) v.add(FieldViolation("from", "không được sau to"))
        val sku = id("skuId", skuId, v)
        val lot = id("lotId", lotId, v)
        val by = id("createdBy", createdBy, v)
        val pg = int("page", page, 0, v)
        val sz = int("size", size, DEFAULT_SIZE, v)
        if (pg != null && sz != null) v.addAll(Paging.violations(pg, sz))
        if (v.isNotEmpty()) throw Problems.validation(v)
        return DocumentListQuery(
            types, statuses,
            fromDate?.atStartOfDay(ExpiryRules.ZONE)?.toOffsetDateTime(),
            toDate?.plusDays(1)?.atStartOfDay(ExpiryRules.ZONE)?.toOffsetDateTime(),
            sku, lot, by, pg!!, sz!!,
        )
    }

    private fun enumList(field: String, raw: String?, allowed: Set<String>, v: MutableList<FieldViolation>): List<String> {
        if (raw == null) return emptyList()
        val out = LinkedHashSet<String>()
        for (part in raw.split(',')) {
            val t = part.trim().uppercase()
            if (t.isEmpty()) {
                v.add(FieldViolation(field, "không được có giá trị rỗng"))
                return emptyList()
            }
            if (t !in allowed) {
                v.add(FieldViolation(field, "'${part.trim()}' không hợp lệ; chấp nhận: ${allowed.joinToString(", ")}"))
                return emptyList()
            }
            out.add(t)
        }
        return out.toList()
    }

    private fun date(field: String, raw: String?, v: MutableList<FieldViolation>): LocalDate? {
        if (raw == null) return null
        return try {
            LocalDate.parse(raw.trim())
        } catch (e: DateTimeParseException) {
            v.add(FieldViolation(field, "phải là ngày dạng yyyy-MM-dd"))
            null
        }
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
