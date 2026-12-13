package com.smartinventory.inventory

import java.security.MessageDigest

/**
 * Chuẩn hóa nội dung nghiệp vụ của một lệnh nhập thành chuỗi JSON ổn định rồi băm SHA-256 (`payload_hash`).
 *
 * Quy tắc (đã duyệt, D3):
 * - Bao gồm: loại phiếu, `occurredAt` nếu client truyền rõ ràng (quy về UTC, micro giây; không truyền thì giá trị `null` cố định),
 *   ghi chú, và TOÀN BỘ dòng theo ĐÚNG THỨ TỰ (không sắp xếp, không gộp, không loại dòng trùng: thứ tự dòng quyết định mã lô tự sinh).
 * - Loại trừ: `requestId` (là khóa), cờ xác nhận `confirmLargeQuantity` (là xác nhận, không phải dữ liệu).
 * - Số: dạng chuỗi chuẩn (`1.50` và `1.5` như nhau). Chuỗi: đã cắt khoảng trắng ở bước parse; phân biệt hoa thường.
 * - Actor KHÔNG nằm trong hash: database (`idempotency_keys.actor_id`) và Backend so actor riêng.
 * Phiên bản `v1:` để đổi quy tắc sau này không trùng hash cũ.
 */
object PayloadCanonicalizer {
    const val VERSION = "v1"

    fun canonicalJson(cmd: InboundCommand): String {
        val sb = StringBuilder(256)
        sb.append("{\"v\":1,\"type\":").append(str(cmd.type.dbType))
        sb.append(",\"occurredAt\":").append(cmd.occurredAt?.toInstant()?.toString()?.let { str(it) } ?: "null")
        sb.append(",\"note\":").append(cmd.note?.let { str(it) } ?: "null")
        sb.append(",\"lines\":[")
        cmd.lines.forEachIndexed { i, l ->
            if (i > 0) sb.append(',')
            sb.append("{\"skuId\":").append(l.skuId)
            sb.append(",\"unitId\":").append(l.unitId)
            sb.append(",\"enteredQty\":").append(str(QuantityMath.plain(l.enteredQty)))
            sb.append(",\"lotCode\":").append(l.lotCode?.let { str(it) } ?: "null")
            sb.append(",\"expiryDate\":").append(l.expiryDate?.toString()?.let { str(it) } ?: "null")
            sb.append(",\"unitCost\":").append(l.unitCost?.let { str(QuantityMath.plain(it)) } ?: "null")
            // Chỉ thêm khi có giá trị: request không gắn đơn giữ nguyên chuỗi (và hash) như trước 3.5.3b.
            l.expectedOrderId?.let { sb.append(",\"expectedOrderId\":").append(it) }
            sb.append('}')
        }
        sb.append("]}")
        return sb.toString()
    }

    fun hash(cmd: InboundCommand): String {
        val digest = MessageDigest.getInstance("SHA-256").digest(canonicalJson(cmd).toByteArray(Charsets.UTF_8))
        val hex = StringBuilder(digest.size * 2)
        digest.forEach { hex.append(String.format("%02x", it.toInt() and 0xff)) }
        return "$VERSION:$hex"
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
