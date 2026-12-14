package com.smartinventory.catalog

import com.smartinventory.audit.AuditAction
import com.smartinventory.audit.AuditEntity
import com.smartinventory.audit.AuditService
import com.smartinventory.common.PageResponse
import com.smartinventory.common.Paging
import com.smartinventory.common.SqlSupport
import com.smartinventory.common.intOrNull
import com.smartinventory.common.longOrNull
import com.smartinventory.error.FieldViolation
import com.smartinventory.error.Problems
import com.smartinventory.security.AuthenticatedUser
import org.springframework.jdbc.core.simple.JdbcClient
import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Transactional
import java.math.BigDecimal
import java.sql.ResultSet
import java.time.OffsetDateTime
import java.util.Locale

/** Quy ước mã SKU và mã đơn vị (chuẩn hóa ở Backend vì database phân biệt hoa thường). */
object SkuPolicy {
    val BASE_UNITS = listOf("g", "ml", "piece")
    private val SKU_CODE = Regex("^[A-Z0-9][A-Z0-9._-]{1,39}$")
    private val UNIT_CODE = Regex("^[\\p{L}\\p{N}][\\p{L}\\p{N}._ -]{0,19}$")

    /** Mã SKU: cắt khoảng trắng, chữ hoa, bất biến sau khi tạo. */
    fun normalizeSkuCode(raw: String): String = raw.trim().uppercase(Locale.ROOT)
    fun isValidSkuCode(normalized: String): Boolean = SKU_CODE.matches(normalized)

    /** Mã đơn vị: cắt khoảng trắng, chữ thường. */
    fun normalizeUnitCode(raw: String): String = raw.trim().lowercase(Locale.ROOT)
    fun isValidUnitCode(normalized: String): Boolean = UNIT_CODE.matches(normalized)

    /** Lỗi của một đơn vị quy đổi (mã đã chuẩn hóa). Dùng chung cho thêm đơn vị và import CSV. */
    fun unitViolations(code: String, factor: Long?): List<FieldViolation> {
        val bad = ArrayList<FieldViolation>()
        if (!isValidUnitCode(code)) bad.add(FieldViolation("code", "1-20 ký tự chữ, số, '.', '_', '-' hoặc khoảng trắng, bắt đầu bằng chữ hoặc số"))
        if (factor == null) bad.add(FieldViolation("factor", "bắt buộc"))
        else if (factor < 2) bad.add(FieldViolation("factor", "phải >= 2 (hệ số 1 đã dành cho đơn vị gốc)"))
        return bad
    }
}

/**
 * SKU và đơn vị (OWNER, MANAGER ghi; mọi vai trò đọc, kiểm ở SecurityConfig).
 * - D1: tạo SKU sinh luôn trong cùng transaction một dòng `sku_units` (code = base_unit, factor = 1). Hệ quả đã chấp nhận:
 *   `guard_sku` khóa `base_unit` và `track_expiry` ngay sau đó. Đơn vị thêm sau có factor >= 2, mã không trùng trong SKU, bất biến.
 * - Mã SKU bất biến; PUT không đổi code, baseUnit, trackExpiry.
 * - NCC không hoạt động không được gán mới cho SKU (giữ nguyên NCC cũ đã khóa thì được).
 * - Không xóa; khóa SKU là vô hiệu. Thao tác không đổi gì trả trạng thái hiện tại và không ghi audit.
 * Ghi bằng JPA (một transaction với audit bằng JdbcClient), đọc bằng JdbcClient.
 */
@Service
class SkuService(
    private val skus: SkuRepository,
    private val units: SkuUnitRepository,
    private val suppliers: SupplierRepository,
    private val jdbc: JdbcClient,
    private val audit: AuditService,
) {
    // ---------------------------------------------------------------- đọc

    @Transactional(readOnly = true)
    fun list(q: String?, category: String?, active: Boolean?, supplierId: Long?, page: Int, size: Int): PageResponse<SkuListItem> {
        val bad = Paging.violations(page, size)
        if (bad.isNotEmpty()) throw Problems.validation(bad)
        val where = ArrayList<String>()
        val params = LinkedHashMap<String, Any>()
        val needle = q?.trim().orEmpty()
        if (needle.isNotEmpty()) {
            where.add("(lower(code) LIKE :q ESCAPE '\\' OR lower(name) LIKE :q ESCAPE '\\')")
            params["q"] = "%" + SqlSupport.escapeLike(needle.lowercase()) + "%"
        }
        val cat = category?.trim().orEmpty()
        if (cat.isNotEmpty()) {
            where.add("lower(category) = :category")
            params["category"] = cat.lowercase()
        }
        if (active != null) {
            where.add("is_active = :active")
            params["active"] = active
        }
        if (supplierId != null) {
            where.add("supplier_id = :supplierId")
            params["supplierId"] = supplierId
        }
        val clause = if (where.isEmpty()) "" else " WHERE " + where.joinToString(" AND ")
        val total = SqlSupport.bind(jdbc.sql("SELECT count(*) FROM skus$clause"), params).query { rs, _ -> rs.getLong(1) }.single()
        val items = SqlSupport.bind(
            jdbc.sql("SELECT id, code, name, category, base_unit, track_expiry, min_stock, supplier_id, is_active FROM skus$clause ORDER BY code, id LIMIT :limit OFFSET :offset"),
            params + mapOf("limit" to size, "offset" to page.toLong() * size),
        ).query { rs, _ ->
            SkuListItem(
                rs.getLong("id"), rs.getString("code"), rs.getString("name"), rs.getString("category"), rs.getString("base_unit"),
                rs.getBoolean("track_expiry"), rs.getLong("min_stock"), rs.longOrNull("supplier_id"), rs.getBoolean("is_active"),
            )
        }.list()
        return PageResponse(items, page, size, total)
    }

    @Transactional(readOnly = true)
    fun get(id: Long): SkuDetail = find(id) ?: throw Problems.notFound("SKU")

    @Transactional(readOnly = true)
    fun unitsOf(id: Long): List<UnitView> {
        if (find(id) == null) throw Problems.notFound("SKU")
        return readUnits(id)
    }

    // ---------------------------------------------------------------- ghi

    @Transactional
    fun create(actor: AuthenticatedUser, req: CreateSkuRequest): SkuDetail {
        val code = SkuPolicy.normalizeSkuCode(req.code.orEmpty())
        val name = req.name.orEmpty().trim()
        val baseUnit = req.baseUnit.orEmpty()
        val minStock = req.minStock ?: 0L
        val reviewDays = req.reviewDays ?: 7
        val safetyDays = req.safetyDays ?: 2
        val expiryWarnDays = req.expiryWarnDays ?: 7
        val category = req.category?.trim()?.ifEmpty { null }

        val bad = violationsForNew(req)
        if (bad.isNotEmpty()) throw Problems.validation(bad)
        if (skus.findByCode(code) != null) throw Problems.conflict("SKU_CODE_TAKEN", "Mã SKU đã tồn tại", "Mã SKU này đã được sử dụng.")

        val e = SkuEntity()
        e.code = code
        e.name = name
        e.category = category
        e.baseUnit = baseUnit
        e.trackExpiry = req.trackExpiry!!
        e.minStock = minStock
        e.supplierId = req.supplierId
        e.leadTimeDays = req.leadTimeDays
        e.reviewDays = reviewDays
        e.safetyDays = safetyDays
        e.expiryWarnDays = expiryWarnDays
        e.shelfLifeDays = req.shelfLifeDays
        e.manualDailyUsage = req.manualDailyUsage
        e.orderPackQty = req.orderPackQty
        e.moqQty = req.moqQty
        val id = skus.saveAndFlush(e).id!!

        val base = SkuUnitEntity()
        base.skuId = id
        base.code = baseUnit
        base.factor = 1
        units.saveAndFlush(base)

        audit.record(actor.id, AuditAction.CREATE, AuditEntity.SKU, id, mapOf("code" to code, "baseUnit" to baseUnit, "trackExpiry" to e.trackExpiry))
        return get(id)
    }

    /**
     * Kiểm tra hình thức và tham chiếu của một SKU mới: không ghi gì, không kiểm trùng mã. Dùng chung cho [create] và import CSV.
     */
    @Transactional(readOnly = true)
    fun violationsForNew(req: CreateSkuRequest): List<FieldViolation> {
        val code = SkuPolicy.normalizeSkuCode(req.code.orEmpty())
        val name = req.name.orEmpty().trim()
        val category = req.category?.trim()?.ifEmpty { null }
        val bad = ArrayList<FieldViolation>()
        if (!SkuPolicy.isValidSkuCode(code)) bad.add(FieldViolation("code", "2-40 ký tự A-Z, 0-9, '.', '_', '-', bắt đầu bằng chữ hoặc số"))
        if (req.baseUnit.orEmpty() !in SkuPolicy.BASE_UNITS) bad.add(FieldViolation("baseUnit", "phải là g, ml hoặc piece"))
        if (req.trackExpiry == null) bad.add(FieldViolation("trackExpiry", "bắt buộc"))
        bad.addAll(
            validateCommon(
                name, category, req.minStock ?: 0L, req.leadTimeDays, req.reviewDays ?: 7, req.safetyDays ?: 2, req.expiryWarnDays ?: 7,
                req.shelfLifeDays, req.manualDailyUsage, req.orderPackQty, req.moqQty,
            ),
        )
        bad.addAll(checkSupplier(req.supplierId, null))
        return bad
    }

    @Transactional
    fun update(actor: AuthenticatedUser, id: Long, req: UpdateSkuRequest): SkuDetail {
        val name = req.name.orEmpty().trim()
        val category = req.category?.trim()?.ifEmpty { null }
        val bad = ArrayList<FieldViolation>()
        if (req.minStock == null) bad.add(FieldViolation("minStock", "bắt buộc"))
        if (req.reviewDays == null) bad.add(FieldViolation("reviewDays", "bắt buộc"))
        if (req.safetyDays == null) bad.add(FieldViolation("safetyDays", "bắt buộc"))
        if (req.expiryWarnDays == null) bad.add(FieldViolation("expiryWarnDays", "bắt buộc"))
        bad.addAll(validateCommon(name, category, req.minStock ?: 0, req.leadTimeDays, req.reviewDays ?: 7, req.safetyDays ?: 2, req.expiryWarnDays ?: 7, req.shelfLifeDays, req.manualDailyUsage, req.orderPackQty, req.moqQty))

        val e = skus.findById(id).orElseThrow { Problems.notFound("SKU") }
        bad.addAll(checkSupplier(req.supplierId, e.supplierId))
        if (bad.isNotEmpty()) throw Problems.validation(bad)

        val c = ChangeSet()
        c.track("name", e.name, name) { e.name = name }
        c.track("category", e.category, category) { e.category = category }
        c.track("minStock", e.minStock, req.minStock!!) { e.minStock = req.minStock!! }
        c.track("supplierId", e.supplierId, req.supplierId) { e.supplierId = req.supplierId }
        c.track("leadTimeDays", e.leadTimeDays, req.leadTimeDays) { e.leadTimeDays = req.leadTimeDays }
        c.track("reviewDays", e.reviewDays, req.reviewDays!!) { e.reviewDays = req.reviewDays!! }
        c.track("safetyDays", e.safetyDays, req.safetyDays!!) { e.safetyDays = req.safetyDays!! }
        c.track("expiryWarnDays", e.expiryWarnDays, req.expiryWarnDays!!) { e.expiryWarnDays = req.expiryWarnDays!! }
        c.track("shelfLifeDays", e.shelfLifeDays, req.shelfLifeDays) { e.shelfLifeDays = req.shelfLifeDays }
        c.track("manualDailyUsage", e.manualDailyUsage, req.manualDailyUsage) { e.manualDailyUsage = req.manualDailyUsage }
        c.track("orderPackQty", e.orderPackQty, req.orderPackQty) { e.orderPackQty = req.orderPackQty }
        c.track("moqQty", e.moqQty, req.moqQty) { e.moqQty = req.moqQty }
        if (!c.isEmpty()) {
            skus.saveAndFlush(e)
            audit.record(actor.id, AuditAction.UPDATE, AuditEntity.SKU, id, c.detail())
        }
        return get(id)
    }

    @Transactional
    fun setActive(actor: AuthenticatedUser, id: Long, active: Boolean): SkuDetail {
        val e = skus.findById(id).orElseThrow { Problems.notFound("SKU") }
        if (e.active != active) {
            e.active = active
            skus.saveAndFlush(e)
            audit.record(actor.id, if (active) AuditAction.ACTIVATE else AuditAction.DEACTIVATE, AuditEntity.SKU, id)
        }
        return get(id)
    }

    @Transactional
    fun addUnit(actor: AuthenticatedUser, id: Long, req: AddUnitRequest): SkuDetail {
        val code = SkuPolicy.normalizeUnitCode(req.code.orEmpty())
        val factor = req.factor
        val bad = SkuPolicy.unitViolations(code, factor)
        if (bad.isNotEmpty()) throw Problems.validation(bad)

        if (!skus.existsById(id)) throw Problems.notFound("SKU")
        val exists = jdbc.sql("SELECT count(*) FROM sku_units WHERE sku_id = :id AND code = :code").param("id", id).param("code", code)
            .query { rs, _ -> rs.getLong(1) }.single()
        if (exists > 0) throw Problems.conflict("UNIT_CODE_TAKEN", "Mã đơn vị đã tồn tại", "SKU này đã có đơn vị với mã đó (kể cả đơn vị gốc).")

        val u = SkuUnitEntity()
        u.skuId = id
        u.code = code
        u.factor = factor!!
        units.saveAndFlush(u)
        audit.record(actor.id, AuditAction.ADD_UNIT, AuditEntity.SKU, id, mapOf("unit" to code, "factor" to factor))
        return get(id)
    }

    // ---------------------------------------------------------------- nội bộ

    private fun validateCommon(
        name: String, category: String?, minStock: Long, leadTimeDays: Int?, reviewDays: Int, safetyDays: Int, expiryWarnDays: Int,
        shelfLifeDays: Int?, manualDailyUsage: BigDecimal?, orderPackQty: Long?, moqQty: Long?,
    ): List<FieldViolation> {
        val out = ArrayList<FieldViolation>()
        if (name.isEmpty() || name.length > MAX_NAME) out.add(FieldViolation("name", "từ 1 đến $MAX_NAME ký tự"))
        if (category != null && category.length > MAX_CATEGORY) out.add(FieldViolation("category", "tối đa $MAX_CATEGORY ký tự"))
        if (minStock < 0) out.add(FieldViolation("minStock", "phải >= 0"))
        if (leadTimeDays != null && leadTimeDays < 0) out.add(FieldViolation("leadTimeDays", "phải >= 0"))
        if (reviewDays < 1) out.add(FieldViolation("reviewDays", "phải >= 1"))
        if (safetyDays < 0) out.add(FieldViolation("safetyDays", "phải >= 0"))
        if (expiryWarnDays < 0) out.add(FieldViolation("expiryWarnDays", "phải >= 0"))
        if (shelfLifeDays != null && shelfLifeDays <= 0) out.add(FieldViolation("shelfLifeDays", "phải > 0"))
        if (manualDailyUsage != null) {
            val s = manualDailyUsage.stripTrailingZeros()
            if (manualDailyUsage.signum() < 0) out.add(FieldViolation("manualDailyUsage", "phải >= 0"))
            else if (maxOf(s.scale(), 0) > 3 || s.precision() - s.scale() > 15) out.add(FieldViolation("manualDailyUsage", "tối đa 3 chữ số thập phân và 15 chữ số nguyên"))
        }
        if (orderPackQty != null && orderPackQty <= 0) out.add(FieldViolation("orderPackQty", "phải > 0"))
        if (moqQty != null && moqQty <= 0) out.add(FieldViolation("moqQty", "phải > 0"))
        return out
    }

    /** NCC phải tồn tại; NCC không hoạt động chỉ được giữ nguyên (không gán mới). */
    private fun checkSupplier(supplierId: Long?, currentSupplierId: Long?): List<FieldViolation> {
        if (supplierId == null) return emptyList()
        val s = suppliers.findById(supplierId).orElse(null) ?: return listOf(FieldViolation("supplierId", "nhà cung cấp không tồn tại"))
        if (!s.active && supplierId != currentSupplierId) return listOf(FieldViolation("supplierId", "nhà cung cấp không hoạt động nên không gán mới được"))
        return emptyList()
    }

    private fun find(id: Long): SkuDetail? {
        val units = readUnits(id)
        return jdbc.sql(
            "SELECT id, code, name, category, base_unit, track_expiry, min_stock, supplier_id, lead_time_days, review_days, safety_days, " +
                "expiry_warn_days, shelf_life_days, manual_daily_usage, order_pack_qty, moq_qty, is_active, created_at FROM skus WHERE id = :id",
        ).param("id", id).query { rs, _ -> map(rs, units) }.optional().orElse(null)
    }

    private fun readUnits(id: Long): List<UnitView> =
        jdbc.sql("SELECT id, code, factor FROM sku_units WHERE sku_id = :id ORDER BY factor, code").param("id", id)
            .query { rs, _ -> UnitView(rs.getLong("id"), rs.getString("code"), rs.getLong("factor")) }.list()

    private fun map(rs: ResultSet, units: List<UnitView>) = SkuDetail(
        id = rs.getLong("id"),
        code = rs.getString("code"),
        name = rs.getString("name"),
        category = rs.getString("category"),
        baseUnit = rs.getString("base_unit"),
        trackExpiry = rs.getBoolean("track_expiry"),
        minStock = rs.getLong("min_stock"),
        supplierId = rs.longOrNull("supplier_id"),
        leadTimeDays = rs.intOrNull("lead_time_days"),
        reviewDays = rs.getInt("review_days"),
        safetyDays = rs.getInt("safety_days"),
        expiryWarnDays = rs.getInt("expiry_warn_days"),
        shelfLifeDays = rs.intOrNull("shelf_life_days"),
        manualDailyUsage = rs.getBigDecimal("manual_daily_usage"),
        orderPackQty = rs.longOrNull("order_pack_qty"),
        moqQty = rs.longOrNull("moq_qty"),
        active = rs.getBoolean("is_active"),
        createdAt = rs.getObject("created_at", OffsetDateTime::class.java).toString(),
        units = units,
    )

    companion object {
        const val MAX_NAME = 150
        const val MAX_CATEGORY = 60
    }
}
