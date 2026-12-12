package com.smartinventory.inventory

import com.smartinventory.common.Paging
import com.smartinventory.error.FieldViolation
import com.smartinventory.error.Problems
import java.math.BigDecimal
import java.time.LocalDate
import java.time.OffsetDateTime
import java.time.format.DateTimeParseException

// ---------------------------------------------------------------- bộ lọc đã kiểm tra

class StockQuery(
    val q: String?, val category: String?, val active: Boolean?, val belowMin: Boolean?,
    val hasStock: Boolean, val supplierId: Long?, val page: Int, val size: Int,
)

class LotQuery(
    val skuId: Long?, val statuses: List<String>, val hasStock: Boolean,
    val expiryFrom: LocalDate?, val expiryTo: LocalDate?, val page: Int, val size: Int,
)

class MovementQuery(
    val skuId: Long?, val lotId: Long?, val documentId: Long?, val types: List<String>,
    val from: OffsetDateTime?, val toExclusive: OffsetDateTime?, val page: Int, val size: Int,
)

// ---------------------------------------------------------------- kết quả

/**
 * Tồn theo SKU (đơn vị gốc). `quantity` = tổng mọi lô; `expiredQty` và `nearExpiryQty` là TỔNG SỐ LƯỢNG (không phải số lô) của lô
 * đã hết hạn và lô cận hạn (hai tập rời nhau nên không tính trùng); `availableQty = quantity - expiredQty` (BA 3.6: lô hết hạn
 * không tính vào tồn khả dụng; lô cận hạn vẫn khả dụng). `belowMin` = `minStock > 0` và `availableQty <= minStock` (BA 4.6: U <= M).
 */
class StockItem(
    val skuId: Long,
    val code: String,
    val name: String,
    val category: String?,
    val baseUnit: String,
    val active: Boolean,
    val trackExpiry: Boolean,
    val minStock: Long,
    val quantity: Long,
    val expiredQty: Long,
    val nearExpiryQty: Long,
    val availableQty: Long,
    val lotCount: Int,
    val belowMin: Boolean,
    val nearestExpiryDate: String?,
    val nearestDaysLeft: Long?,
)

/** Lô và số dư. `unitCost` null với STAFF. Lô không theo dõi hạn: `expiryDate`, `daysLeft` null, `expiryStatus` = NO_EXPIRY. */
class LotItem(
    val lotId: Long,
    val lotCode: String,
    val skuId: Long,
    val skuCode: String,
    val skuName: String,
    val active: Boolean,
    val baseUnit: String,
    val expiryDate: String?,
    val daysLeft: Long?,
    val expiryStatus: String,
    val quantity: Long,
    val unitCost: BigDecimal?,
)

/** Biến động sổ cái (chỉ đọc). Không có giá nhập. */
class MovementItem(
    val id: Long,
    val documentId: Long,
    val docType: String,
    val skuId: Long,
    val lotId: Long,
    val lotCode: String,
    val qtyDelta: Long,
    val occurredAt: String,
    val createdAt: String,
    val createdBy: UserRef,
)

/** Trạng thái hạn dùng, dùng chung `ExpiryRules`. Ngày còn lại 0 (đúng ngày hạn) vẫn CHƯA hết hạn. */
object ExpiryStatus {
    const val EXPIRED = "EXPIRED"
    const val NEAR = "NEAR"
    const val OK = "OK"
    const val NO_EXPIRY = "NO_EXPIRY"
    val ALL: Set<String> = linkedSetOf(OK, NEAR, EXPIRED, NO_EXPIRY)

    fun of(expiry: LocalDate?, today: LocalDate, warnDays: Int): String = when {
        expiry == null -> NO_EXPIRY
        ExpiryRules.isExpired(expiry, today) -> EXPIRED
        ExpiryRules.isNearExpiry(expiry, today, warnDays) -> NEAR
        else -> OK
    }

    fun daysLeft(expiry: LocalDate?, today: LocalDate): Long? = expiry?.let { ExpiryRules.daysLeft(it, today) }
}

// ---------------------------------------------------------------- kiểm tra tham số (thuần)

/** Mọi tham số nhận dạng chuỗi: lỗi định dạng luôn là 422 VALIDATION_FAILED, gom theo từng trường. */
object InventoryQueryParser {
    const val MAX_TEXT = 100

    fun stock(
        q: String?, category: String?, active: String?, belowMin: String?, hasStock: String?, supplierId: String?, page: String?, size: String?,
    ): StockQuery {
        val v = ArrayList<FieldViolation>()
        val text = P.text("q", q, v)
        val cat = P.text("category", category, v)
        val act = P.bool("active", active, v)
        val below = P.bool("belowMin", belowMin, v)
        val has = P.bool("hasStock", hasStock, v)
        val sup = P.id("supplierId", supplierId, v)
        val (pg, sz) = P.paging(page, size, v)
        if (v.isNotEmpty()) throw Problems.validation(v)
        return StockQuery(text, cat, act, below, has ?: true, sup, pg!!, sz!!)
    }

    fun lots(skuId: String?, status: String?, hasStock: String?, from: String?, to: String?, page: String?, size: String?): LotQuery {
        val v = ArrayList<FieldViolation>()
        val sku = P.id("skuId", skuId, v)
        val statuses = P.enumList("status", status, ExpiryStatus.ALL, v)
        val has = P.bool("hasStock", hasStock, v)
        val f = P.date("from", from, v)
        val t = P.date("to", to, v)
        if (f != null && t != null && f.isAfter(t)) v.add(FieldViolation("from", "không được sau to"))
        val (pg, sz) = P.paging(page, size, v)
        if (v.isNotEmpty()) throw Problems.validation(v)
        return LotQuery(sku, statuses, has ?: true, f, t, pg!!, sz!!)
    }

    /** Sổ cái có thể rất lớn: bắt buộc ít nhất một điều kiện `skuId`, `lotId`, `documentId` hoặc `from`/`to` (chỉ `type` là chưa đủ). */
    fun movements(
        skuId: String?, lotId: String?, documentId: String?, type: String?, from: String?, to: String?, page: String?, size: String?,
    ): MovementQuery {
        val v = ArrayList<FieldViolation>()
        val sku = P.id("skuId", skuId, v)
        val lot = P.id("lotId", lotId, v)
        val doc = P.id("documentId", documentId, v)
        val types = P.enumList("type", type, DocumentListParser.TYPES, v)
        val f = P.date("from", from, v)
        val t = P.date("to", to, v)
        if (f != null && t != null && f.isAfter(t)) v.add(FieldViolation("from", "không được sau to"))
        val (pg, sz) = P.paging(page, size, v)
        if (v.isEmpty() && skuId == null && lotId == null && documentId == null && from == null && to == null) {
            v.add(FieldViolation("filter", "cần ít nhất một điều kiện: skuId, lotId, documentId hoặc from/to"))
        }
        if (v.isNotEmpty()) throw Problems.validation(v)
        return MovementQuery(
            sku, lot, doc, types,
            f?.atStartOfDay(ExpiryRules.ZONE)?.toOffsetDateTime(), t?.plusDays(1)?.atStartOfDay(ExpiryRules.ZONE)?.toOffsetDateTime(),
            pg!!, sz!!,
        )
    }

    /** `internal`: dùng chung với `AlertQueryParser` (3.5.1). */
    internal object P {
        fun text(field: String, raw: String?, v: MutableList<FieldViolation>): String? {
            if (raw == null) return null
            val t = raw.trim()
            if (t.isEmpty() || t.length > MAX_TEXT) {
                v.add(FieldViolation(field, "phải có 1-$MAX_TEXT ký tự"))
                return null
            }
            return t
        }

        fun bool(field: String, raw: String?, v: MutableList<FieldViolation>): Boolean? {
            if (raw == null) return null
            return when (raw.trim().lowercase()) {
                "true" -> true
                "false" -> false
                else -> {
                    v.add(FieldViolation(field, "phải là true hoặc false"))
                    null
                }
            }
        }

        fun id(field: String, raw: String?, v: MutableList<FieldViolation>): Long? {
            if (raw == null) return null
            val n = raw.trim().toLongOrNull()
            if (n == null || n < 1) {
                v.add(FieldViolation(field, "phải là số nguyên dương"))
                return null
            }
            return n
        }

        fun date(field: String, raw: String?, v: MutableList<FieldViolation>): LocalDate? {
            if (raw == null) return null
            return try {
                LocalDate.parse(raw.trim())
            } catch (e: DateTimeParseException) {
                v.add(FieldViolation(field, "phải là ngày dạng yyyy-MM-dd"))
                null
            }
        }

        fun enumList(field: String, raw: String?, allowed: Set<String>, v: MutableList<FieldViolation>): List<String> {
            if (raw == null) return emptyList()
            val out = LinkedHashSet<String>()
            for (part in raw.split(',')) {
                val t = part.trim().uppercase()
                if (t.isEmpty() || t !in allowed) {
                    v.add(FieldViolation(field, "'${part.trim()}' không hợp lệ; chấp nhận: ${allowed.joinToString(", ")}"))
                    return emptyList()
                }
                out.add(t)
            }
            return out.toList()
        }

        fun paging(page: String?, size: String?, v: MutableList<FieldViolation>): Pair<Int?, Int?> {
            val pg = if (page == null) 0 else page.trim().toIntOrNull().also { if (it == null) v.add(FieldViolation("page", "phải là số nguyên")) }
            val sz = if (size == null) DocumentListParser.DEFAULT_SIZE else size.trim().toIntOrNull().also { if (it == null) v.add(FieldViolation("size", "phải là số nguyên")) }
            if (pg != null && sz != null) v.addAll(Paging.violations(pg, sz))
            return Pair(pg, sz)
        }
    }
}
