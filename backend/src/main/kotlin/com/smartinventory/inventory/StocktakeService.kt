package com.smartinventory.inventory

import com.smartinventory.audit.AuditService
import com.smartinventory.error.ApiException
import com.smartinventory.error.FieldViolation
import com.smartinventory.error.Problems
import com.smartinventory.security.AuthenticatedUser
import com.smartinventory.user.Role
import org.springframework.http.HttpStatus
import org.springframework.jdbc.core.simple.JdbcClient
import org.springframework.stereotype.Service

class StocktakeOutcome(val view: StocktakeView, val replayed: Boolean)
class StocktakeCountOutcome(val count: StocktakeCountView, val replayed: Boolean)
class StocktakeApproveOutcome(val view: StocktakeApprovalView, val replayed: Boolean)

/**
 * Nền tảng kiểm kê và ghi số đếm (3.4.2, BA 3.5). KHÔNG đụng `stock_movements` hay `stock_balances` (duyệt và ghi sổ là 3.4.3).
 *
 * Tạo đợt, trong một transaction: khóa tư vấn requestId -> khóa SKU của phạm vi (id tăng dần, `FOR NO KEY UPDATE`) -> đọc lại actor
 * -> tra idempotency -> SKU tồn tại, không nằm trong đợt mở khác, đều còn lô tồn -> INSERT phiếu STOCKTAKE DRAFT + dòng chưa đếm
 * -> khóa idempotency -> audit `STOCKTAKE_CREATE`. Toàn bộ hoặc không gì cả: SKU nào sai thì cả request bị từ chối.
 *
 * Ghi số đếm, trong một transaction: khóa tư vấn requestId -> phiếu `FOR SHARE` -> SKU của lô `FOR NO KEY UPDATE` (cùng thứ tự với
 * `record_stocktake_count`, `post_document`, hủy DRAFT) -> đọc lại actor -> replay (lịch sử theo requestId) -> trạng thái, phạm vi, quy tắc ghi
 * chú -> `record_stocktake_count` -> audit `STOCKTAKE_COUNT` (chứa note của chính lần đếm này). Replay trả bản chụp của lần đếm gốc,
 * không ghi gì và không đổi số đếm hiện tại.
 */
@Service
class StocktakeService(
    private val retry: DeadlockRetry,
    private val jdbc: JdbcClient,
    private val idem: IdempotencyService,
    private val actors: ActorGuard,
    private val audit: AuditService,
    private val reader: StocktakeReader,
    private val totals: SkuTotalGuard,
) {

    fun create(actor: AuthenticatedUser, req: StocktakeCreateRequest): StocktakeOutcome {
        val cmd = StocktakeRequestParser.parseCreate(req)
        val hash = StocktakePayload.hashCreate(cmd)
        return withIdempotencyFallback { executeCreate(actor.id, cmd, hash) }
    }

    fun count(actor: AuthenticatedUser, stocktakeId: Long, req: StocktakeCountRequest): StocktakeCountOutcome {
        val cmd = StocktakeRequestParser.parseCount(stocktakeId, req)
        return withIdempotencyFallback { executeCount(actor.id, cmd) }
    }

    /**
     * Duyệt và ghi sổ chênh lệch (3.4.3). Một transaction: khóa tư vấn requestId -> phiếu `FOR UPDATE` -> SKU của đợt tăng dần
     * `FOR NO KEY UPDATE` (cùng thứ tự `post_document`) -> đọc lại actor -> idempotency -> trạng thái, người từng đếm, đầy đủ, hồi tố, tồn lịch sử
     * -> `post_document` -> audit `APPROVE`. Mọi kiểm tra dùng dữ liệu đọc SAU khi đã giữ khóa.
     */
    fun approve(actor: AuthenticatedUser, stocktakeId: Long, req: StocktakeApproveRequest): StocktakeApproveOutcome {
        val cmd = StocktakeRequestParser.parseApprove(stocktakeId, req)
        val hash = StocktakePayload.hashApprove(cmd)
        return withIdempotencyFallback { executeApprove(actor.id, cmd, hash) }
    }

    private fun <T> withIdempotencyFallback(block: () -> T): T =
        try {
            retry.run(block)
        } catch (e: Exception) {
            if (SqlStates.has(e, SqlStates.IDEMPOTENCY)) retry.run(block) else throw e
        }

    private class LotRow(val lotId: Long, val skuId: Long)

    private fun executeCreate(actorId: Long, cmd: StocktakeCreateCommand, hash: String): StocktakeOutcome {
        idem.lock(cmd.requestId)
        val found = jdbc.sql("SELECT id FROM skus WHERE id IN (:ids) ORDER BY id FOR NO KEY UPDATE")
            .param("ids", cmd.sortedSkuIds).query { rs, _ -> rs.getLong(1) }.list().toSet()
        val me = actors.reload(actorId)
        actors.requireRole(me, Role.OWNER, Role.MANAGER)

        idem.find(cmd.requestId)?.let { stored ->
            val docId = idem.verify(stored, me.id, StocktakePayload.DOC_TYPE, hash)
            return StocktakeOutcome(requireNotNull(reader.view(docId, DEFAULT_VIEW)), true)
        }

        val missing = cmd.skuIds.mapIndexedNotNull { i, id -> if (id in found) null else FieldViolation("skuIds[$i]", "SKU $id không tồn tại") }
        if (missing.isNotEmpty()) throw Problems.validation(missing)

        val busy = jdbc.sql(
            "SELECT DISTINCT l.sku_id, d.id AS doc_id FROM stocktake_lines l JOIN documents d ON d.id = l.document_id " +
                "WHERE d.status = 'DRAFT' AND l.sku_id IN (:ids) ORDER BY l.sku_id, d.id",
        ).param("ids", cmd.sortedSkuIds).query { rs, _ -> Pair(rs.getLong("sku_id"), rs.getLong("doc_id")) }.list()
        if (busy.isNotEmpty()) {
            throw ApiException(
                HttpStatus.CONFLICT, "STOCKTAKE_SKU_BUSY", "SKU đang nằm trong đợt kiểm kê mở khác",
                "Mỗi SKU chỉ nằm trong một đợt kiểm kê đang mở. Duyệt hoặc hủy đợt đó trước, hoặc bỏ SKU khỏi phạm vi.",
                extras = mapOf("skuIds" to busy.map { it.first }.distinct(), "stocktakeIds" to busy.map { it.second }.distinct()),
            )
        }

        val locationId = jdbc.sql("SELECT id FROM locations WHERE code = 'MAIN'").query { rs, _ -> rs.getLong(1) }.single()
        val lots = jdbc.sql(
            "SELECT l.sku_id, b.lot_id FROM stock_balances b JOIN lots l ON l.id = b.lot_id " +
                "WHERE b.location_id = :loc AND b.quantity > 0 AND l.sku_id IN (:ids) ORDER BY l.sku_id, b.lot_id",
        ).param("loc", locationId).param("ids", cmd.sortedSkuIds).query { rs, _ -> LotRow(rs.getLong("lot_id"), rs.getLong("sku_id")) }.list()
        val withStock = lots.map { it.skuId }.toSet()
        val empty = cmd.skuIds.filter { it !in withStock }
        if (empty.isNotEmpty()) {
            throw ApiException(
                HttpStatus.UNPROCESSABLE_CONTENT, "EMPTY_SCOPE", "Có SKU không còn lô tồn",
                "Mọi SKU được chọn phải còn ít nhất một lô có tồn. Không có đợt nào được tạo; bỏ các SKU này khỏi danh sách.",
                extras = mapOf("skuIds" to empty),
            )
        }
        if (lots.size > StocktakeRequestParser.MAX_LINES) {
            throw Problems.validation(
                listOf(FieldViolation("skuIds", "phạm vi có ${lots.size} dòng (lô còn tồn), tối đa ${StocktakeRequestParser.MAX_LINES}; chia thành nhiều đợt")),
            )
        }

        val docId = jdbc.sql(
            "INSERT INTO documents(doc_type, location_id, occurred_at, created_at, created_by, reason, source_type) " +
                "VALUES ('STOCKTAKE', :loc, clock_timestamp(), now(), :by, :reason, 'MANUAL') RETURNING id",
        ).param("loc", locationId).param("by", me.id).param("reason", cmd.reason).query { rs, _ -> rs.getLong(1) }.single()
        val inserted = jdbc.sql(
            "INSERT INTO stocktake_lines(document_id, sku_id, lot_id) SELECT :doc, l.sku_id, b.lot_id FROM stock_balances b JOIN lots l ON l.id = b.lot_id " +
                "WHERE b.location_id = :loc AND b.quantity > 0 AND l.sku_id IN (:ids) ORDER BY l.sku_id, b.lot_id",
        ).param("doc", docId).param("loc", locationId).param("ids", cmd.sortedSkuIds).update()
        check(inserted == lots.size) { "Số dòng kiểm kê tạo ra ($inserted) khác số lô đã đếm (${lots.size})" }
        jdbc.sql("INSERT INTO idempotency_keys(request_id, document_id, actor_id, payload_hash) VALUES (CAST(:rid AS uuid), :doc, :actor, :hash)")
            .param("rid", cmd.requestId.toString()).param("doc", docId).param("actor", me.id).param("hash", hash).update()
        audit.record(
            me.id, StocktakeAudit.CREATE, DocumentAudit.ENTITY, docId,
            linkedMapOf("reason" to cmd.reason, "skuIds" to cmd.sortedSkuIds, "lineCount" to lots.size, "request_id" to cmd.requestId.toString()),
        )
        return StocktakeOutcome(requireNotNull(reader.view(docId, DEFAULT_VIEW)), false)
    }

    private class DocRow(val id: Long, val type: String, val status: String, val locationId: Long)
    private class HistoryRow(val id: Long, val documentId: Long, val lotId: Long, val countedBy: Long, val countedQty: Long)

    private fun executeCount(actorId: Long, cmd: StocktakeCountCommand): StocktakeCountOutcome {
        idem.lock(cmd.requestId)
        // Cùng thứ tự với record_stocktake_count: phiếu FOR SHARE rồi SKU FOR NO KEY UPDATE.
        val doc = jdbc.sql("SELECT id, doc_type, status, location_id FROM documents WHERE id = :id FOR SHARE").param("id", cmd.stocktakeId)
            .query { rs, _ -> DocRow(rs.getLong("id"), rs.getString("doc_type"), rs.getString("status"), rs.getLong("location_id")) }
            .optional().orElse(null)
        val skuId = jdbc.sql("SELECT sku_id FROM lots WHERE id = :id").param("id", cmd.lotId).query { rs, _ -> rs.getLong(1) }.optional().orElse(null)
        if (skuId != null) jdbc.sql("SELECT id FROM skus WHERE id = :id FOR NO KEY UPDATE").param("id", skuId).query { rs, _ -> rs.getLong(1) }.list()
        val me = actors.reload(actorId)

        if (doc == null || doc.type != "STOCKTAKE") throw Problems.notFound("phiếu kiểm kê")
        if (skuId == null) throw Problems.validation(listOf(FieldViolation("lotId", "lô không tồn tại")))
        val factor = jdbc.sql("SELECT factor FROM sku_units WHERE id = :id AND sku_id = :sku").param("id", cmd.unitId).param("sku", skuId)
            .query { rs, _ -> rs.getLong(1) }.optional().orElse(null)
            ?: throw Problems.validation(listOf(FieldViolation("unitId", "đơn vị không tồn tại hoặc không thuộc SKU của lô")))
        val base = when (val b = StocktakeRequestParser.baseQty(cmd.enteredQty, factor)) {
            is BaseQty.Ok -> b.value
            BaseQty.NotIntegral -> throw Problems.validation(listOf(FieldViolation("enteredQty", "quy đổi ra đơn vị gốc không phải số nguyên (không làm tròn)")))
            BaseQty.OutOfRange -> throw Problems.validation(listOf(FieldViolation("enteredQty", "vượt phạm vi cho phép")))
        }

        // Gửi lại: bản chụp của lần đếm gốc, không ghi gì, kể cả khi đã có lần đếm mới hơn hoặc phiếu đã hủy hoặc đã duyệt.
        val prior = jdbc.sql(
            "SELECT id, document_id, lot_id, counted_by, counted_qty FROM stocktake_count_history WHERE request_id = CAST(:rid AS uuid)",
        ).param("rid", cmd.requestId.toString()).query { rs, _ ->
            HistoryRow(rs.getLong("id"), rs.getLong("document_id"), rs.getLong("lot_id"), rs.getLong("counted_by"), rs.getLong("counted_qty"))
        }.optional().orElse(null)
        if (prior != null) {
            if (prior.documentId != doc.id || prior.lotId != cmd.lotId || prior.countedBy != me.id || prior.countedQty != base) throw conflict()
            return StocktakeCountOutcome(requireNotNull(reader.count(prior.id)), true)
        }
        // Chiều ngược lại của idempotency chéo: requestId đã dùng cho phiếu khác (idempotency_keys).
        if (idem.find(cmd.requestId) != null) throw conflict()

        when (doc.status) {
            "DRAFT" -> Unit
            else -> throw Problems.conflict("STATE_CONFLICT", "Trạng thái không cho phép thao tác", "Chỉ ghi số đếm trên đợt kiểm kê DRAFT (trạng thái hiện tại: ${doc.status}).")
        }
        val inScope = jdbc.sql("SELECT 1 FROM stocktake_lines WHERE document_id = :doc AND sku_id = :sku LIMIT 1")
            .param("doc", doc.id).param("sku", skuId).query { _, _ -> 1 }.optional().isPresent
        if (!inScope) {
            throw ApiException(
                HttpStatus.UNPROCESSABLE_CONTENT, "LOT_NOT_IN_SCOPE", "Lô ngoài phạm vi kiểm kê",
                "SKU của lô này không thuộc phạm vi đợt kiểm kê. Chỉ lô của SKU đã chọn khi tạo đợt mới được đếm.",
                extras = mapOf("lotId" to cmd.lotId, "skuId" to skuId),
            )
        }
        // Tồn hệ thống đọc sau khi đã giữ khóa SKU: không biến động nào chen vào được, nên bằng đúng số `record_stocktake_count` sẽ chụp.
        val system = jdbc.sql("SELECT coalesce((SELECT quantity FROM stock_balances WHERE lot_id = :lot AND location_id = :loc), 0)")
            .param("lot", cmd.lotId).param("loc", doc.locationId).query { rs, _ -> rs.getLong(1) }.single()
        if (cmd.note == null && StocktakeRules.noteRequired(base, system)) {
            throw ApiException(
                HttpStatus.UNPROCESSABLE_CONTENT, "NOTE_REQUIRED", "Cần ghi chú cho độ lệch này",
                "Lệch trên ${StocktakeRules.NOTE_THRESHOLD_PERCENT}% so với tồn hệ thống, hoặc đếm 0 khi tồn > 0, hoặc tồn 0 mà đếm > 0: bắt buộc ghi chú (trường note, 3-200 ký tự).",
                extras = mapOf("field" to "note", "systemQty" to system, "countedQty" to base, "variance" to StocktakeRules.variance(base, system)),
            )
        }
        val previous = jdbc.sql("SELECT counted_qty FROM stocktake_lines WHERE document_id = :doc AND lot_id = :lot")
            .param("doc", doc.id).param("lot", cmd.lotId).query { rs, _ -> rs.getObject(1) as Long? }.optional().orElse(null)

        jdbc.sql("SELECT record_stocktake_count(:doc, :lot, :actor, :qty, CAST(:rid AS uuid), CAST(:note AS text))")
            .param("doc", doc.id).param("lot", cmd.lotId).param("actor", me.id).param("qty", base).param("rid", cmd.requestId.toString())
            .param("note", cmd.note).query { rs, _ -> rs.getLong(1) }.single()
        val historyId = jdbc.sql("SELECT id FROM stocktake_count_history WHERE request_id = CAST(:rid AS uuid)")
            .param("rid", cmd.requestId.toString()).query { rs, _ -> rs.getLong(1) }.single()
        audit.record(
            me.id, StocktakeAudit.COUNT, DocumentAudit.ENTITY, doc.id,
            linkedMapOf(
                "lotId" to cmd.lotId, "skuId" to skuId, "countedQty" to base, "systemQty" to system, "previousQty" to previous,
                "note" to cmd.note, "request_id" to cmd.requestId.toString(),
            ),
        )
        return StocktakeCountOutcome(requireNotNull(reader.count(historyId)), false)
    }

    private class ApprovalDoc(val id: Long, val type: String, val status: String, val locationId: Long)
    private class AdjRow(val lotId: Long, val skuId: Long, val system: Long, val counted: Long, val countedAt: java.time.Instant, val pre: Long)

    private fun executeApprove(actorId: Long, cmd: StocktakeApproveCommand, hash: String): StocktakeApproveOutcome {
        idem.lock(cmd.requestId)
        val doc = jdbc.sql("SELECT id, doc_type, status, location_id FROM documents WHERE id = :id FOR UPDATE").param("id", cmd.stocktakeId)
            .query { rs, _ -> ApprovalDoc(rs.getLong("id"), rs.getString("doc_type"), rs.getString("status"), rs.getLong("location_id")) }
            .optional().orElse(null)
        if (doc == null || doc.type != StocktakePayload.DOC_TYPE) throw Problems.notFound("phiếu kiểm kê")
        jdbc.sql("SELECT id FROM skus WHERE id IN (SELECT sku_id FROM stocktake_lines WHERE document_id = :doc) ORDER BY id FOR NO KEY UPDATE")
            .param("doc", doc.id).query { rs, _ -> rs.getLong(1) }.list()
        val me = actors.reload(actorId)
        actors.requireRole(me, Role.OWNER, Role.MANAGER)

        idem.find(cmd.requestId)?.let { stored ->
            val docId = idem.verify(stored, me.id, StocktakePayload.DOC_TYPE, hash)
            val view = reader.approval(docId) ?: throw conflict()
            return StocktakeApproveOutcome(view, true)
        }

        when (doc.status) {
            "DRAFT" -> Unit
            "CANCELLED" -> throw Problems.conflict("STATE_CONFLICT", "Trạng thái không cho phép thao tác", "Đợt kiểm kê đã bị hủy.")
            else -> throw Problems.conflict("STATE_CONFLICT", "Trạng thái không cho phép thao tác", "Đợt kiểm kê đã được duyệt và ghi sổ.")
        }
        val counted = jdbc.sql("SELECT 1 FROM stocktake_count_history WHERE document_id = :doc AND counted_by = :me LIMIT 1")
            .param("doc", doc.id).param("me", me.id).query { _, _ -> 1 }.optional().isPresent
        if (counted) {
            throw ApiException(
                HttpStatus.FORBIDDEN, "PERMISSION_DENIED", "Không đủ quyền thực hiện",
                "Người đã trực tiếp đếm trong đợt này không được duyệt, kể cả khi số đếm của họ đã bị ghi đè. Cần người khác duyệt.",
            )
        }
        if (jdbc.sql("SELECT 1 FROM stocktake_unverifiable WHERE document_id = :doc").param("doc", doc.id).query { _, _ -> 1 }.optional().isPresent) {
            throw Problems.conflict("STOCKTAKE_CONFLICT", "Xung đột kiểm kê", "Đợt kiểm kê mở trước V2, không xác minh được người đếm: hãy hủy và tạo đợt mới.")
        }

        checkComplete(doc)
        checkNotRetroactive(doc)

        val adjustments = jdbc.sql(
            "SELECT l.lot_id, l.sku_id, l.system_qty, l.counted_qty, l.counted_at, coalesce(b.quantity, 0) AS pre FROM stocktake_lines l " +
                "LEFT JOIN stock_balances b ON b.lot_id = l.lot_id AND b.location_id = :loc " +
                "WHERE l.document_id = :doc AND l.counted_qty <> l.system_qty ORDER BY l.lot_id",
        ).param("doc", doc.id).param("loc", doc.locationId).query { rs, _ ->
            AdjRow(
                rs.getLong("lot_id"), rs.getLong("sku_id"), rs.getLong("system_qty"), rs.getLong("counted_qty"),
                rs.getObject("counted_at", java.time.OffsetDateTime::class.java).toInstant(), rs.getLong("pre"),
            )
        }.list()
        checkHistory(doc, adjustments)
        // S3: mức tăng ròng theo SKU = tổng (đếm - system_qty) của các lô điều chỉnh, đúng công thức qty_delta của post_document (V2); SKU đã khóa, chưa ghi gì.
        totals.requireRoom(adjustments.groupBy { it.skuId }.mapValues { (_, rows) -> rows.fold(java.math.BigInteger.ZERO) { a, r -> a.add(java.math.BigInteger.valueOf(r.counted)).subtract(java.math.BigInteger.valueOf(r.system)) } })

        jdbc.sql("SELECT post_document(:doc, :actor, CAST(:rid AS uuid), :hash)")
            .param("doc", doc.id).param("actor", me.id).param("rid", cmd.requestId.toString()).param("hash", hash)
            .query { rs, _ -> rs.getLong(1) }.single()
        audit.record(
            me.id, DocumentAudit.APPROVE, DocumentAudit.ENTITY, doc.id,
            linkedMapOf(
                "type" to StocktakePayload.DOC_TYPE, "reason" to cmd.reason, "request_id" to cmd.requestId.toString(),
                "adjustedLines" to adjustments.size,
                // Tồn ngay trước khi ghi sổ của từng lô điều chỉnh: nguồn của driftQty, để replay không tính lại theo tồn hiện tại.
                "adjustments" to adjustments.map { linkedMapOf("lotId" to it.lotId, "preQty" to it.pre) },
            ),
        )
        return StocktakeApproveOutcome(requireNotNull(reader.approval(doc.id)), false)
    }

    /** Mọi dòng đã đếm (null KHÔNG phải 0) và không còn lô còn tồn của SKU trong phạm vi mà chưa có dòng. Đọc sau khi giữ khóa SKU. */
    private fun checkComplete(doc: ApprovalDoc) {
        val uncounted = jdbc.sql("SELECT id, sku_id, lot_id FROM stocktake_lines WHERE document_id = :doc AND counted_qty IS NULL ORDER BY id")
            .param("doc", doc.id).query { rs, _ -> linkedMapOf<String, Any?>("lineId" to rs.getLong(1), "skuId" to rs.getLong(2), "lotId" to rs.getLong(3)) }.list()
        val unlisted = jdbc.sql(
            "SELECT lt.sku_id, b.lot_id, b.quantity FROM stock_balances b JOIN lots lt ON lt.id = b.lot_id " +
                "WHERE b.location_id = :loc AND b.quantity > 0 AND lt.sku_id IN (SELECT sku_id FROM stocktake_lines WHERE document_id = :doc) " +
                "AND NOT EXISTS (SELECT 1 FROM stocktake_lines x WHERE x.document_id = :doc AND x.lot_id = b.lot_id) ORDER BY b.lot_id",
        ).param("doc", doc.id).param("loc", doc.locationId)
            .query { rs, _ -> linkedMapOf<String, Any?>("skuId" to rs.getLong(1), "lotId" to rs.getLong(2), "currentQty" to rs.getLong(3)) }.list()
        if (uncounted.isEmpty() && unlisted.isEmpty()) return
        throw ApiException(
            HttpStatus.CONFLICT, "STOCKTAKE_INCOMPLETE", "Đợt kiểm kê chưa đầy đủ",
            "Còn dòng chưa đếm hoặc lô còn tồn chưa có dòng. Chưa đếm không phải là 0: đếm đủ (kể cả đếm 0 kèm ghi chú), hoặc hủy đợt và tạo đợt mới.",
            extras = mapOf(
                "uncountedTotal" to uncounted.size, "uncountedLines" to uncounted.take(EXTRAS_LIMIT),
                "unlistedTotal" to unlisted.size, "unlistedLots" to unlisted.take(EXTRAS_LIMIT), "limit" to EXTRAS_LIMIT,
            ),
        )
    }

    /** Cùng điều kiện với `post_document` (V2): có biến động hồi tố trên SKU sau lúc đếm thì số đếm không còn đúng, phải đếm lại. */
    private fun checkNotRetroactive(doc: ApprovalDoc) {
        val lines = jdbc.sql(
            "SELECT DISTINCT s.id, s.sku_id, s.lot_id FROM stocktake_lines s " +
                "JOIN stock_movements m ON m.sku_id = s.sku_id AND m.created_at > s.counted_at " +
                "JOIN documents md ON md.id = m.document_id LEFT JOIN documents orig ON orig.id = md.reverses_document_id " +
                "WHERE s.document_id = :doc AND (m.occurred_at <= s.counted_at OR orig.posted_at <= s.counted_at) ORDER BY s.id",
        ).param("doc", doc.id).query { rs, _ -> linkedMapOf<String, Any?>("lineId" to rs.getLong(1), "skuId" to rs.getLong(2), "lotId" to rs.getLong(3)) }.list()
        if (lines.isEmpty()) return
        throw ApiException(
            HttpStatus.CONFLICT, "STOCKTAKE_RETROACTIVE", "Có biến động hồi tố sau khi đếm",
            "Sau lúc đếm có phiếu ghi lùi hoặc đảo phiếu có trước lúc đếm trên SKU của các dòng này: hãy đếm lại các dòng đó.",
            extras = mapOf("total" to lines.size, "lines" to lines.take(EXTRAS_LIMIT), "limit" to EXTRAS_LIMIT),
        )
    }

    /**
     * Tồn lịch sử của từng lô điều chỉnh sau khi áp điều chỉnh tại `counted_at` (thứ tự (occurred_at, id); điều chỉnh sau các biến động đã có cùng
     * thời điểm). Có điểm âm ở bất kỳ mốc nào (kể cả khi tồn hiện tại sau điều chỉnh vẫn không âm) thì từ chối: đếm lại dời `counted_at` về hiện tại.
     */
    private fun checkHistory(doc: ApprovalDoc, adjustments: List<AdjRow>) {
        if (adjustments.isEmpty()) return
        val byLot = HashMap<Long, MutableList<Movement>>()
        jdbc.sql(
            "SELECT lot_id, occurred_at, id, qty_delta FROM stock_movements WHERE location_id = :loc AND lot_id IN (:lots) ORDER BY lot_id, occurred_at, id",
        ).param("loc", doc.locationId).param("lots", adjustments.map { it.lotId }).query { rs, _ ->
            byLot.getOrPut(rs.getLong("lot_id")) { ArrayList() }
                .add(Movement(rs.getObject("occurred_at", java.time.OffsetDateTime::class.java).toInstant(), rs.getLong("id"), rs.getLong("qty_delta")))
            0
        }.list()
        val bad = adjustments.mapNotNull { a ->
            StocktakeHistory.worstPoint(a.lotId, byLot[a.lotId] ?: emptyList(), StocktakeAdjustment(a.lotId, a.countedAt, a.counted - a.system))?.let { a to it }
        }
        if (bad.isEmpty()) return
        throw ApiException(
            HttpStatus.CONFLICT, "STOCKTAKE_HISTORY_NEGATIVE", "Điều chỉnh làm tồn lịch sử âm",
            "Áp điều chỉnh tại thời điểm đếm làm tồn của lô âm ở một mốc trong quá khứ (có xuất sau lúc đếm trước khi có nhập). Hãy đếm lại các lô này.",
            extras = mapOf(
                "total" to bad.size, "limit" to EXTRAS_LIMIT,
                "items" to bad.take(EXTRAS_LIMIT).map { (a, v) -> linkedMapOf<String, Any?>("skuId" to a.skuId, "lotId" to a.lotId, "at" to v.at.toString(), "running" to v.running) },
            ),
        )
    }

    private fun conflict() = ApiException(
        HttpStatus.CONFLICT, "IDEMPOTENCY_CONFLICT", "Xung đột request_id",
        "requestId này đã được dùng cho một yêu cầu khác (người thực hiện, phiếu, lô, số đếm hoặc loại thao tác khác nhau).",
    )

    private companion object {
        const val EXTRAS_LIMIT = 50
        val DEFAULT_VIEW = StocktakeViewQuery(null, null, null, 0, StocktakeRequestParser.DEFAULT_SIZE)
    }
}
