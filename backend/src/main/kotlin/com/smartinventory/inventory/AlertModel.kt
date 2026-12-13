package com.smartinventory.inventory

import com.smartinventory.error.FieldViolation
import com.smartinventory.error.Problems
import java.math.BigDecimal

/**
 * Loại cảnh báo (3.5.1). Thứ tự khai báo trong [ORDERED] là thứ tự hiển thị; `rank` (1..n) dùng để sắp xếp và lọc trong SQL.
 * `OUT_OF_STOCK` và `LOW_STOCK` loại trừ nhau theo SKU (không cảnh báo thiếu hàng hai lần).
 * `EXPIRY_RISK` và `REORDER` (3.5.2) cần mức tiêu thụ, tính bằng [ReplenishmentEngine], xếp sau 4 loại của 3.5.1.
 */
object AlertType {
    const val OUT_OF_STOCK = "OUT_OF_STOCK"
    const val EXPIRED = "EXPIRED"
    const val LOW_STOCK = "LOW_STOCK"
    const val NEAR_EXPIRY = "NEAR_EXPIRY"
    const val EXPIRY_RISK = "EXPIRY_RISK"
    const val REORDER = "REORDER"

    /** 4 loại tính thẳng bằng SQL. */
    val STORED: List<String> = listOf(OUT_OF_STOCK, EXPIRED, LOW_STOCK, NEAR_EXPIRY)
    val ORDERED: List<String> = STORED + listOf(EXPIRY_RISK, REORDER)
    val ALL: Set<String> = ORDERED.toSet()

    fun rank(type: String): Int = ORDERED.indexOf(type) + 1
    fun ofRank(rank: Int): String = ORDERED[rank - 1]
}

class AlertQuery(val types: List<String>, val skuId: Long?, val category: String?, val page: Int, val size: Int)

class AlertSku(val id: Long, val code: String, val name: String, val baseUnit: String, val active: Boolean)

class AlertLot(val id: Long, val code: String)

/**
 * Một cảnh báo (đơn vị gốc). `availableQty`, `minStock` là số của SKU (cùng định nghĩa với `/api/inventory/stock`).
 * Cảnh báo tồn (`OUT_OF_STOCK`, `LOW_STOCK`): `lot`, `qty`, `expiryDate`, `daysLeft` là null.
 * Cảnh báo hạn (`EXPIRED`, `NEAR_EXPIRY`): một dòng cho mỗi lô còn tồn; `qty` là tồn hiện tại của lô. Không có giá nhập.
 */
class AlertItem(
    val type: String,
    val sku: AlertSku,
    val availableQty: Long,
    val minStock: Long,
    val lot: AlertLot?,
    val qty: Long?,
    val expiryDate: String?,
    val daysLeft: Long?,
    /** Chỉ `EXPIRY_RISK`: lượng dự kiến không dùng kịp. */
    val wasteRiskQty: BigDecimal?,
)

/** Tham số dạng chuỗi, lỗi gom thành một 422 theo từng trường (dùng chung bộ kiểm tra của `InventoryQueryParser`). */
object AlertQueryParser {
    fun parse(type: String?, skuId: String?, category: String?, page: String?, size: String?): AlertQuery {
        val v = ArrayList<FieldViolation>()
        val types = InventoryQueryParser.P.enumList("type", type, AlertType.ALL, v)
        val sku = InventoryQueryParser.P.id("skuId", skuId, v)
        val cat = InventoryQueryParser.P.text("category", category, v)
        val (pg, sz) = InventoryQueryParser.P.paging(page, size, v)
        if (v.isNotEmpty()) throw Problems.validation(v)
        return AlertQuery(types, sku, cat, pg!!, sz!!)
    }
}
