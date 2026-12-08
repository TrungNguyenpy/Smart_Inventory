package com.smartinventory.catalog

import jakarta.persistence.Column
import jakarta.persistence.Entity
import jakarta.persistence.GeneratedValue
import jakarta.persistence.GenerationType
import jakarta.persistence.Id
import jakarta.persistence.Table
import org.hibernate.annotations.DynamicUpdate
import org.hibernate.annotations.Immutable
import java.math.BigDecimal
import java.time.OffsetDateTime

/** `suppliers`: smartinv_app có SELECT, INSERT, UPDATE. Thuộc tính trong thân lớp để annotation áp lên field. */
@Entity
@Table(name = "suppliers")
@DynamicUpdate
class SupplierEntity {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    @Column(name = "id", nullable = false, updatable = false)
    var id: Long? = null

    @Column(name = "name", nullable = false)
    var name: String = ""

    @Column(name = "lead_time_days")
    var leadTimeDays: Int? = null

    @Column(name = "is_active", nullable = false)
    var active: Boolean = true

    override fun toString(): String = "SupplierEntity(id=$id)"
}

/**
 * `skus`: smartinv_app có SELECT, INSERT, UPDATE. `code`, `base_unit`, `track_expiry` đặt `updatable = false`:
 * mã SKU bất biến theo quy ước, còn `base_unit` và `track_expiry` bị trigger `guard_sku` (V1) khóa ngay khi SKU có dòng `sku_units`
 * (D1: đơn vị gốc được tạo cùng SKU).
 */
@Entity
@Table(name = "skus")
@DynamicUpdate
class SkuEntity {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    @Column(name = "id", nullable = false, updatable = false)
    var id: Long? = null

    @Column(name = "code", nullable = false, updatable = false)
    var code: String = ""

    @Column(name = "name", nullable = false)
    var name: String = ""

    @Column(name = "category")
    var category: String? = null

    @Column(name = "base_unit", nullable = false, updatable = false)
    var baseUnit: String = ""

    @Column(name = "track_expiry", nullable = false, updatable = false)
    var trackExpiry: Boolean = false

    @Column(name = "min_stock", nullable = false)
    var minStock: Long = 0

    @Column(name = "supplier_id")
    var supplierId: Long? = null

    @Column(name = "lead_time_days")
    var leadTimeDays: Int? = null

    @Column(name = "review_days", nullable = false)
    var reviewDays: Int = 7

    @Column(name = "safety_days", nullable = false)
    var safetyDays: Int = 2

    @Column(name = "expiry_warn_days", nullable = false)
    var expiryWarnDays: Int = 7

    @Column(name = "shelf_life_days")
    var shelfLifeDays: Int? = null

    @Column(name = "manual_daily_usage", precision = 18, scale = 3)
    var manualDailyUsage: BigDecimal? = null

    @Column(name = "order_pack_qty")
    var orderPackQty: Long? = null

    @Column(name = "moq_qty")
    var moqQty: Long? = null

    @Column(name = "is_active", nullable = false)
    var active: Boolean = true

    @Column(name = "created_at", nullable = false, insertable = false, updatable = false)
    var createdAt: OffsetDateTime? = null

    override fun toString(): String = "SkuEntity(id=$id, code=$code)"
}

/** `sku_units`: chỉ SELECT, INSERT (hệ số bất biến, có trigger chặn UPDATE). Entity bất biến, không bao giờ phát sinh UPDATE. */
@Entity
@Immutable
@Table(name = "sku_units")
class SkuUnitEntity {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    @Column(name = "id", nullable = false, updatable = false)
    var id: Long? = null

    @Column(name = "sku_id", nullable = false, updatable = false)
    var skuId: Long = 0

    @Column(name = "code", nullable = false, updatable = false)
    var code: String = ""

    @Column(name = "factor", nullable = false, updatable = false)
    var factor: Long = 1

    override fun toString(): String = "SkuUnitEntity(id=$id, skuId=$skuId)"
}
