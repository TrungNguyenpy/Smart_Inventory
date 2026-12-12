package com.smartinventory.inventory

import com.smartinventory.audit.MiniJson
import com.smartinventory.common.Paging
import com.smartinventory.error.FieldViolation
import com.smartinventory.error.Problems
import java.math.BigDecimal
import java.math.BigInteger
import java.math.RoundingMode
import java.security.MessageDigest
import java.util.UUID

/** `POST /api/stocktakes`: tạo đợt kiểm kê DRAFT cho một tập SKU. */
class StocktakeCreateRequest {
    var requestId: String? = null
    var reason: String? = null
    var skuIds: List<Long?>? = null
}

/** `POST /api/stocktakes/{id}/counts`: ghi một lần đếm (hoặc đếm lại) của một lô. Số đếm 0 là số đếm hợp lệ, khác với chưa đếm. */
class StocktakeCountRequest {
    var requestId: String? = null
    var lotId: Long? = null
    var unitId: Long? = null
    var enteredQty: BigDecimal? = null
    var note: String? = null
}

/** [skuIds] giữ thứ tự gửi lên (để báo lỗi theo chỉ số); [sortedSkuIds] là dạng chuẩn dùng cho khóa và hash. */
class StocktakeCreateCommand(val requestId: UUID, val reason: String, val skuIds: List<Long>) {
    val sortedSkuIds: List<Long> = skuIds.sorted()
}

class StocktakeCountCommand(
    val requestId: UUID,
    val stocktakeId: Long,
    val lotId: Long,
    val unitId: Long,
    val enteredQty: BigDecimal,
    val note: String?,
)

/** Bộ lọc đã kiểm tra của `GET /api/stocktakes/{id}`. */
class StocktakeViewQuery(val counted: Boolean?, val skuId: Long?, val hasVariance: Boolean?, val page: Int, val size: Int)

/** Bộ lọc đã kiểm tra của `GET /api/stocktakes/{id}/counts`. */
class StocktakeHistoryQuery(val lotId: Long?, val page: Int, val size: Int)

/** Kiểm tra hình thức request kiểm kê (không chạm DB). Lỗi: 422 VALIDATION_FAILED theo từng trường. */
object StocktakeRequestParser {
    const val MAX_SKUS = 200
    const val MAX_LINES = 2000
    const val MIN_NOTE = 3
    const val MAX_NOTE = 200
    const val DEFAULT_SIZE = 50

    fun parseCreate(req: StocktakeCreateRequest): StocktakeCreateCommand {
        val v = ArrayList<FieldViolation>()
        val rid = IssueRequestParser.parseRequestId(req.requestId, v)
        val reason = ReversalRequestParser.reason("reason", req.reason, v)
        val raw = req.skuIds
        val ids = ArrayList<Long>()
        if (raw == null || raw.isEmpty()) {
            v.add(FieldViolation("skuIds", "cần từ 1 đến $MAX_SKUS SKU"))
        } else if (raw.size > MAX_SKUS) {
            v.add(FieldViolation("skuIds", "tối đa $MAX_SKUS SKU mỗi đợt (đã gửi ${raw.size}); chia thành nhiều đợt"))
        } else {
            val seen = HashSet<Long>()
            raw.forEachIndexed { i, id ->
                when {
                    id == null -> v.add(FieldViolation("skuIds[$i]", "bắt buộc"))
                    id < 1 -> v.add(FieldViolation("skuIds[$i]", "phải là số nguyên dương"))
                    !seen.add(id) -> v.add(FieldViolation("skuIds[$i]", "trùng SKU $id"))
                    else -> ids.add(id)
                }
            }
        }
        if (v.isNotEmpty()) throw Problems.validation(v)
        return StocktakeCreateCommand(rid!!, reason!!, ids)
    }

    fun parseCount(stocktakeId: Long, req: StocktakeCountRequest): StocktakeCountCommand {
        val v = ArrayList<FieldViolation>()
        val rid = IssueRequestParser.parseRequestId(req.requestId, v)
        val lot = req.lotId
        if (lot == null) v.add(FieldViolation("lotId", "bắt buộc")) else if (lot < 1) v.add(FieldViolation("lotId", "phải là số nguyên dương"))
        val unit = req.unitId
        if (unit == null) v.add(FieldViolation("unitId", "bắt buộc")) else if (unit < 1) v.add(FieldViolation("unitId", "phải là số nguyên dương"))
        val qty = req.enteredQty
        if (qty == null) {
            v.add(FieldViolation("enteredQty", "bắt buộc (0 là số đếm hợp lệ)"))
        } else if (qty.signum() < 0) {
            v.add(FieldViolation("enteredQty", "không được âm"))
        } else {
            QuantityMath.precisionProblem(qty)?.let { v.add(FieldViolation("enteredQty", it)) }
        }
        val note = req.note?.trim()?.ifEmpty { null }
        if (note != null && (note.length < MIN_NOTE || note.length > MAX_NOTE)) v.add(FieldViolation("note", "dài $MIN_NOTE-$MAX_NOTE ký tự"))
        if (v.isNotEmpty()) throw Problems.validation(v)
        return StocktakeCountCommand(rid!!, stocktakeId, lot!!, unit!!, qty!!, note)
    }

    fun parseView(counted: String?, skuId: String?, hasVariance: String?, page: String?, size: String?): StocktakeViewQuery {
        val v = ArrayList<FieldViolation>()
        val c = bool("counted", counted, v)
        val s = id("skuId", skuId, v)
        val hv = bool("hasVariance", hasVariance, v)
        val (pg, sz) = paging(page, size, v)
        if (v.isNotEmpty()) throw Problems.validation(v)
        return StocktakeViewQuery(c, s, hv, pg, sz)
    }

    fun parseHistory(lotId: String?, page: String?, size: String?): StocktakeHistoryQuery {
        val v = ArrayList<FieldViolation>()
        val l = id("lotId", lotId, v)
        val (pg, sz) = paging(page, size, v)
        if (v.isNotEmpty()) throw Problems.validation(v)
        return StocktakeHistoryQuery(l, pg, sz)
    }

    /** Số đếm quy về đơn vị gốc. 0 hợp lệ; số không nguyên sau quy đổi hoặc vượt phạm vi bị từ chối (không làm tròn). */
    fun baseQty(entered: BigDecimal, factor: Long): BaseQty =
        if (entered.signum() == 0) BaseQty.Ok(0L) else QuantityMath.toBaseQty(entered, factor)

    private fun bool(field: String, raw: String?, v: MutableList<FieldViolation>): Boolean? {
        if (raw == null) return null
        return when (raw.trim().lowercase()) {
            "true" -> true
            "false" -> false
            else -> { v.add(FieldViolation(field, "phải là true hoặc false")); null }
        }
    }

    private fun id(field: String, raw: String?, v: MutableList<FieldViolation>): Long? {
        if (raw == null) return null
        val n = raw.trim().toLongOrNull()
        if (n == null || n < 1) { v.add(FieldViolation(field, "phải là số nguyên dương")); return null }
        return n
    }

    private fun paging(page: String?, size: String?, v: MutableList<FieldViolation>): Pair<Int, Int> {
        val pg = page?.trim()?.toIntOrNull()
        val sz = size?.trim()?.toIntOrNull()
        if (page != null && pg == null) v.add(FieldViolation("page", "phải là số nguyên"))
        if (size != null && sz == null) v.add(FieldViolation("size", "phải là số nguyên"))
        val p = if (page == null) 0 else pg
        val s = if (size == null) DEFAULT_SIZE else sz
        if (p != null && s != null) v.addAll(Paging.violations(p, s))
        return Pair(p ?: 0, s ?: DEFAULT_SIZE)
    }
}

/** Quy tắc tính độ lệch và ghi chú bắt buộc (BA 3.5: "Lệch > 10% hoặc cả lô: yêu cầu ghi chú"). */
object StocktakeRules {
    /** Ngưỡng lệch phần trăm: lệch đúng 10% KHÔNG cần ghi chú, trên 10% thì cần. */
    const val NOTE_THRESHOLD_PERCENT = 10L

    fun variance(counted: Long, system: Long): Long = counted - system

    /** Phần trăm lệch so với tồn hệ thống (2 chữ số thập phân); null nếu tồn hệ thống bằng 0. */
    fun variancePercent(counted: Long, system: Long): BigDecimal? {
        if (system == 0L) return null
        return BigDecimal.valueOf(counted - system).multiply(BigDecimal.valueOf(100)).divide(BigDecimal.valueOf(system), 2, RoundingMode.HALF_UP)
    }

    /**
     * Cần ghi chú khi: đếm 0 trong khi tồn > 0 (cả lô), tồn = 0 mà đếm > 0, hoặc |đếm - tồn| > 10% tồn.
     * Số học bằng BigInteger (không tràn, không làm tròn).
     */
    fun noteRequired(counted: Long, system: Long): Boolean {
        if (counted == system) return false
        if (counted == 0L || system == 0L) return true
        val diff = BigInteger.valueOf(counted).subtract(BigInteger.valueOf(system)).abs()
        return diff.multiply(BigInteger.valueOf(100)) > BigInteger.valueOf(system).multiply(BigInteger.valueOf(NOTE_THRESHOLD_PERCENT))
    }
}

/** `payload_hash` của yêu cầu tạo đợt (`v1:` + SHA-256 của JSON chuẩn hóa). Không gồm requestId; actor được so riêng. */
object StocktakePayload {
    const val DOC_TYPE = "STOCKTAKE"
    const val OP_CREATE = "STOCKTAKE_CREATE"

    fun canonicalCreate(cmd: StocktakeCreateCommand): String =
        MiniJson.write(linkedMapOf("v" to 1, "op" to OP_CREATE, "reason" to cmd.reason, "skuIds" to cmd.sortedSkuIds))

    fun hashCreate(cmd: StocktakeCreateCommand): String {
        val digest = MessageDigest.getInstance("SHA-256").digest(canonicalCreate(cmd).toByteArray(Charsets.UTF_8))
        val hex = StringBuilder(digest.size * 2)
        digest.forEach { hex.append(String.format("%02x", it.toInt() and 0xff)) }
        return "${PayloadCanonicalizer.VERSION}:$hex"
    }
}

/** Tên audit của kiểm kê (entity_type `document`). `STOCKTAKE_COUNT.detail.note` là nguồn lịch sử ghi chú của từng lần đếm. */
object StocktakeAudit {
    const val CREATE = "STOCKTAKE_CREATE"
    const val COUNT = "STOCKTAKE_COUNT"
}

// ---------------------------------------------------------------- view

class StocktakeSkuRef(val id: Long, val code: String, val name: String, val baseUnit: String)
class StocktakeLotRef(val id: Long, val code: String, val expiryDate: String?)

/**
 * Một dòng kiểm kê. `systemQty`, `countedQty`, `variance`, `variancePercent`, `countedAt`, `countedBy` đều null khi chưa đếm (chưa đếm khác đếm được 0).
 * `note` là ghi chú CỦA LẦN ĐẾM HIỆN TẠI (lấy từ audit `STOCKTAKE_COUNT` của lần đếm đó); lần đếm lại không gửi note thì `note` = null,
 * ghi chú các lần trước xem ở API lịch sử. `currentQty` là tồn hiện tại để tham khảo, KHÔNG dùng để tính `variance`.
 */
class StocktakeLineView(
    val id: Long,
    val sku: StocktakeSkuRef,
    val lot: StocktakeLotRef,
    val systemQty: Long?,
    val countedQty: Long?,
    val variance: Long?,
    val variancePercent: BigDecimal?,
    val countedAt: String?,
    val countedBy: UserRef?,
    val note: String?,
    val countCount: Int,
    val currentQty: Long,
)

class StocktakeSummary(val lines: Long, val counted: Long, val uncounted: Long, val withVariance: Long)

/** Lô còn tồn thuộc SKU trong phạm vi nhưng chưa có dòng (phát sinh sau khi tạo đợt). Cách xử lý khi duyệt do 3.4.3 quyết định. */
class UnlistedLotView(val sku: StocktakeSkuRef, val lot: StocktakeLotRef, val currentQty: Long)

/**
 * Chi tiết đợt. `unlistedLots` tối đa [UNLISTED_LIMIT] lô (sắp theo mã SKU rồi id lô), `unlistedTotal` là tổng số thật;
 * chỉ tính khi đợt còn DRAFT (đợt đã hủy: rỗng và 0).
 */
class StocktakeView(
    val id: Long,
    val status: String,
    val reason: String?,
    val locationCode: String,
    val createdAt: String,
    val createdBy: UserRef,
    val summary: StocktakeSummary,
    val lines: com.smartinventory.common.PageResponse<StocktakeLineView>,
    val unlistedLots: List<UnlistedLotView>,
    val unlistedTotal: Long,
    val unlistedLimit: Int,
) {
    companion object {
        const val UNLISTED_LIMIT = 100
    }
}

/**
 * Một lần đếm (bản chụp, bất biến). `superseded` = đã có lần đếm mới hơn trên cùng dòng. Phản hồi gửi lại (replay) của một lần đếm cũ
 * là CHÍNH bản chụp này, không phải trạng thái hiện tại của dòng.
 */
class StocktakeCountView(
    val id: Long,
    val lineId: Long,
    val stocktakeId: Long,
    val sku: StocktakeSkuRef,
    val lot: StocktakeLotRef,
    val countedQty: Long,
    val systemQty: Long,
    val variance: Long,
    val variancePercent: BigDecimal?,
    val countedAt: String,
    val countedBy: UserRef,
    val note: String?,
    val source: String,
    val superseded: Boolean,
)
