package com.smartinventory.inventory

import com.smartinventory.audit.MiniJson
import com.smartinventory.error.FieldViolation
import com.smartinventory.error.Problems
import java.security.MessageDigest
import java.util.UUID

/** `POST /api/reversals`: yêu cầu đảo một phiếu đã ghi sổ. */
class ReversalRequest {
    var requestId: String? = null
    var documentId: Long? = null
    var reason: String? = null
}

/** `POST /api/reversals/{id}/approve`: duyệt và ghi sổ phiếu đảo. */
class ReversalApproveRequest {
    var requestId: String? = null
    var reason: String? = null
}

/** `POST /api/documents/{id}/cancel`: hủy phiếu DRAFT (rút yêu cầu hoặc từ chối yêu cầu đảo). */
class CancelRequest {
    var reason: String? = null
}

class ReversalCommand(val requestId: UUID, val documentId: Long, val reason: String)
class ReversalApproveCommand(val requestId: UUID, val reversalId: Long, val reason: String)
class CancelCommand(val documentId: Long, val reason: String)

/** Kiểm tra hình thức request đảo phiếu và hủy DRAFT (không chạm DB). Lỗi: 422 VALIDATION_FAILED theo từng trường. */
object ReversalRequestParser {
    const val MIN_REASON = 3
    const val MAX_REASON = 200

    fun parse(req: ReversalRequest): ReversalCommand {
        val v = ArrayList<FieldViolation>()
        val rid = IssueRequestParser.parseRequestId(req.requestId, v)
        val doc = req.documentId
        if (doc == null) v.add(FieldViolation("documentId", "bắt buộc")) else if (doc < 1) v.add(FieldViolation("documentId", "phải là số nguyên dương"))
        val reason = reason("reason", req.reason, v)
        if (v.isNotEmpty()) throw Problems.validation(v)
        return ReversalCommand(rid!!, doc!!, reason!!)
    }

    fun parseApprove(reversalId: Long, req: ReversalApproveRequest): ReversalApproveCommand {
        val v = ArrayList<FieldViolation>()
        val rid = IssueRequestParser.parseRequestId(req.requestId, v)
        val reason = reason("reason", req.reason, v)
        if (v.isNotEmpty()) throw Problems.validation(v)
        return ReversalApproveCommand(rid!!, reversalId, reason!!)
    }

    fun parseCancel(documentId: Long, req: CancelRequest): CancelCommand {
        val v = ArrayList<FieldViolation>()
        val reason = reason("reason", req.reason, v)
        if (v.isNotEmpty()) throw Problems.validation(v)
        return CancelCommand(documentId, reason!!)
    }

    /** Lý do bắt buộc, cắt khoảng trắng hai đầu, dài [MIN_REASON]-[MAX_REASON] ký tự. */
    internal fun reason(field: String, raw: String?, v: MutableList<FieldViolation>): String? {
        val r = raw?.trim()
        if (r.isNullOrEmpty()) {
            v.add(FieldViolation(field, "bắt buộc, dài $MIN_REASON-$MAX_REASON ký tự"))
            return null
        }
        if (r.length < MIN_REASON || r.length > MAX_REASON) {
            v.add(FieldViolation(field, "dài $MIN_REASON-$MAX_REASON ký tự"))
            return null
        }
        return r
    }
}

/**
 * `payload_hash` (`v1:` + SHA-256 của JSON chuẩn hóa) cho hai thao tác trên phiếu đảo. Cả hai khóa idempotency đều trỏ tới phiếu
 * REVERSAL nên trường `op` tách bạch: dùng requestId của yêu cầu để duyệt (hoặc ngược lại) luôn khác hash -> 409 IDEMPOTENCY_CONFLICT.
 * Không gồm requestId; actor được so riêng.
 */
object ReversalPayload {
    const val DOC_TYPE = "REVERSAL"
    const val OP_REQUEST = "REVERSAL_REQUEST"
    const val OP_APPROVE = "REVERSAL_APPROVE"

    fun canonicalRequest(cmd: ReversalCommand): String =
        MiniJson.write(linkedMapOf("v" to 1, "op" to OP_REQUEST, "documentId" to cmd.documentId, "reason" to cmd.reason))

    fun canonicalApprove(cmd: ReversalApproveCommand): String =
        MiniJson.write(linkedMapOf("v" to 1, "op" to OP_APPROVE, "reversalId" to cmd.reversalId, "reason" to cmd.reason))

    fun hashRequest(cmd: ReversalCommand): String = sha(canonicalRequest(cmd))

    fun hashApprove(cmd: ReversalApproveCommand): String = sha(canonicalApprove(cmd))

    private fun sha(s: String): String {
        val digest = MessageDigest.getInstance("SHA-256").digest(s.toByteArray(Charsets.UTF_8))
        val hex = StringBuilder(digest.size * 2)
        digest.forEach { hex.append(String.format("%02x", it.toInt() and 0xff)) }
        return "${PayloadCanonicalizer.VERSION}:$hex"
    }
}

/** Loại phiếu được đảo (D7). Không đảo STOCKTAKE (sửa sai bằng đợt kiểm kê mới) và không đảo phiếu đảo. */
object ReversalRules {
    val REVERSIBLE_TYPES: Set<String> = linkedSetOf("OPENING", "RECEIPT", "ISSUE", "WASTE")

    /** Lý do không đảo được theo loại và trạng thái phiếu gốc; null nếu được phép xét tiếp. */
    fun blockReason(type: String, status: String): String? = when {
        type == "REVERSAL" -> "Không đảo phiếu đảo."
        type !in REVERSIBLE_TYPES -> "Không đảo phiếu loại $type; sửa sai kiểm kê bằng đợt kiểm kê mới."
        status == "REVERSED" -> "Phiếu đã được đảo, mỗi phiếu chỉ đảo một lần."
        status != "POSTED" -> "Chỉ đảo phiếu đã ghi sổ (trạng thái hiện tại: $status)."
        else -> null
    }
}

/** Tên audit của nhóm chứng từ (entity_type `document`, cùng quy ước với `POST` do `post_document` ghi và `FEFO_OVERRIDE`). */
object DocumentAudit {
    const val ENTITY = "document"
    const val REQUEST_REVERSAL = "REQUEST_REVERSAL"
    const val APPROVE = "APPROVE"
    const val CANCEL = "CANCEL"
}
