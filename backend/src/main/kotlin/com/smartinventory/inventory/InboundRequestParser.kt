package com.smartinventory.inventory

import com.smartinventory.error.FieldViolation
import com.smartinventory.error.Problems
import java.math.BigDecimal
import java.time.LocalDate
import java.time.OffsetDateTime
import java.time.ZoneOffset
import java.time.format.DateTimeParseException
import java.time.temporal.ChronoUnit
import java.util.UUID

/** Request thô (trường nullable: thiếu trường được báo 422 theo từng trường). */
class InboundLineRequest {
    var skuId: Long? = null
    var unitId: Long? = null
    var enteredQty: BigDecimal? = null
    var lotCode: String? = null
    var expiryDate: String? = null
    var unitCost: BigDecimal? = null
    var expectedOrderId: Long? = null
}

class InboundRequest {
    var requestId: String? = null
    var occurredAt: String? = null
    var note: String? = null
    var confirmLargeQuantity: Boolean? = null
    var lines: List<InboundLineRequest>? = null
}

/** Preview không ghi gì: không có requestId; `lotCode` và `unitCost` (nếu gửi) bị bỏ qua và không bao giờ được trả lại. */
class PreviewRequest {
    var occurredAt: String? = null
    var lines: List<InboundLineRequest>? = null
}

/** Kiểm tra hình thức request (không chạm database) và chuẩn hóa thành [InboundCommand]. Lỗi: 422 VALIDATION_FAILED theo từng trường. */
object InboundRequestParser {
    const val MAX_LINES = 200
    const val MAX_NOTE = 500
    const val MAX_LOT_CODE = 50
    private val LOT_CODE = Regex("^[\\p{L}\\p{N}][\\p{L}\\p{N}._/ -]*$")
    private val UUID_FORMAT = Regex("^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$")

    fun parse(type: InboundType, req: InboundRequest): InboundCommand {
        val v = ArrayList<FieldViolation>()
        val rid = parseRequestId(req.requestId, v)
        val occurred = parseOccurredAt(req.occurredAt, v)
        val note = parseNote(req.note, v)
        val lines = parseLines(req.lines, v, withLot = true)
        // E4: tồn đầu kỳ không nhận đơn đặt. Preview luôn là phiếu nhập.
        if (type == InboundType.OPENING) {
            req.lines?.take(MAX_LINES)?.forEachIndexed { i, r ->
                if (r.expectedOrderId != null) v.add(FieldViolation("lines[$i].expectedOrderId", "chỉ phiếu nhập được gắn đơn đặt"))
            }
        }
        if (v.isNotEmpty()) throw Problems.validation(v)
        return InboundCommand(type, rid, occurred, note, req.confirmLargeQuantity == true, lines)
    }

    fun isValidLotCode(code: String): Boolean = code.length <= MAX_LOT_CODE && LOT_CODE.matches(code)

    fun parsePreview(req: PreviewRequest): InboundCommand {
        val v = ArrayList<FieldViolation>()
        val occurred = parseOccurredAt(req.occurredAt, v)
        val lines = parseLines(req.lines, v, withLot = false)
        if (v.isNotEmpty()) throw Problems.validation(v)
        return InboundCommand(InboundType.RECEIPT, null, occurred, null, false, lines)
    }

    private fun parseRequestId(raw: String?, v: MutableList<FieldViolation>): UUID? {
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

    /** ISO-8601 bắt buộc có múi giờ (offset hoặc Z). Quy về UTC, cắt đến micro giây (độ chính xác của timestamptz). */
    fun parseOccurredAt(raw: String?, v: MutableList<FieldViolation>): OffsetDateTime? {
        if (raw == null) return null
        return try {
            OffsetDateTime.parse(raw.trim()).withOffsetSameInstant(ZoneOffset.UTC).truncatedTo(ChronoUnit.MICROS)
        } catch (e: DateTimeParseException) {
            v.add(FieldViolation("occurredAt", "phải là ISO-8601 kèm múi giờ, ví dụ 2026-12-09T10:00:00+07:00"))
            null
        }
    }

    private fun parseNote(raw: String?, v: MutableList<FieldViolation>): String? {
        val s = raw?.trim()?.ifEmpty { null } ?: return null
        if (s.length > MAX_NOTE) v.add(FieldViolation("note", "tối đa $MAX_NOTE ký tự"))
        return s
    }

    private fun parseLines(raw: List<InboundLineRequest>?, v: MutableList<FieldViolation>, withLot: Boolean): List<InboundLine> {
        if (raw == null || raw.isEmpty()) {
            v.add(FieldViolation("lines", "cần ít nhất một dòng"))
            return emptyList()
        }
        if (raw.size > MAX_LINES) {
            v.add(FieldViolation("lines", "tối đa $MAX_LINES dòng"))
            return emptyList()
        }
        val out = ArrayList<InboundLine>(raw.size)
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
            var lotCode: String? = null
            var cost: BigDecimal? = null
            if (withLot) {
                lotCode = r.lotCode?.trim()?.ifEmpty { null }
                if (lotCode != null && !isValidLotCode(lotCode)) {
                    v.add(FieldViolation("$p.lotCode", "1-$MAX_LOT_CODE ký tự chữ, số, '.', '_', '/', '-', khoảng trắng; bắt đầu bằng chữ hoặc số")); ok = false
                }
                cost = r.unitCost
                if (cost != null) {
                    if (cost.signum() < 0) { v.add(FieldViolation("$p.unitCost", "phải >= 0")); ok = false }
                    else QuantityMath.precisionProblem(cost)?.let { v.add(FieldViolation("$p.unitCost", it)); ok = false }
                }
            }
            var expiry: LocalDate? = null
            val rawExpiry = r.expiryDate?.trim()?.ifEmpty { null }
            if (rawExpiry != null) {
                try {
                    expiry = LocalDate.parse(rawExpiry)
                } catch (e: DateTimeParseException) {
                    v.add(FieldViolation("$p.expiryDate", "phải có dạng yyyy-MM-dd")); ok = false
                }
            }
            val orderId = r.expectedOrderId
            if (orderId != null && orderId < 1) { v.add(FieldViolation("$p.expectedOrderId", "phải là số nguyên dương")); ok = false }
            if (ok) {
                out.add(InboundLine(i, r.skuId!!, r.unitId!!, qty!!, lotCode, expiry, cost, orderId))
            }
        }
        return out
    }
}
