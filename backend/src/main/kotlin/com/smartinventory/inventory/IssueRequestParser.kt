package com.smartinventory.inventory

import com.smartinventory.error.FieldViolation
import com.smartinventory.error.Problems
import java.math.BigDecimal
import java.time.OffsetDateTime
import java.time.ZoneOffset
import java.time.format.DateTimeParseException
import java.time.temporal.ChronoUnit
import java.util.UUID

class IssueLineRequest {
    var skuId: Long? = null
    var unitId: Long? = null
    var enteredQty: BigDecimal? = null
    var lotId: Long? = null
    var fefoOverrideReason: String? = null
}

class IssueRequest {
    var requestId: String? = null
    var occurredAt: String? = null
    var note: String? = null
    var lines: List<IssueLineRequest>? = null
}

/** Preview không có requestId và không ghi gì. */
class IssuePreviewRequest {
    var occurredAt: String? = null
    var lines: List<IssueLineRequest>? = null
}

/** Kiểm tra hình thức request xuất (không chạm database). Lỗi: 422 VALIDATION_FAILED theo từng trường. */
object IssueRequestParser {
    const val MAX_LINES = 200
    const val MAX_NOTE = 500
    const val MIN_REASON = 3
    const val MAX_REASON = 200
    private val UUID_FORMAT = Regex("^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$")

    fun parse(req: IssueRequest): IssueCommand {
        val v = ArrayList<FieldViolation>()
        val rid = parseRequestId(req.requestId, v)
        val occurred = parseOccurredAt(req.occurredAt, v)
        val note = req.note?.trim()?.ifEmpty { null }
        if (note != null && note.length > MAX_NOTE) v.add(FieldViolation("note", "tối đa $MAX_NOTE ký tự"))
        val lines = parseLines(req.lines, v)
        if (v.isNotEmpty()) throw Problems.validation(v)
        return IssueCommand(rid, occurred, note, lines)
    }

    fun parsePreview(req: IssuePreviewRequest): IssueCommand {
        val v = ArrayList<FieldViolation>()
        val occurred = parseOccurredAt(req.occurredAt, v)
        val lines = parseLines(req.lines, v)
        if (v.isNotEmpty()) throw Problems.validation(v)
        return IssueCommand(null, occurred, null, lines)
    }

    internal fun parseRequestId(raw: String?, v: MutableList<FieldViolation>): UUID? {
        val s = raw?.trim()
        if (s.isNullOrEmpty()) {
            v.add(FieldViolation("requestId", "bắt buộc (UUID)"))
            return null
        }
        if (!UUID_FORMAT.matches(s)) {
            v.add(FieldViolation("requestId", "phải là UUID"))
            return null
        }
        return UUID.fromString(s)
    }

    internal fun parseOccurredAt(raw: String?, v: MutableList<FieldViolation>): OffsetDateTime? {
        if (raw == null) return null
        return try {
            OffsetDateTime.parse(raw.trim()).withOffsetSameInstant(ZoneOffset.UTC).truncatedTo(ChronoUnit.MICROS)
        } catch (e: DateTimeParseException) {
            v.add(FieldViolation("occurredAt", "phải là ISO-8601 kèm múi giờ, ví dụ 2026-12-09T10:00:00+07:00"))
            null
        }
    }

    private fun parseLines(raw: List<IssueLineRequest>?, v: MutableList<FieldViolation>): List<IssueLine> {
        if (raw == null || raw.isEmpty()) {
            v.add(FieldViolation("lines", "cần ít nhất một dòng"))
            return emptyList()
        }
        if (raw.size > MAX_LINES) {
            v.add(FieldViolation("lines", "tối đa $MAX_LINES dòng"))
            return emptyList()
        }
        val out = ArrayList<IssueLine>(raw.size)
        raw.forEachIndexed { i, r ->
            val p = "lines[$i]"
            var ok = true
            if (r.skuId == null) { v.add(FieldViolation("$p.skuId", "bắt buộc")); ok = false }
            if (r.unitId == null) { v.add(FieldViolation("$p.unitId", "bắt buộc")); ok = false }
            val qty = r.enteredQty
            if (qty == null) {
                v.add(FieldViolation("$p.enteredQty", "bắt buộc")); ok = false
            } else if (qty.signum() <= 0) {
                v.add(FieldViolation("$p.enteredQty", "phải lớn hơn 0")); ok = false
            } else {
                QuantityMath.precisionProblem(qty)?.let { v.add(FieldViolation("$p.enteredQty", it)); ok = false }
            }
            val reason = r.fefoOverrideReason?.trim()?.ifEmpty { null }
            if (r.lotId != null) {
                if (reason == null || reason.length < MIN_REASON || reason.length > MAX_REASON) {
                    v.add(FieldViolation("$p.fefoOverrideReason", "bắt buộc khi chỉ định lô, dài $MIN_REASON-$MAX_REASON ký tự")); ok = false
                }
            } else if (reason != null) {
                v.add(FieldViolation("$p.fefoOverrideReason", "chỉ dùng cùng lotId (chỉ định lô)")); ok = false
            }
            if (ok) out.add(IssueLine(i, r.skuId!!, r.unitId!!, qty!!, r.lotId, reason))
        }
        return out
    }
}
