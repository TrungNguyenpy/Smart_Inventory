package com.smartinventory.inventory

import java.math.BigDecimal
import java.time.LocalDate
import java.time.OffsetDateTime
import java.util.UUID

/** Loại phiếu nhập của đợt 3.3.1. `dbType` là giá trị `documents.doc_type`. */
enum class InboundType(val dbType: String) {
    RECEIPT("RECEIPT"),
    OPENING("OPENING"),
}

/** Dòng đã chuẩn hóa từ request. [index] là vị trí trong request (để báo lỗi theo `lines[i]`). */
class InboundLine(
    val index: Int,
    val skuId: Long,
    val unitId: Long,
    val enteredQty: BigDecimal,
    val lotCode: String?,
    val expiryDate: LocalDate?,
    val unitCost: BigDecimal?,
    /** Đơn đã đặt được gắn với dòng (chỉ RECEIPT, 3.5.3b). */
    val expectedOrderId: Long? = null,
)

/**
 * Lệnh nhập đã kiểm tra hình thức. [requestId] null chỉ với preview.
 * [occurredAt] null nghĩa là client không truyền: dùng giờ database tại thời điểm xử lý.
 * [confirmLarge] là xác nhận của người dùng, không thuộc payload_hash.
 */
class InboundCommand(
    val type: InboundType,
    val requestId: UUID?,
    val occurredAt: OffsetDateTime?,
    val note: String?,
    val confirmLarge: Boolean,
    val lines: List<InboundLine>,
)

/** Thông tin một lô đã tồn tại (lô bất biến: không sửa hạn, không sửa giá). */
class ExistingLot(val id: Long, val expiryDate: LocalDate?, val unitCost: BigDecimal?)

/** Yêu cầu của một dòng về lô. */
class LotSpec(val expiryDate: LocalDate?, val unitCost: BigDecimal?)
