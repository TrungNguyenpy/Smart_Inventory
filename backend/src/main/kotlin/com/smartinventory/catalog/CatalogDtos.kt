package com.smartinventory.catalog

import java.math.BigDecimal

/** Request là lớp thường với trường nullable: thiếu trường được service kiểm tra và báo 422 theo từng trường. */
class CreateSupplierRequest {
    var name: String? = null
    var leadTimeDays: Int? = null
}

/** PUT thay toàn bộ trường sửa được: `leadTimeDays` null nghĩa là xóa giá trị. */
class UpdateSupplierRequest {
    var name: String? = null
    var leadTimeDays: Int? = null
}

class CreateSkuRequest {
    var code: String? = null
    var name: String? = null
    var category: String? = null
    var baseUnit: String? = null
    var trackExpiry: Boolean? = null
    var minStock: Long? = null
    var supplierId: Long? = null
    var leadTimeDays: Int? = null
    var reviewDays: Int? = null
    var safetyDays: Int? = null
    var expiryWarnDays: Int? = null
    var shelfLifeDays: Int? = null
    var manualDailyUsage: BigDecimal? = null
    var orderPackQty: Long? = null
    var moqQty: Long? = null
}

/**
 * PUT thay toàn bộ trường sửa được (code, baseUnit, trackExpiry không sửa được và bị bỏ qua nếu gửi lên).
 * Bắt buộc: name, minStock, reviewDays, safetyDays, expiryWarnDays. Các trường còn lại null nghĩa là xóa giá trị.
 */
class UpdateSkuRequest {
    var name: String? = null
    var category: String? = null
    var minStock: Long? = null
    var supplierId: Long? = null
    var leadTimeDays: Int? = null
    var reviewDays: Int? = null
    var safetyDays: Int? = null
    var expiryWarnDays: Int? = null
    var shelfLifeDays: Int? = null
    var manualDailyUsage: BigDecimal? = null
    var orderPackQty: Long? = null
    var moqQty: Long? = null
}

class AddUnitRequest {
    var code: String? = null
    var factor: Long? = null
}

class LocationView(val id: Long, val code: String, val name: String)

class SupplierView(val id: Long, val name: String, val leadTimeDays: Int?, val active: Boolean)

class UnitView(val id: Long, val code: String, val factor: Long)

class SkuListItem(
    val id: Long,
    val code: String,
    val name: String,
    val category: String?,
    val baseUnit: String,
    val trackExpiry: Boolean,
    val minStock: Long,
    val supplierId: Long?,
    val active: Boolean,
)

class SkuDetail(
    val id: Long,
    val code: String,
    val name: String,
    val category: String?,
    val baseUnit: String,
    val trackExpiry: Boolean,
    val minStock: Long,
    val supplierId: Long?,
    val leadTimeDays: Int?,
    val reviewDays: Int,
    val safetyDays: Int,
    val expiryWarnDays: Int,
    val shelfLifeDays: Int?,
    val manualDailyUsage: BigDecimal?,
    val orderPackQty: Long?,
    val moqQty: Long?,
    val active: Boolean,
    val createdAt: String,
    val units: List<UnitView>,
)
