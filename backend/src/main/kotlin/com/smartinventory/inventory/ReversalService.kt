package com.smartinventory.inventory

import com.smartinventory.audit.AuditService
import com.smartinventory.error.ApiException
import com.smartinventory.error.FieldViolation
import com.smartinventory.error.Problems
import com.smartinventory.security.AuthenticatedUser
import com.smartinventory.user.Role
import org.springframework.http.HttpStatus
import org.springframework.jdbc.core.simple.JdbcClient
import org.springframework.stereotype.Component
import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Propagation
import org.springframework.transaction.annotation.Transactional
import java.time.OffsetDateTime

/** Đầu phiếu đã khóa (`FOR UPDATE`) trong transaction hiện tại. */
class LockedDocument(
    val id: Long,
    val type: String,
    val status: String,
    val locationId: Long,
    val createdBy: Long,
    val postedAt: OffsetDateTime?,
    val reversesDocumentId: Long?,
)

/**
 * Truy vấn và kiểm tra dùng chung cho đảo phiếu và hủy DRAFT. Thứ tự khóa luôn giống `post_document` (V2):
 * phiếu đảo -> phiếu gốc -> SKU theo id tăng dần (`FOR NO KEY UPDATE`). Hủy DRAFT chỉ khóa phiếu cần hủy.
 */
@Component
class DocumentLocks(private val jdbc: JdbcClient) {

    @Transactional(propagation = Propagation.MANDATORY)
    fun lock(id: Long): LockedDocument? =
        jdbc.sql(
            "SELECT id, doc_type, status, location_id, created_by, posted_at, reverses_document_id FROM documents WHERE id = :id FOR UPDATE",
        ).param("id", id).query { rs, _ ->
            LockedDocument(
                rs.getLong("id"), rs.getString("doc_type"), rs.getString("status"), rs.getLong("location_id"), rs.getLong("created_by"),
                rs.getObject("posted_at", OffsetDateTime::class.java),
                rs.getLong("reverses_document_id").let { r -> if (rs.wasNull()) null else r },
            )
        }.optional().orElse(null)

    /** Khóa các SKU có biến động trong phiếu [documentId] (đúng tập SKU `post_document` sẽ khóa khi ghi sổ phiếu đảo). */
    @Transactional(propagation = Propagation.MANDATORY)
    fun lockSkusOf(documentId: Long): List<Long> =
        jdbc.sql(
            "SELECT id FROM skus WHERE id IN (SELECT sku_id FROM stock_movements WHERE document_id = :doc) ORDER BY id FOR NO KEY UPDATE",
        ).param("doc", documentId).query { rs, _ -> rs.getLong(1) }.list()
}

/** Một lô bị phiếu đảo giảm tồn (phiếu gốc làm tăng tồn: RECEIPT, OPENING). */
private class Reduction(val lotId: Long, val skuId: Long, val qty: Long)

/**
 * Đảo phiếu (3.4.1, BA 3.4, D7): người MANAGER trở lên lập yêu cầu (phiếu REVERSAL ở DRAFT, không có dòng phiếu), người KHÁC có quyền
 * MANAGER trở lên duyệt; `post_document` sinh biến động ngược tại thời điểm duyệt và chuyển phiếu gốc sang REVERSED.
 *
 * Tạo yêu cầu, trong một transaction: khóa tư vấn requestId -> khóa phiếu gốc -> khóa SKU -> đọc lại actor -> tra idempotency
 * -> điều kiện đảo -> INSERT phiếu DRAFT, khóa idempotency, audit `REQUEST_REVERSAL`.
 *
 * Duyệt, trong một transaction: khóa tư vấn requestId -> khóa phiếu đảo -> khóa phiếu gốc -> khóa SKU -> đọc lại actor -> tra idempotency
 * -> trạng thái, người duyệt, điều kiện đảo, tồn -> `post_document` -> audit `APPROVE` (lý do duyệt). Lỗi bất kỳ bước nào rollback toàn bộ.
 * Cả hai bao ngoài [DeadlockRetry] (40P01 chạy lại toàn bộ trong transaction mới).
 */
@Service
class ReversalService(
    private val retry: DeadlockRetry,
    private val jdbc: JdbcClient,
    private val idem: IdempotencyService,
    private val actors: ActorGuard,
    private val locks: DocumentLocks,
    private val availability: LotAvailability,
    private val totals: SkuTotalGuard,
    private val audit: AuditService,
    private val reader: DocumentReader,
) {

    fun request(actor: AuthenticatedUser, req: ReversalRequest): CommandOutcome {
        val cmd = ReversalRequestParser.parse(req)
        val hash = ReversalPayload.hashRequest(cmd)
        return withIdempotencyFallback { executeRequest(actor.id, cmd, hash) }
    }

    fun approve(actor: AuthenticatedUser, reversalId: Long, req: ReversalApproveRequest): CommandOutcome {
        val cmd = ReversalRequestParser.parseApprove(reversalId, req)
        val hash = ReversalPayload.hashApprove(cmd)
        return withIdempotencyFallback { executeApprove(actor.id, cmd, hash) }
    }

    /** Như các nghiệp vụ 3.3: SI409 chỉ là đường dự phòng (khóa tư vấn đã chặn), chạy lại một lần để đọc kết quả đã lưu. */
    private fun withIdempotencyFallback(block: () -> CommandOutcome): CommandOutcome =
        try {
            retry.run(block)
        } catch (e: Exception) {
            if (SqlStates.has(e, SqlStates.IDEMPOTENCY)) retry.run(block) else throw e
        }

    private fun executeRequest(actorId: Long, cmd: ReversalCommand, hash: String): CommandOutcome {
        idem.lock(cmd.requestId)
        val original = locks.lock(cmd.documentId)
        if (original != null) locks.lockSkusOf(original.id)
        val me = actors.reload(actorId)
        actors.requireRole(me, Role.OWNER, Role.MANAGER)

        idem.find(cmd.requestId)?.let { stored ->
            val docId = idem.verify(stored, me.id, ReversalPayload.DOC_TYPE, hash)
            return CommandOutcome(requireNotNull(reader.find(docId, me.role)), true)
        }

        if (original == null) throw Problems.validation(listOf(FieldViolation("documentId", "phiếu không tồn tại")))
        checkReversible(original)
        pendingReversal(original.id)?.let { pending ->
            throw ApiException(
                HttpStatus.CONFLICT, "REVERSAL_PENDING", "Đã có yêu cầu đảo đang chờ duyệt",
                "Phiếu ${original.id} đã có yêu cầu đảo $pending đang chờ duyệt. Duyệt hoặc hủy yêu cầu đó trước.",
                extras = mapOf("documentId" to original.id, "pendingReversalId" to pending),
            )
        }
        checkStocktakeBarrier(original)
        checkStock(original)

        val revId = jdbc.sql(
            "INSERT INTO documents(doc_type, location_id, occurred_at, created_at, created_by, reason, source_type, reverses_document_id) " +
                "VALUES ('REVERSAL', :loc, clock_timestamp(), now(), :by, :reason, 'MANUAL', :orig) RETURNING id",
        )
            .param("loc", original.locationId).param("by", me.id).param("reason", cmd.reason).param("orig", original.id)
            .query { rs, _ -> rs.getLong(1) }.single()
        // Phiếu DRAFT không đi qua post_document nên khóa idempotency của yêu cầu được ghi trực tiếp (bảng chung, smartinv_app có INSERT).
        jdbc.sql("INSERT INTO idempotency_keys(request_id, document_id, actor_id, payload_hash) VALUES (CAST(:rid AS uuid), :doc, :actor, :hash)")
            .param("rid", cmd.requestId.toString()).param("doc", revId).param("actor", me.id).param("hash", hash)
            .update()
        audit.record(
            me.id, DocumentAudit.REQUEST_REVERSAL, DocumentAudit.ENTITY, revId,
            linkedMapOf("reversesDocumentId" to original.id, "reversesType" to original.type, "reason" to cmd.reason, "request_id" to cmd.requestId.toString()),
        )
        return CommandOutcome(requireNotNull(reader.find(revId, me.role)), false)
    }

    private fun executeApprove(actorId: Long, cmd: ReversalApproveCommand, hash: String): CommandOutcome {
        idem.lock(cmd.requestId)
        val rev = locks.lock(cmd.reversalId)
        if (rev == null || rev.type != ReversalPayload.DOC_TYPE) throw Problems.notFound("phiếu đảo")
        val original = requireNotNull(locks.lock(requireNotNull(rev.reversesDocumentId)))
        locks.lockSkusOf(original.id)
        val me = actors.reload(actorId)
        actors.requireRole(me, Role.OWNER, Role.MANAGER)

        idem.find(cmd.requestId)?.let { stored ->
            val docId = idem.verify(stored, me.id, ReversalPayload.DOC_TYPE, hash)
            return CommandOutcome(requireNotNull(reader.find(docId, me.role)), true)
        }

        when (rev.status) {
            "DRAFT" -> Unit
            "CANCELLED" -> throw Problems.conflict("STATE_CONFLICT", "Trạng thái không cho phép thao tác", "Yêu cầu đảo đã bị hủy hoặc bị từ chối.")
            else -> throw Problems.conflict("STATE_CONFLICT", "Trạng thái không cho phép thao tác", "Yêu cầu đảo đã được duyệt.")
        }
        if (me.id == rev.createdBy) {
            throw ApiException(HttpStatus.FORBIDDEN, "PERMISSION_DENIED", "Không đủ quyền thực hiện", "Người yêu cầu đảo không được tự duyệt.")
        }
        checkReversible(original)
        checkStocktakeBarrier(original)
        checkStock(original)
        checkTotalRoom(original)

        jdbc.sql("SELECT post_document(:doc, :actor, CAST(:rid AS uuid), :hash)")
            .param("doc", rev.id).param("actor", me.id).param("rid", cmd.requestId.toString()).param("hash", hash)
            .query { rs, _ -> rs.getLong(1) }.single()
        audit.record(
            me.id, DocumentAudit.APPROVE, DocumentAudit.ENTITY, rev.id,
            linkedMapOf("type" to ReversalPayload.DOC_TYPE, "reversesDocumentId" to original.id, "reason" to cmd.reason, "request_id" to cmd.requestId.toString()),
        )
        return CommandOutcome(requireNotNull(reader.find(rev.id, me.role)), false)
    }

    /** S3: đảo phiếu xuất/hủy trả hàng về kho (tăng tồn). Mức tăng ròng theo SKU = -sum(qty_delta) của phiếu gốc; SKU đã được khóa. */
    private fun checkTotalRoom(original: LockedDocument) {
        val inc = jdbc.sql("SELECT sku_id, -sum(qty_delta) AS back FROM stock_movements WHERE document_id = :o GROUP BY sku_id HAVING sum(qty_delta) < 0")
            .param("o", original.id).query { rs, _ -> rs.getLong("sku_id") to rs.getBigDecimal("back").toBigInteger() }.list().toMap()
        totals.requireRoom(inc)
    }

    private fun checkReversible(original: LockedDocument) {
        val why = ReversalRules.blockReason(original.type, original.status) ?: return
        throw ApiException(
            HttpStatus.CONFLICT, "REVERSAL_NOT_ALLOWED", "Không đảo được phiếu", why,
            extras = mapOf("documentId" to original.id, "documentType" to original.type, "documentStatus" to original.status),
        )
    }

    private fun pendingReversal(originalId: Long): Long? =
        jdbc.sql("SELECT id FROM documents WHERE reverses_document_id = :o AND status = 'DRAFT' ORDER BY id LIMIT 1")
            .param("o", originalId).query { rs, _ -> rs.getLong(1) }.optional().orElse(null)

    /** Cùng điều kiện với `post_document` (V2): kiểm kê đã duyệt có lúc đếm từ lúc ghi sổ phiếu gốc trở đi, trên SKU của phiếu gốc (BA 3.4). */
    private fun checkStocktakeBarrier(original: LockedDocument) {
        val postedAt = requireNotNull(original.postedAt)
        val blocking = jdbc.sql(
            "SELECT DISTINCT t.id FROM stocktake_lines s JOIN documents t ON t.id = s.document_id " +
                "WHERE t.status = 'POSTED' AND t.id <> :o AND s.counted_at >= :posted " +
                "AND s.sku_id IN (SELECT sku_id FROM stock_movements WHERE document_id = :o) ORDER BY t.id",
        ).param("o", original.id).param("posted", postedAt).query { rs, _ -> rs.getLong(1) }.list()
        if (blocking.isNotEmpty()) {
            throw ApiException(
                HttpStatus.CONFLICT, "STOCKTAKE_CONFLICT", "Xung đột kiểm kê",
                "Đã có kiểm kê được duyệt (đếm sau khi phiếu gốc ghi sổ) trên SKU của phiếu; kiểm kê đã phản ánh thực tế, không đảo được. Sửa sai bằng đợt kiểm kê mới.",
                extras = mapOf("documentId" to original.id, "stocktakeIds" to blocking),
            )
        }
    }

    /**
     * Phiếu đảo giảm tồn các lô mà phiếu gốc đã tăng (RECEIPT, OPENING). Biến động đảo có `occurred_at` = lúc duyệt, sau mọi biến động
     * đã có, nên tổng chạy chỉ đổi tại mốc cuối: điều kiện là tồn còn giảm được tại thời điểm hiện tại. Dùng [LotAvailability] (cùng công thức
     * tồn lịch sử của 3.3) với t = `clock_timestamp()` sau khi đã giữ khóa SKU; nếu có biến động nào sau t thì giới hạn lịch sử cũng được áp.
     * Đảo ISSUE, WASTE chỉ tăng tồn (trả về đúng lô cũ, kể cả lô hết hạn) nên không cần kiểm tra.
     */
    private fun checkStock(original: LockedDocument) {
        val reductions = jdbc.sql(
            "SELECT lot_id, sku_id, sum(qty_delta) AS q FROM stock_movements WHERE document_id = :o GROUP BY lot_id, sku_id HAVING sum(qty_delta) > 0 ORDER BY lot_id",
        ).param("o", original.id).query { rs, _ -> Reduction(rs.getLong("lot_id"), rs.getLong("sku_id"), rs.getLong("q")) }.list()
        if (reductions.isEmpty()) return
        val now = jdbc.sql("SELECT clock_timestamp()").query { rs, _ -> rs.getObject(1, OffsetDateTime::class.java) }.single()
        val caps = availability.caps(reductions.map { it.skuId }.distinct(), original.locationId, now).associateBy { it.lotId }
        val short = reductions.filter { (caps[it.lotId]?.atTime ?: 0L) < it.qty }
        if (short.isEmpty()) return
        val meta = availability.lots(short.map { it.lotId })
        val skus = jdbc.sql("SELECT id, code, base_unit FROM skus WHERE id IN (:ids)").param("ids", short.map { it.skuId }.distinct())
            .query { rs, _ -> Triple(rs.getLong("id"), rs.getString("code"), rs.getString("base_unit")) }.list().associateBy { it.first }
        val items = short.map {
            val cap = caps[it.lotId]
            val sku = skus.getValue(it.skuId)
            ShortageItem(
                ShortageKind.NOW.code, it.skuId, sku.second, it.lotId, meta[it.lotId]?.lotCode, it.qty,
                cap?.atTime ?: 0L, cap?.now ?: 0L, sku.third,
            )
        }
        throw ApiException(
            HttpStatus.CONFLICT, ShortageKind.NOW.code, "Không đủ tồn kho",
            "Đảo phiếu sẽ làm âm tồn lô (hàng của phiếu gốc đã được dùng bớt). Không có gì được ghi.",
            extras = mapOf("items" to items),
        )
    }
}

/**
 * Hủy phiếu DRAFT (D6, docs/04 mục 6): người tạo phiếu hoặc MANAGER trở lên, bắt buộc lý do. Từ chối yêu cầu đảo = hủy DRAFT bởi người
 * đủ quyền. Không hủy phiếu đã ghi sổ (đảo phiếu thay thế). Khóa phiếu `FOR UPDATE` rồi mới đọc lại actor và trạng thái, nên tranh chấp với
 * duyệt (`post_document` khóa cùng dòng) hoặc ghi số đếm (`record_stocktake_count` khóa `FOR SHARE`) được tuần tự hóa.
 * Lý do hủy lưu ở audit `CANCEL` (`documents.reason` là lý do của chính phiếu và không được cập nhật). Hủy lại phiếu đã hủy: no-op, không audit lần hai.
 */
@Service
class DocumentCancelService(
    private val retry: DeadlockRetry,
    private val jdbc: JdbcClient,
    private val actors: ActorGuard,
    private val locks: DocumentLocks,
    private val audit: AuditService,
    private val reader: DocumentReader,
) {

    fun cancel(actor: AuthenticatedUser, documentId: Long, req: CancelRequest): CommandOutcome {
        val cmd = ReversalRequestParser.parseCancel(documentId, req)
        return retry.run { execute(actor.id, cmd) }
    }

    private fun execute(actorId: Long, cmd: CancelCommand): CommandOutcome {
        val doc = locks.lock(cmd.documentId) ?: throw Problems.notFound("phiếu")
        val me = actors.reload(actorId)
        val byCreator = me.id == doc.createdBy
        if (!byCreator && me.role != Role.OWNER && me.role != Role.MANAGER) {
            throw ApiException(
                HttpStatus.FORBIDDEN, "PERMISSION_DENIED", "Không đủ quyền thực hiện", "Chỉ người tạo phiếu hoặc MANAGER trở lên được hủy phiếu DRAFT.",
            )
        }
        when (doc.status) {
            "CANCELLED" -> return CommandOutcome(requireNotNull(reader.find(doc.id, me.role)), true)
            "DRAFT" -> Unit
            else -> throw Problems.conflict(
                "STATE_CONFLICT", "Trạng thái không cho phép thao tác",
                "Chỉ hủy được phiếu DRAFT. Phiếu đã ghi sổ không hủy trực tiếp; dùng đảo phiếu.",
            )
        }
        val n = jdbc.sql("UPDATE documents SET status = 'CANCELLED' WHERE id = :id AND status = 'DRAFT'").param("id", doc.id).update()
        if (n != 1) throw Problems.conflict("STATE_CONFLICT", "Trạng thái không cho phép thao tác", "Phiếu không còn ở trạng thái DRAFT.")
        val detail = linkedMapOf<String, Any?>("type" to doc.type, "reason" to cmd.reason, "byCreator" to byCreator)
        if (doc.reversesDocumentId != null) detail["reversesDocumentId"] = doc.reversesDocumentId
        audit.record(me.id, DocumentAudit.CANCEL, DocumentAudit.ENTITY, doc.id, detail)
        return CommandOutcome(requireNotNull(reader.find(doc.id, me.role)), false)
    }
}
