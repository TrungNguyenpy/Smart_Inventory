package com.smartinventory.inventory

import com.smartinventory.support.ApiFixture
import com.smartinventory.support.json
import com.smartinventory.support.jsonLong
import com.smartinventory.support.scalarLong
import com.smartinventory.support.scalarString
import java.net.http.HttpResponse
import java.util.UUID

/** Gọi API kiểm kê cho các IT 3.4.2. Dựng tồn bằng [IssueKit]; số lượng mặc định theo đơn vị gốc (ml). */
class StocktakeKit(private val f: ApiFixture, val ib: InboundKit, val k: IssueKit, val rv: ReversalKit) {

    fun create(token: String, skuIds: List<Long?>?, rid: UUID = UUID.randomUUID(), reason: String? = "kiem ke dinh ky"): HttpResponse<String> =
        f.http.send("POST", "/api/stocktakes", json("requestId" to rid.toString(), "reason" to reason, "skuIds" to skuIds), token)

    /** Tạo đợt thành công (201) cho [skus]; trả id phiếu kiểm kê. */
    fun created(token: String, vararg skus: TestSku): Long {
        val r = create(token, skus.map { it.id })
        check(r.statusCode() == 201) { "create: ${r.statusCode()} ${r.body()}" }
        return jsonLong(r.body(), "id")
    }

    fun count(
        token: String, st: Long, lotId: Long?, qty: Any?, unit: Long?, rid: UUID = UUID.randomUUID(), note: String? = null,
    ): HttpResponse<String> =
        f.http.send("POST", "/api/stocktakes/$st/counts", json("requestId" to rid.toString(), "lotId" to lotId, "unitId" to unit, "enteredQty" to qty, "note" to note), token)

    /** Đếm thành công (201) theo đơn vị gốc của [s]; trả id lịch sử. */
    fun counted(token: String, st: Long, s: TestSku, lotId: Long, qty: Any, note: String? = null, rid: UUID = UUID.randomUUID()): Long {
        val r = count(token, st, lotId, qty, s.baseUnit, rid, note)
        check(r.statusCode() == 201) { "count: ${r.statusCode()} ${r.body()}" }
        return jsonLong(r.body(), "id")
    }

    fun view(token: String, st: Long, query: String = ""): HttpResponse<String> = f.http.send("GET", "/api/stocktakes/$st$query", null, token)
    fun history(token: String, st: Long, query: String = ""): HttpResponse<String> = f.http.send("GET", "/api/stocktakes/$st/counts$query", null, token)

    /** Phần `"key":{...}` phẳng của JSON (đủ cho `summary`), để đọc số mà không phụ thuộc thứ tự thuộc tính. */
    fun section(body: String, key: String): String {
        val i = body.indexOf("\"$key\":{")
        check(i >= 0) { "Không có '$key' trong: $body" }
        return body.substring(i, body.indexOf('}', i) + 1)
    }

    fun lineCount(st: Long): Long = f.admin().use { it.scalarLong("SELECT count(*) FROM stocktake_lines WHERE document_id = ?", st) }
    fun uncounted(st: Long): Long = f.admin().use { it.scalarLong("SELECT count(*) FROM stocktake_lines WHERE document_id = ? AND counted_qty IS NULL", st) }
    fun historyRows(st: Long): Long = f.admin().use { it.scalarLong("SELECT count(*) FROM stocktake_count_history WHERE document_id = ?", st) }
    fun countOf(st: Long, lotId: Long): Long? = f.admin().use { c ->
        c.prepareStatement("SELECT counted_qty FROM stocktake_lines WHERE document_id = ? AND lot_id = ?").use { ps ->
            ps.setLong(1, st); ps.setLong(2, lotId)
            ps.executeQuery().use { rs -> check(rs.next()) { "không có dòng" }; rs.getObject(1) as Long? }
        }
    }
    fun status(st: Long): String = rv.status(st)

    /** Ảnh chụp sổ cái và số dư: không được đổi bởi tạo, đếm, đếm lại, hủy đợt kiểm kê. */
    fun ledger(): String = f.admin().use {
        it.scalarString("SELECT (SELECT count(*) FROM stock_movements) || '/' || (SELECT coalesce(max(id), 0) FROM stock_movements) || '/' || (SELECT coalesce(sum(quantity), 0) FROM stock_balances) || '/' || (SELECT count(*) FROM stock_balances)")!!
    }

    /**
     * Tạo [n] lô có tồn 1 cho SKU bằng kết nối quản trị với `session_replication_role = replica` (bỏ qua trigger; chỉ dùng để dựng phạm vi lớn
     * mà không gọi API hàng nghìn lần). Dọn bằng [zeroBulk] (về 0, lô là bất biến nên giữ nguyên) để bất biến sổ cái vẫn đúng.
     */
    fun bulkLots(skuId: Long, n: Int, prefix: String) = f.admin().use { c ->
        c.createStatement().use { st ->
            st.execute("SET session_replication_role = replica")
            st.execute("INSERT INTO lots(sku_id, lot_code, expiry_date) SELECT $skuId, '$prefix' || g, current_date + 90 FROM generate_series(1, $n) g")
            st.execute(
                "INSERT INTO stock_balances(location_id, lot_id, sku_id, quantity) SELECT (SELECT id FROM locations WHERE code = 'MAIN'), id, sku_id, 1 " +
                    "FROM lots WHERE sku_id = $skuId AND lot_code LIKE '$prefix%'",
            )
        }
    }

    fun zeroBulk(skuId: Long) = f.admin().use { c ->
        c.createStatement().use { st ->
            st.execute("SET session_replication_role = replica")
            st.execute("UPDATE stock_balances SET quantity = 0 WHERE sku_id = $skuId AND lot_id IN (SELECT id FROM lots WHERE sku_id = $skuId AND lot_code LIKE 'BULK%')")
        }
    }

    /** Duyệt và ghi sổ đợt kiểm kê (3.4.3). */
    fun approve(token: String, id: Long, rid: UUID = UUID.randomUUID(), reason: String? = "da doi chieu thuc te"): HttpResponse<String> =
        f.http.send("POST", "/api/stocktakes/$id/approve", json("requestId" to rid.toString(), "reason" to reason), token)

    fun movementsOf(id: Long): Long = rv.movementsOf(id)
    fun deltas(id: Long): List<Pair<Long, Long>> = rv.deltas(id)
}
