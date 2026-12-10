package com.smartinventory.inventory

import java.math.BigDecimal
import java.math.RoundingMode

/** Số lượng của một dòng tách. [useBaseUnit] true: dùng đơn vị gốc (factor 1) vì số lượng không biểu diễn chính xác bằng đơn vị đã nhập. */
class SplitQty(val enteredQty: BigDecimal, val useBaseUnit: Boolean)

/**
 * Tách một dòng thành nhiều dòng theo lô (quy tắc D10 đã duyệt): dòng không bị tách giữ nguyên số lượng và đơn vị đã nhập; dòng tách
 * dùng đơn vị đã nhập nếu `baseQty / factor` chính xác trong 6 chữ số thập phân (và vừa 12 chữ số phần nguyên), ngược lại dùng đơn vị gốc.
 * Luôn bảo toàn: `enteredQty × factor = baseQty` (ràng buộc CHECK của `document_lines`), không làm tròn.
 */
object SplitLines {
    fun qtyFor(pieceBase: Long, lineBase: Long, lineEntered: BigDecimal, factor: Long): SplitQty {
        require(pieceBase in 1..lineBase) { "Phần tách phải nằm trong (0, tổng dòng]" }
        if (pieceBase == lineBase) return SplitQty(lineEntered, false)
        if (factor == 1L) return SplitQty(BigDecimal.valueOf(pieceBase), false)
        try {
            val q = BigDecimal.valueOf(pieceBase).divide(BigDecimal.valueOf(factor), QuantityMath.MAX_SCALE, RoundingMode.UNNECESSARY)
            if (QuantityMath.precisionProblem(q) == null) return SplitQty(q, false)
        } catch (e: ArithmeticException) {
            // không chính xác trong 6 chữ số thập phân: dùng đơn vị gốc
        }
        return SplitQty(BigDecimal.valueOf(pieceBase), true)
    }
}
