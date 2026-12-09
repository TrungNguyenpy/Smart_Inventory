package com.smartinventory.inventory

import java.math.BigDecimal
import java.math.BigInteger

/** Kết quả quy đổi số lượng nhập sang đơn vị gốc. */
sealed class BaseQty {
    class Ok(val value: Long) : BaseQty()
    object NotIntegral : BaseQty()
    object OutOfRange : BaseQty()
}

/**
 * Tính số lượng bằng BigDecimal (docs/04 mục 11): tối đa 6 chữ số thập phân, quy đổi phải ra số nguyên đơn vị gốc,
 * không làm tròn. Giới hạn 12 chữ số phần nguyên khớp cột `numeric(18,6)` của `document_lines.entered_qty` và `lots.unit_cost`.
 */
object QuantityMath {
    const val MAX_SCALE = 6
    const val MAX_INTEGER_DIGITS = 12

    /** Bỏ số 0 thừa; không bao giờ trả scale âm (tránh dạng mũ "1E+1"). */
    fun normalize(v: BigDecimal): BigDecimal {
        if (v.signum() == 0) return BigDecimal.ZERO
        val s = v.stripTrailingZeros()
        return if (s.scale() < 0) s.setScale(0) else s
    }

    /** Dạng chuỗi chuẩn, ổn định: dùng cho payload_hash và cho JSON trả về. */
    fun plain(v: BigDecimal): String = normalize(v).toPlainString()

    /** Mô tả lỗi nếu [v] không hợp lệ làm số lượng/giá (quá 6 chữ số thập phân hoặc quá 12 chữ số phần nguyên); null nếu hợp lệ. */
    fun precisionProblem(v: BigDecimal): String? {
        val n = normalize(v)
        if (n.scale() > MAX_SCALE) return "tối đa $MAX_SCALE chữ số thập phân"
        if (n.precision() - n.scale() > MAX_INTEGER_DIGITS) return "tối đa $MAX_INTEGER_DIGITS chữ số phần nguyên"
        return null
    }

    /** `entered × factor` phải là số nguyên dương vừa Long. Không làm tròn. */
    fun toBaseQty(entered: BigDecimal, factor: Long): BaseQty {
        if (entered.signum() <= 0 || factor <= 0) return BaseQty.OutOfRange
        val product = normalize(entered.multiply(BigDecimal.valueOf(factor)))
        if (product.scale() > 0) return BaseQty.NotIntegral
        val bi: BigInteger = product.toBigIntegerExact()
        if (bi.bitLength() > 63) return BaseQty.OutOfRange
        return BaseQty.Ok(bi.toLong())
    }
}
