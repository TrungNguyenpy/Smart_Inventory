package com.smartinventory.inventory

import java.security.MessageDigest

/**
 * `payload_hash` của phiếu xuất (cùng khuôn với [PayloadCanonicalizer], phiên bản `v1:`): loại phiếu, `occurredAt` nếu client truyền,
 * ghi chú và TOÀN BỘ dòng theo ĐÚNG THỨ TỰ, gồm `lotId` và lý do ghi đè. Loại trừ requestId. Actor không nằm trong hash.
 */
object IssuePayload {
    const val DOC_TYPE = "ISSUE"

    fun canonicalJson(cmd: IssueCommand): String {
        val sb = StringBuilder(256)
        sb.append("{\"v\":1,\"type\":").append(str(DOC_TYPE))
        sb.append(",\"occurredAt\":").append(cmd.occurredAt?.toInstant()?.toString()?.let { str(it) } ?: "null")
        sb.append(",\"note\":").append(cmd.note?.let { str(it) } ?: "null")
        sb.append(",\"lines\":[")
        cmd.lines.forEachIndexed { i, l ->
            if (i > 0) sb.append(',')
            sb.append("{\"skuId\":").append(l.skuId)
            sb.append(",\"unitId\":").append(l.unitId)
            sb.append(",\"enteredQty\":").append(str(QuantityMath.plain(l.enteredQty)))
            sb.append(",\"lotId\":").append(l.lotId?.toString() ?: "null")
            sb.append(",\"fefoOverrideReason\":").append(l.overrideReason?.let { str(it) } ?: "null")
            sb.append('}')
        }
        sb.append("]}")
        return sb.toString()
    }

    fun hash(cmd: IssueCommand): String {
        val digest = MessageDigest.getInstance("SHA-256").digest(canonicalJson(cmd).toByteArray(Charsets.UTF_8))
        val hex = StringBuilder(digest.size * 2)
        digest.forEach { hex.append(String.format("%02x", it.toInt() and 0xff)) }
        return "${PayloadCanonicalizer.VERSION}:$hex"
    }

    private fun str(s: String): String {
        val sb = StringBuilder(s.length + 2).append('"')
        for (c in s) {
            when {
                c == '"' -> sb.append("\\\"")
                c == '\\' -> sb.append("\\\\")
                c < ' ' -> sb.append(String.format("\\u%04x", c.code))
                else -> sb.append(c)
            }
        }
        return sb.append('"').toString()
    }
}
