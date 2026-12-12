package com.smartinventory.inventory

import com.smartinventory.support.ApiFixture
import com.smartinventory.support.TEST_USER_PASSWORD
import com.smartinventory.support.exec
import com.smartinventory.support.json
import com.smartinventory.support.jsonLong
import com.smartinventory.support.scalarLong
import com.smartinventory.support.scalarString
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder
import java.net.http.HttpResponse
import java.util.UUID
import java.util.concurrent.atomic.AtomicInteger

private val userSeq = AtomicInteger()

/** Người dùng test có token riêng (để có hai MANAGER khác nhau: người yêu cầu và người duyệt). */
class TestUser(val id: Long, val username: String, val token: String)

/** Gọi API đảo phiếu và hủy DRAFT cho các IT 3.4.1. Dựng tồn bằng [IssueKit]; số lượng dùng đơn vị gốc (ml). */
class ReversalKit(private val f: ApiFixture, val ib: InboundKit, val k: IssueKit) {
    private val encoder = BCryptPasswordEncoder(10)

    fun user(role: String): TestUser {
        val name = "rv" + role.lowercase() + userSeq.incrementAndGet() + "x" + System.nanoTime() % 1_000_000
        f.admin().use { it.exec("INSERT INTO app_users(username, password_hash, full_name, role) VALUES (?, ?, ?, ?)", name, encoder.encode(TEST_USER_PASSWORD), "Rev $role", role) }
        val id = f.admin().use { it.scalarLong("SELECT id FROM app_users WHERE username = ?", name) }
        return TestUser(id, name, f.http.tokenOf(name, TEST_USER_PASSWORD))
    }

    fun requestBody(docId: Long?, rid: UUID = UUID.randomUUID(), reason: String? = "nhap nham"): String =
        json("requestId" to rid.toString(), "documentId" to docId, "reason" to reason)

    fun approveBody(rid: UUID = UUID.randomUUID(), reason: String? = "da doi chieu"): String =
        json("requestId" to rid.toString(), "reason" to reason)

    fun request(token: String, docId: Long?, rid: UUID = UUID.randomUUID(), reason: String? = "nhap nham"): HttpResponse<String> =
        f.http.send("POST", "/api/reversals", requestBody(docId, rid, reason), token)

    fun approve(token: String, revId: Long, rid: UUID = UUID.randomUUID(), reason: String? = "da doi chieu"): HttpResponse<String> =
        f.http.send("POST", "/api/reversals/$revId/approve", approveBody(rid, reason), token)

    fun cancel(token: String, docId: Long, reason: String? = "khong can nua"): HttpResponse<String> =
        f.http.send("POST", "/api/documents/$docId/cancel", json("reason" to reason), token)

    /** Tạo yêu cầu đảo thành công, trả id phiếu REVERSAL (DRAFT). */
    fun requested(token: String, docId: Long): Long {
        val r = request(token, docId)
        check(r.statusCode() == 201) { "request: ${r.statusCode()} ${r.body()}" }
        return jsonLong(r.body(), "id")
    }

    /** Phiếu xuất [qty] ml (FEFO tự động) bởi [role]; trả id phiếu. */
    fun issued(s: TestSku, qty: Long, role: String = "STAFF"): Long {
        val r = k.issue(role, k.line(s, qty))
        check(r.statusCode() == 201) { "issue: ${r.statusCode()} ${r.body()}" }
        return jsonLong(r.body(), "id")
    }

    fun status(docId: Long): String = f.admin().use { it.scalarString("SELECT status FROM documents WHERE id = ?", docId)!! }
    fun movementsOf(docId: Long): Long = f.admin().use { it.scalarLong("SELECT count(*) FROM stock_movements WHERE document_id = ?", docId) }

    /** (lô, qty_delta) của phiếu, sắp theo lô. */
    fun deltas(docId: Long): List<Pair<Long, Long>> = f.admin().use { c ->
        c.prepareStatement("SELECT lot_id, sum(qty_delta) FROM stock_movements WHERE document_id = ? GROUP BY lot_id ORDER BY lot_id").use { ps ->
            ps.setLong(1, docId)
            ps.executeQuery().use { rs -> generateSequence { if (rs.next()) rs.getLong(1) to rs.getLong(2) else null }.toList() }
        }
    }

    fun audits(action: String, docId: Long): Long = f.audits(action, "document", docId)
    fun keyFor(rid: UUID): Long = f.admin().use { it.scalarLong("SELECT count(*) FROM idempotency_keys WHERE request_id = CAST(? AS uuid)", rid.toString()) }
    fun reversalsOf(docId: Long): Long = f.admin().use { it.scalarLong("SELECT count(*) FROM documents WHERE reverses_document_id = ?", docId) }

    /**
     * Đợt kiểm kê đã DUYỆT trên lô [lotId] của [s], dựng thẳng bằng các function của V1/V2 (chưa có API ở 3.4.1): người tạo [creator],
     * người đếm [counter] (qua `record_stocktake_count`), người duyệt [approver] (qua `post_document`). Số đếm = tồn hệ thống (không chênh lệch).
     */
    fun approvedStocktake(s: TestSku, lotId: Long, creator: Long, counter: Long, approver: Long): Long = f.admin().use { c ->
        val doc = c.scalarLong(
            "INSERT INTO documents(doc_type, location_id, occurred_at, created_at, created_by, reason) " +
                "VALUES ('STOCKTAKE', (SELECT id FROM locations WHERE code = 'MAIN'), clock_timestamp(), now(), ?, 'kiem ke dinh ky') RETURNING id",
            creator,
        )
        LedgerInvariants.registerFixture(c, doc, "approvedStocktake: dựng bằng SQL, không có audit API")
        c.exec("INSERT INTO stocktake_lines(document_id, sku_id, lot_id) VALUES (?, ?, ?)", doc, s.id, lotId)
        val qty = c.scalarLong("SELECT coalesce(sum(quantity), 0) FROM stock_balances WHERE lot_id = ?", lotId)
        c.scalarLong("SELECT record_stocktake_count(?, ?, ?, ?, CAST(? AS uuid))", doc, lotId, counter, qty, UUID.randomUUID().toString())
        c.scalarLong("SELECT post_document(?, ?, CAST(? AS uuid), 'test-stocktake')", doc, approver, UUID.randomUUID().toString())
        doc
    }

    /** Đợt kiểm kê DRAFT (chưa đếm) do [creator] tạo; dùng để thử hủy DRAFT dùng chung. */
    fun draftStocktake(s: TestSku, lotId: Long, creator: Long): Long = f.admin().use { c ->
        val doc = c.scalarLong(
            "INSERT INTO documents(doc_type, location_id, occurred_at, created_at, created_by, reason) " +
                "VALUES ('STOCKTAKE', (SELECT id FROM locations WHERE code = 'MAIN'), clock_timestamp(), now(), ?, 'kiem ke') RETURNING id",
            creator,
        )
        LedgerInvariants.registerFixture(c, doc, "draftStocktake: dựng bằng SQL, không có audit API")
        c.exec("INSERT INTO stocktake_lines(document_id, sku_id, lot_id) VALUES (?, ?, ?)", doc, s.id, lotId)
        doc
    }
}
