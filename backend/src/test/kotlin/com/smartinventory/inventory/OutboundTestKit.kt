package com.smartinventory.inventory

import com.smartinventory.support.ApiFixture
import com.smartinventory.support.json
import com.smartinventory.support.jsonLong
import com.smartinventory.support.scalarLong
import java.net.http.HttpResponse
import java.time.Duration
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.temporal.ChronoUnit
import java.util.UUID

/** Dựng tồn kho theo thời gian và gọi API xuất cho các IT 3.3.2. Số lượng dùng đơn vị gốc (ml) để dễ đối chiếu. */
class IssueKit(private val f: ApiFixture, val ib: InboundKit) {
    private val zone = ZoneId.of("Asia/Ho_Chi_Minh")

    /** Mốc thời gian cách hiện tại [hours] giờ, cắt đến micro giây (độ chính xác của timestamptz). */
    fun ago(hours: Long, minutes: Long = 0): Instant = Instant.now().minus(Duration.ofHours(hours)).minus(Duration.ofMinutes(minutes)).truncatedTo(ChronoUnit.MICROS)

    fun today(plusDays: Long = 0): String = LocalDate.now(zone).plusDays(plusDays).toString()

    /** Nhập [qty] ml vào lô [lot] tại thời điểm [at] (mặc định bây giờ). Trả id phiếu. */
    fun receive(s: TestSku, qty: Long, lot: String, exp: String? = today(60), at: Instant? = null, cost: Number? = null, role: String = "MANAGER"): Long {
        val extra = if (at != null) mapOf<String, Any?>("occurredAt" to at.toString()) else emptyMap()
        val r = ib.post(role, "/api/receipts", ib.body(ib.line(s, qty, unit = s.baseUnit, lot = lot, exp = exp, cost = cost), extra = extra))
        check(r.statusCode() == 201) { "receive: ${r.statusCode()} ${r.body()}" }
        return jsonLong(r.body(), "id")
    }

    fun lotId(s: TestSku, code: String): Long = f.admin().use { it.scalarLong("SELECT id FROM lots WHERE sku_id = ? AND lot_code = ?", s.id, code) }

    /** Dòng xuất. [lot] != null là chỉ định lô (kèm [why]). */
    fun line(s: TestSku, qty: Number, unit: Long = s.baseUnit, lot: Long? = null, why: String? = null): String =
        json("skuId" to s.id, "unitId" to unit, "enteredQty" to qty, "lotId" to lot, "fefoOverrideReason" to why)

    fun body(vararg lines: String, rid: UUID = UUID.randomUUID(), at: Instant? = null, note: String? = null): String {
        val head = json("requestId" to rid.toString(), "occurredAt" to at?.toString(), "note" to note)
        return head.dropLast(1) + ",\"lines\":[" + lines.joinToString(",") + "]}"
    }

    fun issue(role: String, vararg lines: String, rid: UUID = UUID.randomUUID(), at: Instant? = null, note: String? = null): HttpResponse<String> =
        ib.post(role, "/api/issues", body(*lines, rid = rid, at = at, note = note))

    fun preview(role: String, vararg lines: String, at: Instant? = null): HttpResponse<String> {
        val head = json("occurredAt" to at?.toString())
        return ib.post(role, "/api/issues/preview", head.dropLast(1) + ",\"lines\":[" + lines.joinToString(",") + "]}")
    }

    /** Số dòng phiếu của một phiếu: (lô, số lượng đơn vị gốc) theo thứ tự dòng. */
    fun docLines(docId: Long): List<Pair<Long, Long>> = f.admin().use { c ->
        c.prepareStatement("SELECT lot_id, base_qty FROM document_lines WHERE document_id = ? ORDER BY id").use { ps ->
            ps.setLong(1, docId)
            ps.executeQuery().use { rs -> generateSequence { if (rs.next()) rs.getLong(1) to rs.getLong(2) else null }.toList() }
        }
    }

    fun lotBalance(lotId: Long): Long = f.admin().use { it.scalarLong("SELECT coalesce(sum(quantity), 0) FROM stock_balances WHERE lot_id = ?", lotId) }
}
