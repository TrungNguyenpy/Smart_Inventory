package com.smartinventory.inventory

import com.smartinventory.error.ApiException
import com.smartinventory.security.AuthenticatedUser
import com.smartinventory.user.Role
import org.springframework.http.HttpStatus
import org.springframework.jdbc.core.simple.JdbcClient
import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Transactional
import java.time.OffsetDateTime
import java.util.Locale

/**
 * Hủy hàng (WASTE, 3.3.3a): chỉ định đích danh lô cho từng dòng, bắt buộc lý do, mọi vai trò đều được hủy (STAFF ghi sổ ngay, BA 3.3).
 * KHÔNG có FEFO, KHÔNG có quyền hay lý do ghi đè FEFO. Lô hết hạn vẫn hủy được. Tồn lịch sử theo lô kiểm tra như xuất kho.
 *
 * Thứ tự trong transaction (cùng khuôn [OutboundService]): 1. khóa tư vấn request_id; 2. đọc lại actor (đã chờ khóa);
 * 3. tra idempotency (actor + loại phiếu + hash); 4. khóa SKU tăng dần; 5. TÍNH LẠI tồn lịch sử sau khi giữ khóa;
 * 6. INSERT phiếu và dòng; 7. `post_document`; 8. đọc lại phiếu. Không ghi `FEFO_OVERRIDE`.
 */
@Service
class WasteService(
    private val retry: DeadlockRetry,
    private val jdbc: JdbcClient,
    private val idem: IdempotencyService,
    private val actors: ActorGuard,
    private val support: OutboundSupport,
    private val reader: DocumentReader,
) {

    fun submit(actor: AuthenticatedUser, req: WasteRequest): CommandOutcome {
        val cmd = WasteRequestParser.parse(req)
        val hash = WastePayload.hash(cmd)
        return try {
            retry.run { execute(actor.id, cmd, hash) }
        } catch (e: Exception) {
            if (SqlStates.has(e, SqlStates.IDEMPOTENCY)) retry.run { execute(actor.id, cmd, hash) } else throw e
        }
    }

    private fun execute(actorId: Long, cmd: WasteCommand, hash: String): CommandOutcome {
        val requestId = checkNotNull(cmd.requestId)
        idem.lock(requestId)
        val me = actors.reload(actorId)

        val stored = idem.find(requestId)
        if (stored != null) {
            val docId = idem.verify(stored, me.id, WastePayload.DOC_TYPE, hash)
            return CommandOutcome(requireNotNull(reader.find(docId, me.role)), true)
        }

        val occurred: OffsetDateTime = cmd.occurredAt
            ?: jdbc.sql("SELECT clock_timestamp()").query { rs, _ -> rs.getObject(1, OffsetDateTime::class.java) }.single()
        val plan = support.plan(cmd.asPlanCommand(), occurred, lockSkus = true, allowExpiredLots = true)
        val pieces = when (val r = plan.result) {
            is AllocationResult.Allocated -> r.pieces
            is AllocationResult.Short -> throw shortageError(plan, r.shortages)
        }
        val lines = support.expand(plan, pieces)

        val docId = jdbc.sql(
            "INSERT INTO documents(doc_type, location_id, occurred_at, created_at, created_by, reason, source_type) " +
                "VALUES ('WASTE', :loc, :occ, now(), :by, :reason, 'MANUAL') RETURNING id",
        )
            .param("loc", support.locationId()).param("occ", occurred).param("by", me.id).param("reason", cmd.reason)
            .query { rs, _ -> rs.getLong(1) }.single()

        for (l in lines) {
            jdbc.sql(
                "INSERT INTO document_lines(document_id, sku_id, lot_id, unit_id, entered_qty, factor_snapshot, base_qty) " +
                    "VALUES (:doc, :sku, :lot, :unit, :qty, :factor, :base)",
            )
                .param("doc", docId).param("sku", l.skuId).param("lot", l.lotId).param("unit", l.unitId)
                .param("qty", l.enteredQty).param("factor", l.factor).param("base", l.baseQty)
                .update()
        }

        jdbc.sql("SELECT post_document(:doc, :actor, CAST(:rid AS uuid), :hash)")
            .param("doc", docId).param("actor", me.id).param("rid", requestId.toString()).param("hash", hash)
            .query { rs, _ -> rs.getLong(1) }.single()

        return CommandOutcome(requireNotNull(reader.find(docId, me.role)), false)
    }

    private fun shortageError(plan: IssuePlan, shortages: List<Shortage>): ApiException {
        val items = OutboundService.shortageItems(plan, shortages)
        val anyNow = items.any { it.code == ShortageKind.NOW.code }
        val code = if (anyNow) ShortageKind.NOW.code else ShortageKind.AT_TIME.code
        val detail = if (anyNow) {
            "Tồn hiện tại của lô không đủ cho phiếu hủy. Không có gì được ghi."
        } else {
            "Tồn hiện tại đủ nhưng tại thời điểm nghiệp vụ (occurredAt) tồn của lô không đủ, vì có biến động xảy ra sau thời điểm đó. Không có gì được ghi."
        }
        return ApiException(HttpStatus.CONFLICT, code, if (anyNow) "Không đủ tồn kho" else "Không đủ tồn tại thời điểm nghiệp vụ", detail, extras = mapOf("items" to items))
    }
}

/** Preview hủy chỉ để tham khảo: ghi sổ luôn tính lại sau khi giữ khóa. [lots] là các lô được nêu trong request. Không có giá nhập. */
class WastePreview(
    val occurredAt: String,
    val feasible: Boolean,
    val lines: List<IssuePreviewLine>,
    val shortages: List<ShortageItem>,
    val lots: List<CandidateView>,
    val note: String,
)

/** Xem trước phiếu hủy. Chỉ đọc: không khóa, không ghi, không trả giá nhập; mọi vai trò dùng được (như ghi sổ). */
@Service
class WastePreviewService(private val jdbc: JdbcClient, private val support: OutboundSupport) {

    @Transactional(readOnly = true)
    fun preview(req: WastePreviewRequest): WastePreview {
        val cmd = WasteRequestParser.parsePreview(req)
        val occurred: OffsetDateTime = cmd.occurredAt
            ?: jdbc.sql("SELECT clock_timestamp()").query { rs, _ -> rs.getObject(1, OffsetDateTime::class.java) }.single()
        val plan = support.plan(cmd.asPlanCommand(), occurred, lockSkus = false, allowExpiredLots = true)
        val named = cmd.lines.mapNotNull { it.lotId }.toSet()
        val lots = plan.candidates.filter { it.meta.id in named }.map {
            val exp = it.meta.expiryDate
            CandidateView(
                it.meta.skuId, it.meta.id, it.meta.lotCode, exp?.toString(), exp?.let { d -> ExpiryRules.daysLeft(d, plan.resolved.eventDate) },
                it.expired, it.now, it.atTime, null,
            )
        }
        val note = "Chỉ để tham khảo: khi ghi sổ hệ thống tính lại tồn lịch sử sau khi giữ khóa, kết quả có thể khác."
        return when (val r = plan.result) {
            is AllocationResult.Allocated -> {
                val skus = plan.resolved.lines.associate { it.sku.id to it.sku }
                val meta = plan.candidates.associate { it.meta.id to it.meta }
                val lines = support.expand(plan, r.pieces).map {
                    val sku = skus.getValue(it.skuId)
                    val m = meta[it.lotId]
                    IssuePreviewLine(
                        it.index, it.skuId, sku.code, it.lotId, m?.lotCode ?: "", m?.expiryDate?.toString(), it.unitId, it.unitCode,
                        QuantityMath.normalize(it.enteredQty), it.factor, it.baseQty, sku.baseUnit,
                        "${QuantityMath.plain(it.enteredQty)} ${it.unitCode} = ${grouped(it.baseQty)} ${sku.baseUnit}", false,
                    )
                }
                WastePreview(occurred.toString(), true, lines, emptyList(), lots, note)
            }
            is AllocationResult.Short -> WastePreview(occurred.toString(), false, emptyList(), OutboundService.shortageItems(plan, r.shortages), lots, note)
        }
    }

    private fun grouped(v: Long): String = String.format(Locale.ROOT, "%,d", v).replace(',', '.')
}
