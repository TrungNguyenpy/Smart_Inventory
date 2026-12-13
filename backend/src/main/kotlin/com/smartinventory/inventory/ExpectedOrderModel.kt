package com.smartinventory.inventory

import com.smartinventory.error.FieldViolation
import com.smartinventory.error.Problems
import java.math.BigDecimal
import java.security.MessageDigest
import java.time.LocalDate
import java.time.format.DateTimeParseException
import java.util.UUID

/** Request thô (trường nullable: thiếu trường được báo 422 theo từng trường). */
class ExpectedOrderRequest {
    var requestId: String? = null
    var skuId: Long? = null
    var unitId: Long? = null
    var enteredQty: BigDecimal? = null
    var expectedDate: String? = null
}

class RescheduleRequest {
    var expectedDate: String? = null
}

class CreateOrderCommand(val requestId: UUID, val skuId: Long, val unitId: Long, val enteredQty: BigDecimal, val expectedDate: LocalDate)

class ExpectedOrderQuery(val statuses: List<String>, val skuId: Long?, val overdue: Boolean?, val page: Int, val size: Int)

/** Kiểm tra hình thức (không chạm database). Ngày "không trước hôm nay" kiểm ở service, SAU khi xét gửi lại. */
object ExpectedOrderParser {
    val STATUSES: Set<String> = linkedSetOf("OPEN", "CLOSED")
    private val UUID_FORMAT = Regex("^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$")
    private val DATE_FORMAT = Regex("^\\d{4}-\\d{2}-\\d{2}$")

    fun parseCreate(req: ExpectedOrderRequest): CreateOrderCommand {
        val v = ArrayList<FieldViolation>()
        val raw = req.requestId?.trim()
        var rid: UUID? = null
        if (raw.isNullOrEmpty()) {
            v.add(FieldViolation("requestId", "bắt buộc (UUID)"))
        } else if (!UUID_FORMAT.matches(raw)) {
            v.add(FieldViolation("requestId", "phải là UUID"))
        } else {
            rid = UUID.fromString(raw)
        }
        val skuId = positive("skuId", req.skuId, v)
        val unitId = positive("unitId", req.unitId, v)
        val qty = req.enteredQty
        if (qty == null) {
            v.add(FieldViolation("enteredQty", "bắt buộc"))
        } else if (qty.signum() <= 0) {
            v.add(FieldViolation("enteredQty", "phải lớn hơn 0"))
        } else {
            QuantityMath.precisionProblem(qty)?.let { v.add(FieldViolation("enteredQty", it)) }
        }
        val date = date(req.expectedDate, v)
        if (v.isNotEmpty()) throw Problems.validation(v)
        return CreateOrderCommand(rid!!, skuId!!, unitId!!, qty!!, date!!)
    }

    fun parseReschedule(req: RescheduleRequest): LocalDate {
        val v = ArrayList<FieldViolation>()
        val date = date(req.expectedDate, v)
        if (v.isNotEmpty()) throw Problems.validation(v)
        return date!!
    }

    fun parseQuery(status: String?, skuId: String?, overdue: String?, page: String?, size: String?): ExpectedOrderQuery {
        val v = ArrayList<FieldViolation>()
        val statuses = InventoryQueryParser.P.enumList("status", status, STATUSES, v)
        val sku = InventoryQueryParser.P.id("skuId", skuId, v)
        val late = InventoryQueryParser.P.bool("overdue", overdue, v)
        val (pg, sz) = InventoryQueryParser.P.paging(page, size, v)
        if (v.isNotEmpty()) throw Problems.validation(v)
        return ExpectedOrderQuery(statuses, sku, late, pg!!, sz!!)
    }

    private fun positive(field: String, value: Long?, v: MutableList<FieldViolation>): Long? {
        if (value == null) v.add(FieldViolation(field, "bắt buộc"))
        else if (value < 1) v.add(FieldViolation(field, "phải là số nguyên dương"))
        return value
    }

    private fun date(raw: String?, v: MutableList<FieldViolation>): LocalDate? {
        val s = raw?.trim()
        if (s.isNullOrEmpty()) {
            v.add(FieldViolation("expectedDate", "bắt buộc (yyyy-MM-dd)"))
            return null
        }
        if (DATE_FORMAT.matches(s)) {
            try {
                return LocalDate.parse(s)
            } catch (e: DateTimeParseException) {
                // rơi xuống báo lỗi chung
            }
        }
        v.add(FieldViolation("expectedDate", "phải có dạng yyyy-MM-dd"))
        return null
    }
}

/** `payload_hash` của lệnh tạo đơn, cùng kiểu `v1:` + SHA-256 như phiếu kho. Người tạo so riêng bằng `created_by`. */
object ExpectedOrderPayload {
    fun canonicalJson(c: CreateOrderCommand): String =
        "{\"v\":1,\"type\":\"EXPECTED_ORDER\",\"skuId\":${c.skuId},\"unitId\":${c.unitId}," +
            "\"enteredQty\":\"${QuantityMath.plain(c.enteredQty)}\",\"expectedDate\":\"${c.expectedDate}\"}"

    fun hash(c: CreateOrderCommand): String {
        val digest = MessageDigest.getInstance("SHA-256").digest(canonicalJson(c).toByteArray(Charsets.UTF_8))
        return "v1:" + digest.joinToString("") { "%02x".format(it.toInt() and 0xff) }
    }
}

class ExpectedOrderSku(val id: Long, val code: String, val name: String, val baseUnit: String, val active: Boolean)

/** Số lượng theo đơn vị gốc. `remainingQty` = max(0, đặt - đã nhận); chỉ đơn OPEN mới được tính vào O. */
class ExpectedOrderView(
    val id: Long,
    val sku: ExpectedOrderSku,
    val orderedQty: Long,
    val receivedQty: Long,
    val remainingQty: Long,
    val expectedDate: String,
    val status: String,
    val overdue: Boolean,
    val createdBy: UserRef,
    val createdAt: String,
)

/** [replayed]: không ghi gì (gửi lại lệnh tạo, dời về đúng ngày hiện tại, đóng đơn đã đóng). */
class ExpectedOrderOutcome(val order: ExpectedOrderView, val replayed: Boolean)
