package com.smartinventory.inventory

import com.smartinventory.support.json
import java.net.http.HttpResponse
import java.time.Instant
import java.util.UUID

/** Gọi API hủy hàng cho các IT 3.3.3a. Dựng tồn bằng [IssueKit.receive]; số lượng dùng đơn vị gốc (ml). */
class WasteKit(private val ib: InboundKit, val k: IssueKit) {

    /** Dòng hủy: luôn chỉ định lô [lot] (null chỉ để thử lỗi thiếu lô). */
    fun line(s: TestSku, qty: Number, lot: Long?, unit: Long = s.baseUnit, extra: Map<String, Any?> = emptyMap()): String =
        json("skuId" to s.id, "unitId" to unit, "enteredQty" to qty, "lotId" to lot, *extra.map { it.key to it.value }.toTypedArray())

    fun body(vararg lines: String, rid: UUID = UUID.randomUUID(), at: Instant? = null, reason: String? = "do vo"): String {
        val head = json("requestId" to rid.toString(), "occurredAt" to at?.toString(), "reason" to reason)
        return head.dropLast(1) + ",\"lines\":[" + lines.joinToString(",") + "]}"
    }

    fun waste(role: String, vararg lines: String, rid: UUID = UUID.randomUUID(), at: Instant? = null, reason: String? = "do vo"): HttpResponse<String> =
        ib.post(role, "/api/wastes", body(*lines, rid = rid, at = at, reason = reason))

    fun preview(role: String, vararg lines: String, at: Instant? = null): HttpResponse<String> {
        val head = json("occurredAt" to at?.toString())
        return ib.post(role, "/api/wastes/preview", head.dropLast(1) + ",\"lines\":[" + lines.joinToString(",") + "]}")
    }
}
