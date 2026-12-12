package com.smartinventory.inventory

import com.smartinventory.support.scalarLong
import java.sql.Connection

/**
 * Bất biến toàn cục của sổ cái (3.3.4; bổ sung đảo phiếu và hủy DRAFT ở 3.4.1). Mỗi truy vấn đếm số vi phạm; kỳ vọng luôn bằng 0.
 * Bản PowerShell tương ứng nằm ở ops/tests/Invariants.Tests.ps1 (cùng điều kiện).
 */
object LedgerInvariants {
    val CHECKS: Map<String, String> = linkedMapOf(
        "balance_equals_ledger" to
            "SELECT count(*) FROM (SELECT lot_id, location_id, sum(qty_delta) s FROM stock_movements GROUP BY lot_id, location_id) m " +
            "FULL JOIN stock_balances b ON b.lot_id = m.lot_id AND b.location_id = m.location_id " +
            "WHERE coalesce(m.s, 0) <> coalesce(b.quantity, 0)",
        "no_negative_balance" to "SELECT count(*) FROM stock_balances WHERE quantity < 0",
        "historical_stock_never_negative" to
            "SELECT count(*) FROM (SELECT sum(qty_delta) OVER (PARTITION BY lot_id, location_id ORDER BY occurred_at, id " +
            "ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW) AS running FROM stock_movements) x WHERE running < 0",
        "posted_doc_movements_match_lines" to
            "SELECT count(*) FROM documents d WHERE d.status IN ('POSTED','REVERSED') AND d.doc_type IN ('OPENING','RECEIPT','ISSUE','WASTE') AND " +
            "(SELECT coalesce(sum(base_qty), 0) FROM document_lines l WHERE l.document_id = d.id) <> " +
            "(SELECT coalesce(sum(abs(qty_delta)), 0) FROM stock_movements m WHERE m.document_id = d.id)",
        "exactly_one_post_audit_per_posted_doc" to
            "SELECT count(*) FROM documents d WHERE d.status IN ('POSTED','REVERSED') AND " +
            "(SELECT count(*) FROM audit_log a WHERE a.action = 'POST' AND a.entity_type = 'document' AND a.entity_id = d.id) <> 1",
        "no_post_audit_without_document" to
            "SELECT count(*) FROM audit_log a WHERE a.action = 'POST' AND a.entity_type = 'document' AND NOT EXISTS (SELECT 1 FROM documents d WHERE d.id = a.entity_id)",
        "idempotency_key_has_document" to
            "SELECT count(*) FROM idempotency_keys k WHERE NOT EXISTS (SELECT 1 FROM documents d WHERE d.id = k.document_id)",
        "daily_consumption_equals_issue_movements" to
            "SELECT abs((SELECT coalesce(sum(qty), 0) FROM v_daily_consumption) - " +
            "(SELECT coalesce(-sum(m.qty_delta), 0) FROM stock_movements m JOIN documents d ON d.id = m.document_id WHERE d.doc_type = 'ISSUE' AND d.status = 'POSTED'))",
        // 3.4.1: đảo phiếu và hủy DRAFT
        "only_posted_documents_have_movements" to
            "SELECT count(*) FROM stock_movements m JOIN documents d ON d.id = m.document_id WHERE d.status NOT IN ('POSTED','REVERSED')",
        "reversal_mirrors_original_per_lot" to
            "SELECT count(*) FROM documents r WHERE r.doc_type = 'REVERSAL' AND r.status = 'POSTED' AND EXISTS (" +
            "SELECT 1 FROM (SELECT lot_id, sum(qty_delta) q FROM stock_movements WHERE document_id = r.id GROUP BY lot_id) a " +
            "FULL JOIN (SELECT lot_id, -sum(qty_delta) q FROM stock_movements WHERE document_id = r.reverses_document_id GROUP BY lot_id) b " +
            "ON a.lot_id = b.lot_id WHERE a.q IS DISTINCT FROM b.q)",
        "reversed_iff_posted_reversal" to
            "SELECT count(*) FROM documents o WHERE (o.status = 'REVERSED') <> EXISTS " +
            "(SELECT 1 FROM documents r WHERE r.reverses_document_id = o.id AND r.doc_type = 'REVERSAL' AND r.status = 'POSTED')",
        "posted_reversal_has_one_approve_audit" to
            "SELECT count(*) FROM documents r WHERE r.doc_type = 'REVERSAL' AND r.status = 'POSTED' AND " +
            "(SELECT count(*) FROM audit_log a WHERE a.action = 'APPROVE' AND a.entity_type = 'document' AND a.entity_id = r.id) <> 1",
        "cancelled_document_has_one_cancel_audit" to
            "SELECT count(*) FROM documents d WHERE d.status = 'CANCELLED' AND " +
            "(SELECT count(*) FROM audit_log a WHERE a.action = 'CANCEL' AND a.entity_type = 'document' AND a.entity_id = d.id) <> 1",
        // 3.4.2: kiểm kê
        "stocktake_count_audit_has_history" to
            "SELECT count(*) FROM audit_log a WHERE a.action = 'STOCKTAKE_COUNT' AND NOT EXISTS (" +
            "SELECT 1 FROM stocktake_count_history h WHERE h.document_id = a.entity_id AND CAST(h.request_id AS text) = a.detail ->> 'request_id')",
        // 3.4.3: duyệt kiểm kê. Phiếu dựng bằng SQL trực tiếp (fixture, không có audit STOCKTAKE_CREATE) chỉ chịu kiểm tra khớp sổ cái;
        // phiếu đi qua API (có STOCKTAKE_CREATE) bắt buộc có đúng một audit APPROVE.
        "stocktake_movements_match_adjustments" to
            "SELECT count(*) FROM documents d WHERE d.doc_type = 'STOCKTAKE' AND d.status = 'POSTED' AND EXISTS (" +
            "SELECT 1 FROM (SELECT lot_id, qty_delta AS q, occurred_at AS t FROM stock_movements WHERE document_id = d.id) a " +
            "FULL JOIN (SELECT lot_id, counted_qty - system_qty AS q, counted_at AS t FROM stocktake_lines WHERE document_id = d.id AND counted_qty <> system_qty) b " +
            "ON a.lot_id = b.lot_id WHERE a.q IS DISTINCT FROM b.q OR a.t IS DISTINCT FROM b.t)",
        "stocktake_api_posted_has_one_approve_audit" to
            "SELECT count(*) FROM documents d WHERE d.doc_type = 'STOCKTAKE' AND d.status = 'POSTED' AND " +
            "EXISTS (SELECT 1 FROM audit_log c WHERE c.action = 'STOCKTAKE_CREATE' AND c.entity_type = 'document' AND c.entity_id = d.id) AND " +
            "(SELECT count(*) FROM audit_log b WHERE b.action = 'APPROVE' AND b.entity_type = 'document' AND b.entity_id = d.id AND b.detail ->> 'type' = 'STOCKTAKE') <> 1",
        "stocktake_approve_audit_belongs_to_posted_stocktake" to
            "SELECT count(*) FROM audit_log a WHERE a.action = 'APPROVE' AND a.entity_type = 'document' AND a.detail ->> 'type' = 'STOCKTAKE' AND (" +
            "NOT EXISTS (SELECT 1 FROM documents d WHERE d.id = a.entity_id AND d.doc_type = 'STOCKTAKE' AND d.status = 'POSTED') OR " +
            "(SELECT count(*) FROM audit_log b WHERE b.action = 'APPROVE' AND b.entity_type = 'document' AND b.entity_id = a.entity_id AND b.detail ->> 'type' = 'STOCKTAKE') <> 1)",
    )

    /** Tên các kiểm tra có vi phạm kèm số vi phạm; rỗng nghĩa là toàn bộ bất biến đúng. */
    fun violations(c: Connection): List<String> =
        CHECKS.mapNotNull { (name, sql) -> c.scalarLong(sql).let { if (it != 0L) "$name=$it" else null } }
}
