package com.smartinventory.inventory

import com.smartinventory.error.FieldViolation
import com.smartinventory.error.Problems
import java.math.BigDecimal
import java.time.OffsetDateTime
import java.util.UUID

class WasteLineRequest {
    var skuId: Long? = null
    var unitId: Long? = null
    var enteredQty: BigDecimal? = null
    var lotId: Long? = null

    /** Không dùng cho hủy hàng: có gửi thì bị từ chối (quyền và lý do FEFO override chỉ thuộc phiếu xuất). */
    var fefoOverrideReason: String? = null
}

class WasteRequest {
    var requestId: String? = null
    var occurredAt: String? = null
    var reason: String? = null
    var lines: List<WasteLineRequest>? = null
}

/** Preview không có requestId và không ghi gì. */
class WastePreviewRequest {
    var occurredAt: String? = null
    var lines: List<WasteLineRequest>? = null
}

/**
 * Lệnh hủy đã kiểm tra hình thức. Mọi dòng đều chỉ định đích danh lô. [reason] là lý do hủy (bắt buộc, lưu ở `documents.reason`).
 * [requestId] null chỉ với preview.
 */
class WasteCommand(
    val requestId: UUID?,
    val occurredAt: OffsetDateTime?,
    val reason: String?,
    val lines: List<IssueLine>,
) {
    /** Dạng lệnh dùng chung với bộ chuẩn bị phiếu giảm tồn của xuất kho: mọi dòng có lotId, không có lý do ghi đè. */
    fun asPlanCommand(): IssueCommand = IssueCommand(requestId, occurredAt, reason, lines)
}

/** Kiểm tra hình thức request hủy (không chạm database). Lỗi: 422 VALIDATION_FAILED theo từng trường. */
object WasteRequestParser {
    const val MAX_LINES = IssueRequestParser.MAX_LINES
    const val MIN_REASON = 3
    const val MAX_REASON = 200

    fun parse(req: WasteRequest): WasteCommand {
        val v = ArrayList<FieldViolation>()
        val rid = IssueRequestParser.parseRequestId(req.requestId, v)
        val occurred = IssueRequestParser.parseOccurredAt(req.occurredAt, v)
        val reason = req.reason?.trim()?.ifEmpty { null }
        if (reason == null || reason.length < MIN_REASON || reason.length > MAX_REASON) {
            v.add(FieldViolation("reason", "bắt buộc, dài $MIN_REASON-$MAX_REASON ký tự"))
        }
        val lines = parseLines(req.lines, v)
        if (v.isNotEmpty()) throw Problems.validation(v)
        return WasteCommand(rid, occurred, reason, lines)
    }

    fun parsePreview(req: WastePreviewRequest): WasteCommand {
        val v = ArrayList<FieldViolation>()
        val occurred = IssueRequestParser.parseOccurredAt(req.occurredAt, v)
        val lines = parseLines(req.lines, v)
        if (v.isNotEmpty()) throw Problems.validation(v)
        return WasteCommand(null, occurred, null, lines)
    }

    private fun parseLines(raw: List<WasteLineRequest>?, v: MutableList<FieldViolation>): List<IssueLine> {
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
            if (r.lotId == null) { v.add(FieldViolation("$p.lotId", "bắt buộc: hủy hàng phải chỉ định đích danh lô")); ok = false }
            val qty = r.enteredQty
            if (qty == null) {
                v.add(FieldViolation("$p.enteredQty", "bắt buộc")); ok = false
            } else if (qty.signum() <= 0) {
                v.add(FieldViolation("$p.enteredQty", "phải lớn hơn 0")); ok = false
            } else {
                QuantityMath.precisionProblem(qty)?.let { v.add(FieldViolation("$p.enteredQty", it)); ok = false }
            }
            if (r.fefoOverrideReason != null) {
                v.add(FieldViolation("$p.fefoOverrideReason", "không áp dụng cho hủy hàng (lý do hủy nằm ở trường reason của phiếu)")); ok = false
            }
            if (ok) out.add(IssueLine(i, r.skuId!!, r.unitId!!, qty!!, r.lotId, null))
        }
        return out
    }
}
