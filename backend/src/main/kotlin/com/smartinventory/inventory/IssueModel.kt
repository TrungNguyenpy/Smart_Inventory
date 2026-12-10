package com.smartinventory.inventory

import java.math.BigDecimal
import java.time.OffsetDateTime
import java.util.UUID

/** Dòng xuất đã chuẩn hóa. [lotId] != null là dòng chỉ định lô (ghi đè FEFO) và khi đó [overrideReason] luôn có giá trị. */
class IssueLine(
    val index: Int,
    val skuId: Long,
    val unitId: Long,
    val enteredQty: BigDecimal,
    val lotId: Long?,
    val overrideReason: String?,
)

/** Lệnh xuất đã kiểm tra hình thức. [requestId] null chỉ với preview. [occurredAt] null: dùng giờ database khi xử lý. */
class IssueCommand(
    val requestId: UUID?,
    val occurredAt: OffsetDateTime?,
    val note: String?,
    val lines: List<IssueLine>,
) {
    val hasOverride: Boolean get() = lines.any { it.lotId != null }
}
