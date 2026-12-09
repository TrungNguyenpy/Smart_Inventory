package com.smartinventory.inventory

import com.smartinventory.user.Role

/** Lý do một dòng không dùng được lô. Thông báo gửi client KHÔNG chứa giá trị (hạn, giá nhập) của lô đã có. */
enum class LotConflict {
    /** Lô đã có nhưng khác hạn dùng (lô bất biến, không tự cập nhật). */
    EXPIRY_MISMATCH,

    /** Lô đã có nhưng khác giá nhập, hoặc lô đã có không có giá mà dòng này gửi giá (lô bất biến, không tự cập nhật). */
    COST_MISMATCH,

    /** STAFF gửi giá nhập khi dùng lại lô đã có: bị từ chối bất kể giá trị, để không dò được giá nhập của lô (BA: STAFF không xem giá nhập). */
    COST_NOT_ALLOWED,

    /** Hai dòng cùng (SKU, mã lô) trong một phiếu nhưng mô tả lô mới khác nhau. */
    WITHIN_DOCUMENT_MISMATCH,
}

/**
 * Quy tắc tái sử dụng lô khi nhập (D5, đã làm rõ). Lô đã tồn tại là BẤT BIẾN: không bao giờ cập nhật hạn hoặc giá.
 *
 * Với lô ĐÃ CÓ (cùng SKU và mã lô):
 * - Hạn dùng phải bằng nhau (cùng null hoặc cùng ngày); khác thì xung đột.
 * - Giá nhập dòng KHÔNG gửi: dùng lại bình thường, giá lô giữ nguyên (không khẳng định gì về giá).
 * - Giá nhập dòng CÓ gửi: phải bằng giá lô (so sánh số, không phụ thuộc số 0 thừa). Lô chưa có giá mà dòng gửi giá: xung đột (không điền bổ sung).
 * - STAFF gửi giá khi dùng lại lô có sẵn: từ chối ([LotConflict.COST_NOT_ALLOWED]).
 * Với lô MỚI trong phiếu (nhiều dòng cùng mã lô): các dòng phải mô tả giống hệt nhau (cùng hạn, cùng giá hoặc cùng không giá).
 */
object LotPolicy {
    fun checkExisting(existing: ExistingLot, spec: LotSpec, role: Role): LotConflict? {
        if (existing.expiryDate != spec.expiryDate) return LotConflict.EXPIRY_MISMATCH
        val cost = spec.unitCost ?: return null
        if (role == Role.STAFF) return LotConflict.COST_NOT_ALLOWED
        val have = existing.unitCost ?: return LotConflict.COST_MISMATCH
        return if (have.compareTo(cost) == 0) null else LotConflict.COST_MISMATCH
    }

    fun checkWithinDocument(first: LotSpec, next: LotSpec): LotConflict? {
        if (first.expiryDate != next.expiryDate) return LotConflict.WITHIN_DOCUMENT_MISMATCH
        val a = first.unitCost
        val b = next.unitCost
        if (a == null && b == null) return null
        if (a == null || b == null) return LotConflict.WITHIN_DOCUMENT_MISMATCH
        return if (a.compareTo(b) == 0) null else LotConflict.WITHIN_DOCUMENT_MISMATCH
    }
}
