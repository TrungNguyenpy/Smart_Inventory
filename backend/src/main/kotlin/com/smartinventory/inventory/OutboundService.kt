package com.smartinventory.inventory

import com.smartinventory.audit.MiniJson
import com.smartinventory.error.ApiException
import com.smartinventory.security.AuthenticatedUser
import com.smartinventory.user.Role
import org.springframework.http.HttpStatus
import org.springframework.jdbc.core.simple.JdbcClient
import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Transactional
import java.math.BigDecimal
import java.time.OffsetDateTime
import java.util.Locale

/** Một mục thiếu hàng trong body lỗi 409 và trong preview. Số lượng theo đơn vị gốc. Không chứa giá nhập. */
class ShortageItem(
    val code: String,
    val skuId: Long,
    val skuCode: String,
    val lotId: Long?,
    val lotCode: String?,
    val requested: Long,
    val availableAtTime: Long,
    val availableNow: Long,
    val baseUnit: String,
)

/**
 * Xuất kho (ISSUE): phân bổ FEFO, cho phép ghi đè bằng cách chỉ định lô (MANAGER trở lên + lý do), tạo phiếu và ghi sổ trong MỘT transaction.
 *
 * Thứ tự trong transaction (cùng khuôn InboundService, docs/04 mục 11, 17, 18):
 *  1. khóa tư vấn request_id; 2. đọc lại actor (đã chờ khóa) và kiểm tra quyền ghi đè; 3. tra idempotency (gửi lại: actor + loại + hash);
 *  4. khóa SKU tăng dần; 5. TÍNH LẠI tồn lịch sử và phân bổ sau khi giữ khóa (preview chỉ để tham khảo); 6. INSERT phiếu và dòng;
 *  7. `post_document`; 8. audit FEFO_OVERRIDE (cùng transaction, chỉ lần xử lý đầu; gửi lại không ghi thêm); 9. đọc lại phiếu.
 */
@Service
class OutboundService(
    private val retry: DeadlockRetry,
    private val jdbc: JdbcClient,
    private val idem: IdempotencyService,
    private val actors: ActorGuard,
    private val support: OutboundSupport,
    private val reader: DocumentReader,
) {

    fun submit(actor: AuthenticatedUser, req: IssueRequest): CommandOutcome {
        val cmd = IssueRequestParser.parse(req)
        val hash = IssuePayload.hash(cmd)
        return try {
            retry.run { execute(actor.id, cmd, hash) }
        } catch (e: Exception) {
            if (SqlStates.has(e, SqlStates.IDEMPOTENCY)) retry.run { execute(actor.id, cmd, hash) } else throw e
        }
    }

    private fun execute(actorId: Long, cmd: IssueCommand, hash: String): CommandOutcome {
        val requestId = checkNotNull(cmd.requestId)
        idem.lock(requestId)
        val me = actors.reload(actorId)
        if (cmd.hasOverride) actors.requireRole(me, Role.OWNER, Role.MANAGER)

        val stored = idem.find(requestId)
        if (stored != null) {
            val docId = idem.verify(stored, me.id, IssuePayload.DOC_TYPE, hash)
            return CommandOutcome(requireNotNull(reader.find(docId, me.role)), true)
        }

        val occurred: OffsetDateTime = cmd.occurredAt
            ?: jdbc.sql("SELECT clock_timestamp()").query { rs, _ -> rs.getObject(1, OffsetDateTime::class.java) }.single()
        val plan = support.plan(cmd, occurred, lockSkus = true)
        val pieces = when (val r = plan.result) {
            is AllocationResult.Allocated -> r.pieces
            is AllocationResult.Short -> throw shortageError(plan, r.shortages)
        }
        val lines = support.expand(plan, pieces)

        val locationId = support.locationId()
        val docId = jdbc.sql(
            "INSERT INTO documents(doc_type, location_id, occurred_at, created_at, created_by, reason, source_type) " +
                "VALUES ('ISSUE', :loc, :occ, now(), :by, CAST(:reason AS text), 'MANUAL') RETURNING id",
        )
            .param("loc", locationId).param("occ", occurred).param("by", me.id).param("reason", cmd.note)
            .query { rs, _ -> rs.getLong(1) }.single()

        for (l in lines) {
            jdbc.sql(
                "INSERT INTO document_lines(document_id, sku_id, lot_id, unit_id, entered_qty, factor_snapshot, base_qty, fefo_override_reason) " +
                    "VALUES (:doc, :sku, :lot, :unit, :qty, :factor, :base, CAST(:why AS text))",
            )
                .param("doc", docId).param("sku", l.skuId).param("lot", l.lotId).param("unit", l.unitId)
                .param("qty", l.enteredQty).param("factor", l.factor).param("base", l.baseQty).param("why", l.overrideReason)
                .update()
        }

        jdbc.sql("SELECT post_document(:doc, :actor, CAST(:rid AS uuid), :hash)")
            .param("doc", docId).param("actor", me.id).param("rid", requestId.toString()).param("hash", hash)
            .query { rs, _ -> rs.getLong(1) }.single()

        for (l in lines.filter { it.overrideReason != null }) {
            val detail = MiniJson.write(
                mapOf(
                    "lineIndex" to l.index, "skuId" to l.skuId, "lotId" to l.lotId, "baseQty" to l.baseQty,
                    "reason" to l.overrideReason, "fefoFirstLotId" to l.fefoFirstLotId,
                ),
            )
            jdbc.sql("INSERT INTO audit_log(actor_id, action, entity_type, entity_id, detail) VALUES (:a, 'FEFO_OVERRIDE', 'document', :doc, CAST(:d AS jsonb))")
                .param("a", me.id).param("doc", docId).param("d", detail).update()
        }

        return CommandOutcome(requireNotNull(reader.find(docId, me.role)), false)
    }

    private fun shortageError(plan: IssuePlan, shortages: List<Shortage>): ApiException {
        val items = shortageItems(plan, shortages)
        val anyNow = items.any { it.code == ShortageKind.NOW.code }
        val code = if (anyNow) ShortageKind.NOW.code else ShortageKind.AT_TIME.code
        val detail = if (anyNow) {
            "Tồn kho hiện tại không đủ cho phiếu xuất. Không có gì được ghi."
        } else {
            "Tồn hiện tại đủ nhưng tại thời điểm nghiệp vụ (occurredAt) tồn của lô không đủ, vì có biến động xảy ra sau thời điểm đó. Không có gì được ghi."
        }
        return ApiException(HttpStatus.CONFLICT, code, if (anyNow) "Không đủ tồn kho" else "Không đủ tồn tại thời điểm nghiệp vụ", detail, extras = mapOf("items" to items))
    }

    companion object {
        fun shortageItems(plan: IssuePlan, shortages: List<Shortage>): List<ShortageItem> {
            val skus = plan.resolved.lines.associate { it.sku.id to it.sku }
            val lotCodes = plan.candidates.associate { it.meta.id to it.meta.lotCode }
            return shortages.map {
                val sku = skus.getValue(it.skuId)
                ShortageItem(it.kind.code, it.skuId, sku.code, it.lotId, it.lotId?.let { id -> lotCodes[id] }, it.requested, it.availableAtTime, it.availableNow, sku.baseUnit)
            }
        }
    }
}

class IssuePreviewLine(
    /** Chỉ số dòng yêu cầu gốc. */
    val index: Int,
    val skuId: Long,
    val skuCode: String,
    val lotId: Long,
    val lotCode: String,
    val expiryDate: String?,
    val unitId: Long,
    val unitCode: String,
    val enteredQty: BigDecimal,
    val factor: Long,
    val baseQty: Long,
    val baseUnit: String,
    val display: String,
    val fefoOverride: Boolean,
)

/** Lô ứng viên. [fefoRank] là thứ hạng FEFO (1 = xuất trước) trong số lô còn xuất được; null nếu lô không xuất được. Không có giá nhập. */
class CandidateView(
    val skuId: Long,
    val lotId: Long,
    val lotCode: String,
    val expiryDate: String?,
    val daysLeft: Long?,
    val expired: Boolean,
    val currentQty: Long,
    val availableAtTime: Long,
    val fefoRank: Int?,
)

/** Preview chỉ để tham khảo: ghi sổ luôn tính lại sau khi giữ khóa nên kết quả thật có thể khác. */
class IssuePreview(
    val occurredAt: String,
    val feasible: Boolean,
    val lines: List<IssuePreviewLine>,
    val shortages: List<ShortageItem>,
    val candidates: List<CandidateView>,
    val note: String,
)

/** Xem trước phân bổ xuất. Chỉ đọc: không khóa, không ghi gì, không trả giá nhập. Dòng chỉ định lô cần MANAGER trở lên như khi ghi sổ. */
@Service
class OutboundPreviewService(private val jdbc: JdbcClient, private val support: OutboundSupport) {

    @Transactional(readOnly = true)
    fun preview(role: Role, req: IssuePreviewRequest): IssuePreview {
        val cmd = IssueRequestParser.parsePreview(req)
        if (cmd.hasOverride && role != Role.OWNER && role != Role.MANAGER) {
            throw ApiException(HttpStatus.FORBIDDEN, "PERMISSION_DENIED", "Không đủ quyền thực hiện", "Vai trò hiện tại không được chỉ định lô (ghi đè FEFO).")
        }
        val occurred: OffsetDateTime = cmd.occurredAt
            ?: jdbc.sql("SELECT clock_timestamp()").query { rs, _ -> rs.getObject(1, OffsetDateTime::class.java) }.single()
        val plan = support.plan(cmd, occurred, lockSkus = false)
        val skus = plan.resolved.lines.associate { it.sku.id to it.sku }

        val rank = HashMap<Long, Int>()
        plan.candidates.filter { !it.expired && it.atTime > 0 }
            .map { StockLot(it.meta.id, it.meta.skuId, it.meta.expiryDate, it.meta.createdAt, it.atTime, it.now) }
            .groupBy { it.skuId }
            .forEach { (_, list) -> list.sortedWith(Fefo.ORDER).forEachIndexed { i, c -> rank[c.lotId] = i + 1 } }
        val candidates = plan.candidates.map {
            val exp = it.meta.expiryDate
            CandidateView(
                it.meta.skuId, it.meta.id, it.meta.lotCode, exp?.toString(), exp?.let { d -> ExpiryRules.daysLeft(d, plan.resolved.eventDate) },
                it.expired, it.now, if (it.expired) 0L else it.atTime, rank[it.meta.id],
            )
        }
        val note = "Chỉ để tham khảo: khi ghi sổ hệ thống tính lại tồn và phân bổ sau khi giữ khóa, kết quả có thể khác."
        return when (val r = plan.result) {
            is AllocationResult.Allocated -> {
                val lotCodes = plan.candidates.associate { it.meta.id to it.meta }
                val lines = support.expand(plan, r.pieces).map {
                    val sku = skus.getValue(it.skuId)
                    val meta = lotCodes[it.lotId]
                    IssuePreviewLine(
                        it.index, it.skuId, sku.code, it.lotId, meta?.lotCode ?: "", meta?.expiryDate?.toString(), it.unitId, it.unitCode,
                        QuantityMath.normalize(it.enteredQty), it.factor, it.baseQty, sku.baseUnit,
                        "${QuantityMath.plain(it.enteredQty)} ${it.unitCode} = ${grouped(it.baseQty)} ${sku.baseUnit}", it.overrideReason != null,
                    )
                }
                IssuePreview(occurred.toString(), true, lines, emptyList(), candidates, note)
            }
            is AllocationResult.Short -> IssuePreview(occurred.toString(), false, emptyList(), OutboundService.shortageItems(plan, r.shortages), candidates, note)
        }
    }

    private fun grouped(v: Long): String = String.format(Locale.ROOT, "%,d", v).replace(',', '.')
}
