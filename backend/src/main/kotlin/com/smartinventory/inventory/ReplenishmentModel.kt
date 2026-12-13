package com.smartinventory.inventory

import com.smartinventory.error.FieldViolation
import com.smartinventory.error.Problems
import java.math.BigDecimal

class ReplenishmentQuery(
    val needsOrder: Boolean?,
    val supplierId: Long?,
    val category: String?,
    val q: String?,
    val page: Int,
    val size: Int,
)

object ReplenishmentQueryParser {
    fun parse(needsOrder: String?, supplierId: String?, category: String?, q: String?, page: String?, size: String?): ReplenishmentQuery {
        val v = ArrayList<FieldViolation>()
        val need = InventoryQueryParser.P.bool("needsOrder", needsOrder, v)
        val supplier = InventoryQueryParser.P.id("supplierId", supplierId, v)
        val cat = InventoryQueryParser.P.text("category", category, v)
        val text = InventoryQueryParser.P.text("q", q, v)
        val (pg, sz) = InventoryQueryParser.P.paging(page, size, v)
        if (v.isNotEmpty()) throw Problems.validation(v)
        return ReplenishmentQuery(need, supplier, cat, text, pg!!, sz!!)
    }
}

class SuggestionSku(
    val id: Long,
    val code: String,
    val name: String,
    val category: String?,
    val baseUnit: String,
    val active: Boolean,
    val supplierId: Long?,
)

class ExcludedDays(val beforeFirstReceipt: Int, val noStock: Int, val depleted: Int)

/**
 * Gợi ý nhập của một SKU. Ánh xạ ký hiệu BA: windowDays = W, validDays = D, consumedQty = C, dailyUsage = d, leadTimeDays = L,
 * reviewDays = R, safetyDays = S, minStock = M, shelfLifeDays = H, usableQty = U, onOrderQty = O, safetyStock = SS,
 * reorderPoint = ROP, inventoryPosition = IP, rawOrderQty = Q_thô, suggestedQty = Q, maxOrderQty = Q_max, daysOfCover = U / d.
 * `availableQty` (tồn trừ hết hạn) KHÁC `usableQty` (phần dự kiến dùng kịp theo FEFO).
 */
class Suggestion(
    val sku: SuggestionSku,
    val asOf: String,
    val windowDays: Int,
    val validDays: Int,
    val excludedDays: ExcludedDays,
    val consumedQty: Long,
    val dailyUsage: BigDecimal?,
    val usageSource: String,
    val confidence: String,
    val leadTimeDays: Int?,
    val reviewDays: Int,
    val safetyDays: Int,
    val minStock: Long,
    val shelfLifeDays: Int?,
    val orderPackQty: Long?,
    val moqQty: Long?,
    val availableQty: Long,
    val usableQty: BigDecimal,
    val onOrderQty: Long,
    val safetyStock: BigDecimal?,
    val reorderPoint: BigDecimal?,
    val inventoryPosition: BigDecimal,
    val needsOrder: Boolean,
    val rawOrderQty: BigDecimal?,
    val suggestedQty: Long?,
    val maxOrderQty: BigDecimal?,
    val daysOfCover: BigDecimal?,
    val negativeHistoryDays: Int,
    val shortageQty: Long,
    val shortageRatio: BigDecimal?,
    val warnings: List<String>,
)

class SuggestionLot(
    val lot: AlertLot,
    val expiryDate: String?,
    val qty: Long,
    val daysToUse: Long?,
    val usedQty: BigDecimal,
    val wasteRiskQty: BigDecimal?,
    val usableAfter: BigDecimal,
)

class SuggestionDay(val date: String, val consumedQty: Long, val status: String)

class SuggestionDetail(val suggestion: Suggestion, val lots: List<SuggestionLot>, val days: List<SuggestionDay>)
