package com.smartinventory.inventory

import com.smartinventory.error.ApiException
import com.smartinventory.error.FieldViolation
import com.smartinventory.security.AuthenticatedUser
import com.smartinventory.user.Role
import org.springframework.http.HttpStatus
import org.springframework.jdbc.core.simple.JdbcClient
import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Transactional
import java.math.BigDecimal
import java.time.OffsetDateTime
import java.util.Locale

class CommandOutcome(val document: DocumentView, val replayed: Boolean)

/** Một lô cần có khi ghi sổ: dùng lại lô đã có ([existingId]) hoặc tạo mới. */
private class LotPlan(val skuId: Long, val lotCode: String?, val spec: LotSpec, val existing: ExistingLot?, var lotId: Long?)

/**
 * Nhập kho (RECEIPT) và tồn đầu kỳ (OPENING): tạo phiếu DRAFT, lô, dòng phiếu và ghi sổ qua `post_document` trong MỘT transaction (D1).
 *
 * Thứ tự trong transaction (docs/04 mục 11 và 17):
 *  1. khóa tư vấn theo request_id; 2. đọc lại actor (đã chờ khóa) và kiểm tra quyền; 3. tra khóa idempotency (gửi lại: actor + loại + hash);
 *  4. khóa SKU theo id tăng dần, rồi các đơn đặt được gắn (3.5.3b), rồi kiểm tra dữ liệu; 5. lô, xác nhận số lượng bất thường; 6. INSERT phiếu, lô, dòng;
 *  7. `post_document`; 8. đọc lại phiếu để trả về.
 * Bao ngoài: retry toàn bộ transaction khi 40P01. Lớp này KHÔNG có @Transactional ở mức lớp để mỗi lần thử là một transaction mới.
 */
@Service
class InboundService(
    private val retry: DeadlockRetry,
    private val jdbc: JdbcClient,
    private val idem: IdempotencyService,
    private val actors: ActorGuard,
    private val support: InboundSupport,
    private val totals: SkuTotalGuard,
    private val reader: DocumentReader,
) {

    fun submit(actor: AuthenticatedUser, type: InboundType, req: InboundRequest): CommandOutcome = submitChecked(actor, type, req) { _, _ -> }

    /**
     * Như [submit] nhưng chạy thêm [check] trong cùng transaction ghi, SAU idempotency (gửi lại không bị kiểm) và TRƯỚC khi
     * đọc hay ghi dữ liệu kho. [check] ném lỗi để hủy toàn bộ; dùng cho import tồn đầu.
     */
    fun submitChecked(actor: AuthenticatedUser, type: InboundType, req: InboundRequest, check: (InboundCommand, Role) -> Unit): CommandOutcome {
        val cmd = InboundRequestParser.parse(type, req)
        val hash = PayloadCanonicalizer.hash(cmd)
        return try {
            retry.run { execute(actor.id, cmd, hash, check) }
        } catch (e: Exception) {
            // Phòng thủ: khóa request_id đã chặn trường hợp này; nếu vẫn gặp SI409 thì rollback đã xong, chạy lại một lần để đọc kết quả đã lưu.
            if (SqlStates.has(e, SqlStates.IDEMPOTENCY)) retry.run { execute(actor.id, cmd, hash, check) } else throw e
        }
    }

    private fun execute(actorId: Long, cmd: InboundCommand, hash: String, check: (InboundCommand, Role) -> Unit): CommandOutcome {
        val requestId = checkNotNull(cmd.requestId)
        idem.lock(requestId)
        val me = actors.reload(actorId)
        if (cmd.type == InboundType.OPENING) actors.requireRole(me, Role.OWNER, Role.MANAGER)

        val stored = idem.find(requestId)
        if (stored != null) {
            val docId = idem.verify(stored, me.id, cmd.type, hash)
            return CommandOutcome(requireNotNull(reader.find(docId, me.role)), true)
        }

        requireNoStaffCost(cmd, me.role)
        check(cmd, me.role)

        val occurred: OffsetDateTime = cmd.occurredAt
            ?: jdbc.sql("SELECT clock_timestamp()").query { rs, _ -> rs.getObject(1, OffsetDateTime::class.java) }.single()
        val resolved = support.resolve(cmd, occurred, lockSkus = true)
        val plans = planLots(cmd, resolved, me.role)
        totals.requireRoom(resolved.totalBySku().mapValues { java.math.BigInteger.valueOf(it.value) }) // S3: SKU đã khóa, chưa ghi gì

        if (cmd.type == InboundType.RECEIPT && !cmd.confirmLarge) {
            val large = support.largeQuantities(resolved)
            if (large.isNotEmpty()) {
                throw ApiException(
                    HttpStatus.CONFLICT, "CONFIRMATION_REQUIRED", "Cần xác nhận số lượng",
                    "Số lượng nhập vượt 3 lần trung vị các lần nhập trước. Kiểm tra đơn vị rồi gửi lại với confirmLargeQuantity = true.",
                    extras = mapOf("items" to large),
                )
            }
        }

        val locationId = jdbc.sql("SELECT id FROM locations WHERE code = 'MAIN'").query { rs, _ -> rs.getLong(1) }.single()
        val docId = jdbc.sql(
            "INSERT INTO documents(doc_type, location_id, occurred_at, created_at, created_by, reason, source_type) " +
                "VALUES (:type, :loc, :occ, now(), :by, CAST(:reason AS text), 'MANUAL') RETURNING id",
        )
            .param("type", cmd.type.dbType).param("loc", locationId).param("occ", occurred).param("by", me.id).param("reason", cmd.note)
            .query { rs, _ -> rs.getLong(1) }.single()

        val prefix = if (cmd.type == InboundType.RECEIPT) "R" else "O"
        resolved.lines.forEachIndexed { n, rl ->
            val plan = plans.getValue(rl.line.index)
            if (plan.lotId == null) {
                val code = plan.lotCode ?: "$prefix$docId-${n + 1}"
                plan.lotId = jdbc.sql(
                    "INSERT INTO lots(sku_id, lot_code, expiry_date, unit_cost) VALUES (:sku, :code, CAST(:exp AS date), CAST(:cost AS numeric)) RETURNING id",
                )
                    .param("sku", plan.skuId).param("code", code).param("exp", plan.spec.expiryDate).param("cost", plan.spec.unitCost)
                    .query { rs, _ -> rs.getLong(1) }.single()
            }
            jdbc.sql(
                "INSERT INTO document_lines(document_id, sku_id, lot_id, unit_id, entered_qty, factor_snapshot, base_qty, expected_order_id) " +
                    "VALUES (:doc, :sku, :lot, :unit, :qty, :factor, :base, CAST(:order AS bigint))",
            )
                .param("doc", docId).param("sku", rl.sku.id).param("lot", plan.lotId!!).param("unit", rl.line.unitId)
                .param("qty", rl.line.enteredQty).param("factor", rl.factor).param("base", rl.baseQty).param("order", rl.line.expectedOrderId)
                .update()
        }

        jdbc.sql("SELECT post_document(:doc, :actor, CAST(:rid AS uuid), :hash)")
            .param("doc", docId).param("actor", me.id).param("rid", requestId.toString()).param("hash", hash)
            .query { rs, _ -> rs.getLong(1) }.single()

        return CommandOutcome(requireNotNull(reader.find(docId, me.role)), false)
    }

    /**
     * S1 (4.5S): chốt chặn quyền xem/gửi giá nhập. STAFF không được gửi `unitCost` trong BẤT KỲ trường hợp nào (lô mới hay lô có sẵn,
     * giá đúng hay sai). Dùng vai trò ĐỌC LẠI trong transaction (sau khi chờ khóa), chạy SAU idempotency nên gửi lại một request đã
     * thành công chỉ trả kết quả cũ, không ghi thêm. Từ chối trước mọi thao tác đọc/ghi kho nên không để lại dữ liệu dở dang.
     */
    private fun requireNoStaffCost(cmd: InboundCommand, role: Role) {
        if (role != Role.STAFF) return
        val bad = cmd.lines.filter { it.unitCost != null }
        if (bad.isEmpty()) return
        throw costNotAllowed(bad.map { it.index })
    }

    private fun costNotAllowed(indexes: List<Int>) = ApiException(
        HttpStatus.UNPROCESSABLE_CONTENT, "UNIT_COST_NOT_ALLOWED", "Không được gửi giá nhập",
        "Vai trò của bạn không được gửi giá nhập. Bỏ trường unitCost.",
        indexes.map { FieldViolation("lines[$it].unitCost", "vai trò này không được gửi giá nhập") },
    )

    /**
     * Quyết định lô cho từng dòng (khóa SKU đã giữ nên không có ai khác tạo lô cùng SKU). Lô bất biến: không cập nhật hạn/giá.
     * Dòng không có mã lô luôn là lô mới với mã tự sinh. Khóa theo (SKU, mã lô) gom các dòng cùng lô trong một phiếu.
     */
    private fun planLots(cmd: InboundCommand, resolved: Resolved, role: Role): Map<Int, LotPlan> {
        val byKey = HashMap<Pair<Long, String>, LotPlan>()
        val out = LinkedHashMap<Int, LotPlan>()
        for (rl in resolved.lines) {
            val l = rl.line
            val spec = LotSpec(l.expiryDate, l.unitCost)
            val code = l.lotCode
            if (code == null) {
                out[l.index] = LotPlan(rl.sku.id, null, spec, null, null)
                continue
            }
            val key = Pair(rl.sku.id, code)
            val known = byKey[key]
            if (known != null) {
                val conflict = if (known.existing != null) LotPolicy.checkExisting(known.existing, spec, role) else LotPolicy.checkWithinDocument(known.spec, spec)
                if (conflict != null) throw lotProblem(l.index, conflict)
                out[l.index] = known
                continue
            }
            val existing = jdbc.sql("SELECT id, expiry_date, unit_cost FROM lots WHERE sku_id = :sku AND lot_code = :code")
                .param("sku", rl.sku.id).param("code", code)
                .query { rs, _ -> ExistingLot(rs.getLong("id"), rs.getObject("expiry_date", java.time.LocalDate::class.java), rs.getBigDecimal("unit_cost")) }
                .optional().orElse(null)
            val plan: LotPlan
            if (existing != null) {
                val conflict = LotPolicy.checkExisting(existing, spec, role)
                if (conflict != null) throw lotProblem(l.index, conflict)
                plan = LotPlan(rl.sku.id, code, spec, existing, existing.id)
            } else {
                plan = LotPlan(rl.sku.id, code, spec, null, null)
            }
            byKey[key] = plan
            out[l.index] = plan
        }
        return out
    }

    /** Thông báo không chứa giá trị hạn hoặc giá nhập của lô (STAFF không được xem giá nhập). */
    private fun lotProblem(index: Int, c: LotConflict): ApiException = when (c) {
        LotConflict.COST_NOT_ALLOWED -> costNotAllowed(listOf(index))
        LotConflict.EXPIRY_MISMATCH -> ApiException(
            HttpStatus.CONFLICT, "LOT_CONFLICT", "Xung đột lô", "Lô đã tồn tại với hạn dùng khác. Lô không sửa được; dùng mã lô khác.",
            listOf(FieldViolation("lines[$index].expiryDate", "khác hạn dùng của lô đã có")),
        )
        LotConflict.COST_MISMATCH -> ApiException(
            HttpStatus.CONFLICT, "LOT_CONFLICT", "Xung đột lô", "Lô đã tồn tại với giá nhập khác. Lô không sửa được; bỏ unitCost hoặc dùng mã lô khác.",
            listOf(FieldViolation("lines[$index].unitCost", "khác giá nhập của lô đã có")),
        )
        LotConflict.WITHIN_DOCUMENT_MISMATCH -> ApiException(
            HttpStatus.CONFLICT, "LOT_CONFLICT", "Xung đột lô", "Các dòng cùng mã lô trong một phiếu phải có cùng hạn dùng và cùng giá nhập.",
            listOf(FieldViolation("lines[$index].lotCode", "mô tả lô khác dòng đầu tiên cùng mã lô")),
        )
    }
}

class PreviewLine(
    val index: Int,
    val skuId: Long,
    val skuCode: String,
    val unitId: Long,
    val unitCode: String,
    val enteredQty: BigDecimal,
    val factor: Long,
    val baseQty: Long,
    val baseUnit: String,
    /** Ví dụ "12 thung = 144.000 ml": luôn hiển thị để người nhập kiểm tra đơn vị (BA mục 3.1). */
    val display: String,
    val expiryDate: String?,
    val expectedOrderId: Long?,
)

class ReceiptPreview(
    val occurredAt: String,
    val lines: List<PreviewLine>,
    val requiresConfirmation: Boolean,
    val largeQuantities: List<LargeItem>,
    val warnings: List<WarningView>,
)

/** Xem trước quy đổi và cảnh báo của một phiếu nhập. Chỉ đọc: không khóa, không ghi gì, không nhận và không trả giá nhập. */
@Service
class InboundPreviewService(private val jdbc: JdbcClient, private val support: InboundSupport) {

    @Transactional(readOnly = true)
    fun preview(req: PreviewRequest): ReceiptPreview {
        val cmd = InboundRequestParser.parsePreview(req)
        val occurred: OffsetDateTime = cmd.occurredAt
            ?: jdbc.sql("SELECT clock_timestamp()").query { rs, _ -> rs.getObject(1, OffsetDateTime::class.java) }.single()
        val resolved = support.resolve(cmd, occurred, lockSkus = false)
        val large = support.largeQuantities(resolved)
        val lines = resolved.lines.map {
            PreviewLine(
                it.line.index, it.sku.id, it.sku.code, it.line.unitId, it.unitCode, QuantityMath.normalize(it.line.enteredQty), it.factor, it.baseQty,
                it.sku.baseUnit, "${QuantityMath.plain(it.line.enteredQty)} ${it.unitCode} = ${grouped(it.baseQty)} ${it.sku.baseUnit}",
                it.line.expiryDate?.toString(), it.line.expectedOrderId,
            )
        }
        val warnings = resolved.lines.mapNotNull {
            val exp = it.line.expiryDate ?: return@mapNotNull null
            if (ExpiryRules.isNearExpiry(exp, resolved.eventDate, it.sku.expiryWarnDays)) {
                WarningView("NEAR_EXPIRY", it.sku.id, it.line.lotCode ?: "", exp.toString(), ExpiryRules.daysLeft(exp, resolved.eventDate))
            } else {
                null
            }
        }
        return ReceiptPreview(occurred.toString(), lines, large.isNotEmpty(), large, warnings)
    }

    /** Nhóm nghìn kiểu Việt Nam: 144000 -> 144.000. */
    private fun grouped(v: Long): String = String.format(Locale.ROOT, "%,d", v).replace(',', '.')
}
