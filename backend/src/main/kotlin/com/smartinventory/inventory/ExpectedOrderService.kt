package com.smartinventory.inventory

import com.smartinventory.audit.AuditService
import com.smartinventory.common.PageResponse
import com.smartinventory.common.SqlSupport
import com.smartinventory.error.ApiException
import com.smartinventory.error.FieldViolation
import com.smartinventory.error.Problems
import com.smartinventory.security.AuthenticatedUser
import com.smartinventory.user.Role
import org.springframework.http.HttpStatus
import org.springframework.jdbc.core.simple.JdbcClient
import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Transactional
import java.sql.ResultSet
import java.time.LocalDate
import java.time.OffsetDateTime

/**
 * Đơn đã đặt (3.5.3a). Không sinh `stock_movements`, không đổi `stock_balances`: đơn chỉ ảnh hưởng O của gợi ý nhập.
 *
 * Tạo đơn: khóa `requestId` (CÙNG khóa với mọi nghiệp vụ kho) -> đọc lại actor -> tra đơn theo `request_id` (gửi lại) -> tra
 * `idempotency_keys`, `stocktake_count_history` (chéo) -> khóa SKU -> kiểm dữ liệu -> chèn, audit.
 * Dời ngày, đóng: khóa dòng đơn -> đọc lại actor -> kiểm trạng thái MỚI NHẤT -> ghi, audit. Lệnh không đổi gì thì không audit.
 * Mỗi lần thử là một transaction mới ([DeadlockRetry]); lớp không có @Transactional ở mức lớp.
 */
@Service
class ExpectedOrderService(
    private val retry: DeadlockRetry,
    private val jdbc: JdbcClient,
    private val idem: IdempotencyService,
    private val actors: ActorGuard,
    private val audit: AuditService,
    private val inventory: InventoryQueryService,
) {
    fun create(actor: AuthenticatedUser, req: ExpectedOrderRequest): ExpectedOrderOutcome {
        val cmd = ExpectedOrderParser.parseCreate(req)
        val hash = ExpectedOrderPayload.hash(cmd)
        return retry.run { executeCreate(actor.id, cmd, hash) }
    }

    fun reschedule(actor: AuthenticatedUser, id: Long, req: RescheduleRequest): ExpectedOrderOutcome {
        val date = ExpectedOrderParser.parseReschedule(req)
        return retry.run { executeReschedule(actor.id, id, date) }
    }

    fun close(actor: AuthenticatedUser, id: Long): ExpectedOrderOutcome = retry.run { executeClose(actor.id, id) }

    @Transactional(readOnly = true)
    fun list(q: ExpectedOrderQuery): PageResponse<ExpectedOrderView> {
        val today = inventory.today()
        val w = ArrayList<String>()
        val p = LinkedHashMap<String, Any>()
        if (q.statuses.isNotEmpty()) { w.add("o.status IN (:statuses)"); p["statuses"] = q.statuses }
        q.skuId?.let { w.add("o.sku_id = :skuId"); p["skuId"] = it }
        q.overdue?.let {
            w.add((if (it) "" else "NOT ") + "(o.status = 'OPEN' AND o.received_qty < o.ordered_qty AND o.expected_date < CAST(:today AS date))")
            p["today"] = today
        }
        val where = if (w.isEmpty()) "" else " WHERE " + w.joinToString(" AND ")
        val total = SqlSupport.bind(jdbc.sql("SELECT count(*) FROM expected_orders o$where"), p).query { rs, _ -> rs.getLong(1) }.single()
        val items = SqlSupport.bind(
            jdbc.sql("$SELECT$where ORDER BY (o.status = 'OPEN') DESC, o.expected_date, o.id LIMIT :limit OFFSET :offset"),
            p + mapOf("limit" to q.size, "offset" to q.page.toLong() * q.size),
        ).query { rs, _ -> view(rs, today) }.list()
        return PageResponse(items, q.page, q.size, total)
    }

    @Transactional(readOnly = true)
    fun get(id: Long): ExpectedOrderView = find(id, inventory.today())

    // ------------------------------------------------------------ ghi

    private fun executeCreate(actorId: Long, cmd: CreateOrderCommand, hash: String): ExpectedOrderOutcome {
        idem.lock(cmd.requestId)
        val me = writer(actorId)
        val today = inventory.today()

        // Gửi lại xét TRƯỚC mọi kiểm tra dữ liệu: ngày đã qua hoặc SKU đã vô hiệu sau đó vẫn trả đơn đã tạo.
        val prior = jdbc.sql("SELECT id, created_by, payload_hash FROM expected_orders WHERE request_id = CAST(:rid AS uuid)")
            .param("rid", cmd.requestId.toString())
            .query { rs, _ -> Triple(rs.getLong("id"), rs.getLong("created_by"), rs.getString("payload_hash")) }
            .optional().orElse(null)
        if (prior != null) {
            if (prior.second != me.id || prior.third != hash) throw requestIdConflict()
            return ExpectedOrderOutcome(find(prior.first, today), true)
        }
        if (idem.find(cmd.requestId) != null) throw requestIdConflict()

        val active = jdbc.sql("SELECT is_active FROM skus WHERE id = :id FOR NO KEY UPDATE").param("id", cmd.skuId)
            .query { rs, _ -> rs.getBoolean(1) }.optional().orElse(null)
            ?: throw Problems.validation(listOf(FieldViolation("skuId", "SKU không tồn tại")))
        if (!active) {
            throw ApiException(HttpStatus.UNPROCESSABLE_CONTENT, "SKU_INACTIVE", "SKU đã bị vô hiệu", "Không ghi đơn đặt cho SKU đã bị vô hiệu.")
        }
        val factor = jdbc.sql("SELECT factor FROM sku_units WHERE id = :id AND sku_id = :sku").param("id", cmd.unitId).param("sku", cmd.skuId)
            .query { rs, _ -> rs.getLong(1) }.optional().orElse(null)
            ?: throw Problems.validation(listOf(FieldViolation("unitId", "đơn vị không tồn tại hoặc không thuộc SKU")))
        requireNotPast(cmd.expectedDate, today)
        val base = when (val b = QuantityMath.toBaseQty(cmd.enteredQty, factor)) {
            is BaseQty.Ok -> b.value
            BaseQty.NotIntegral -> throw Problems.validation(listOf(FieldViolation("enteredQty", "quy đổi ra số lẻ của đơn vị gốc, không làm tròn")))
            BaseQty.OutOfRange -> throw Problems.validation(listOf(FieldViolation("enteredQty", "số lượng quy đổi vượt phạm vi cho phép")))
        }

        val id = jdbc.sql(
            "INSERT INTO expected_orders(sku_id, ordered_qty, expected_date, created_by, request_id, payload_hash) " +
                "VALUES (:sku, :qty, CAST(:date AS date), :by, CAST(:rid AS uuid), :hash) RETURNING id",
        )
            .param("sku", cmd.skuId).param("qty", base).param("date", cmd.expectedDate).param("by", me.id)
            .param("rid", cmd.requestId.toString()).param("hash", hash)
            .query { rs, _ -> rs.getLong(1) }.single()
        audit.record(
            me.id, "EXPECTED_ORDER_CREATE", ENTITY, id,
            linkedMapOf("skuId" to cmd.skuId, "orderedQty" to base, "expectedDate" to cmd.expectedDate.toString(), "request_id" to cmd.requestId.toString()),
        )
        return ExpectedOrderOutcome(find(id, today), false)
    }

    private class Locked(val status: String, val expectedDate: LocalDate, val orderedQty: Long, val receivedQty: Long)

    /** Khóa dòng đơn (chờ lệnh khác đang đổi đơn), rồi mới đọc lại quyền; READ COMMITTED nên giá trị trả về là bản mới nhất. */
    private fun lockOrder(id: Long): Locked? =
        jdbc.sql("SELECT status, expected_date, ordered_qty, received_qty FROM expected_orders WHERE id = :id FOR NO KEY UPDATE")
            .param("id", id)
            .query { rs, _ -> Locked(rs.getString("status"), rs.getObject("expected_date", LocalDate::class.java), rs.getLong("ordered_qty"), rs.getLong("received_qty")) }
            .optional().orElse(null)

    private fun executeReschedule(actorId: Long, id: Long, date: LocalDate): ExpectedOrderOutcome {
        val locked = lockOrder(id)
        val me = writer(actorId)
        val today = inventory.today()
        val order = locked ?: throw Problems.notFound("đơn đặt")
        if (order.status != "OPEN") throw Problems.conflict("STATE_CONFLICT", "Trạng thái không cho phép thao tác", "Chỉ dời ngày được đơn đang OPEN.")
        // Cùng ngày: không đổi gì (kể cả khi ngày đó nay đã qua), nên gửi lại an toàn.
        if (order.expectedDate == date) return ExpectedOrderOutcome(find(id, today), true)
        requireNotPast(date, today)
        jdbc.sql("UPDATE expected_orders SET expected_date = CAST(:date AS date) WHERE id = :id").param("date", date).param("id", id).update()
        audit.record(me.id, "EXPECTED_ORDER_RESCHEDULE", ENTITY, id, linkedMapOf("from" to order.expectedDate.toString(), "to" to date.toString()))
        return ExpectedOrderOutcome(find(id, today), false)
    }

    private fun executeClose(actorId: Long, id: Long): ExpectedOrderOutcome {
        val locked = lockOrder(id)
        val me = writer(actorId)
        val today = inventory.today()
        val order = locked ?: throw Problems.notFound("đơn đặt")
        if (order.status == "CLOSED") return ExpectedOrderOutcome(find(id, today), true)
        jdbc.sql("UPDATE expected_orders SET status = 'CLOSED' WHERE id = :id").param("id", id).update()
        audit.record(me.id, "EXPECTED_ORDER_CLOSE", ENTITY, id, linkedMapOf("orderedQty" to order.orderedQty, "receivedQty" to order.receivedQty))
        return ExpectedOrderOutcome(find(id, today), false)
    }

    private fun writer(actorId: Long): AuthenticatedUser {
        val me = actors.reload(actorId)
        actors.requireRole(me, Role.OWNER, Role.MANAGER)
        return me
    }

    private fun requireNotPast(date: LocalDate, today: LocalDate) {
        if (date.isBefore(today)) throw Problems.validation(listOf(FieldViolation("expectedDate", "không được trước hôm nay ($today)")))
    }

    private fun requestIdConflict() = Problems.conflict(
        "IDEMPOTENCY_CONFLICT", "Xung đột request_id",
        "requestId này đã được dùng cho một yêu cầu khác (người thực hiện, loại yêu cầu hoặc nội dung khác nhau).",
    )

    // ------------------------------------------------------------ đọc

    private fun find(id: Long, today: LocalDate): ExpectedOrderView =
        jdbc.sql("$SELECT WHERE o.id = :id").param("id", id).query { rs, _ -> view(rs, today) }.optional().orElse(null)
            ?: throw Problems.notFound("đơn đặt")

    private fun view(rs: ResultSet, today: LocalDate): ExpectedOrderView {
        val ordered = rs.getLong("ordered_qty")
        val received = rs.getLong("received_qty")
        val date = rs.getObject("expected_date", LocalDate::class.java)
        val status = rs.getString("status")
        return ExpectedOrderView(
            rs.getLong("id"),
            ExpectedOrderSku(rs.getLong("sku_id"), rs.getString("code"), rs.getString("name"), rs.getString("base_unit"), rs.getBoolean("is_active")),
            ordered, received, maxOf(ordered - received, 0L), date.toString(), status,
            status == "OPEN" && received < ordered && date.isBefore(today),
            UserRef(rs.getLong("created_by"), rs.getString("full_name")),
            rs.getObject("created_at", OffsetDateTime::class.java).toString(),
        )
    }

    private companion object {
        private const val ENTITY = "expected_order"
        private const val SELECT =
            "SELECT o.id, o.sku_id, s.code, s.name, s.base_unit, s.is_active, o.ordered_qty, o.received_qty, o.expected_date, o.status, " +
                "o.created_by, u.full_name, o.created_at FROM expected_orders o JOIN skus s ON s.id = o.sku_id JOIN app_users u ON u.id = o.created_by"
    }
}
