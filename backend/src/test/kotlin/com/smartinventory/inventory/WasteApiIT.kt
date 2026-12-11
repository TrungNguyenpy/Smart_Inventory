package com.smartinventory.inventory

import com.smartinventory.support.ApiFixture
import com.smartinventory.support.SharedCluster
import com.smartinventory.support.TestHttp
import com.smartinventory.support.TestSecrets
import com.smartinventory.support.appProperties
import com.smartinventory.support.exec
import com.smartinventory.support.jsonLong
import com.smartinventory.support.jsonString
import com.smartinventory.support.scalarLong
import com.smartinventory.support.scalarString
import org.junit.jupiter.api.Test
import org.springframework.boot.test.context.SpringBootTest
import org.springframework.boot.test.web.server.LocalServerPort
import org.springframework.test.context.DynamicPropertyRegistry
import org.springframework.test.context.DynamicPropertySource
import kotlin.test.assertContains
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

/** Hủy hàng (WASTE): chỉ định lô, lý do, lô hết hạn, tồn lịch sử, nhiều dòng cùng lô, preview trên database `si_waste`. */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class WasteApiIT {
    companion object {
        private const val DB = "si_waste"
        private val SECRET = TestSecrets.jwtSecret()

        @JvmStatic
        @DynamicPropertySource
        fun properties(registry: DynamicPropertyRegistry) {
            val c = SharedCluster.cluster
            c.createDatabase(DB)
            appProperties(c, DB, SECRET).forEach { (k, v) -> registry.add(k) { v } }
        }
    }

    @LocalServerPort
    private var port: Int = 0
    private val f by lazy { ApiFixture(SharedCluster.cluster, DB, TestHttp(port)) }
    private val ib by lazy { InboundKit(f) }
    private val k by lazy { IssueKit(f, ib) }
    private val w by lazy { WasteKit(ib, k) }

    private fun movementsOfDoc(id: Long) = f.admin().use { it.scalarLong("SELECT count(*) FROM stock_movements WHERE document_id = ?", id) }

    @Test
    fun `staff names any lot with a reason - no fefo rule, no override audit and the stored reason`() {
        val s = ib.sku()
        k.receive(s, 100, "A", exp = k.today(30))
        k.receive(s, 100, "B", exp = k.today(60))
        val b = k.lotId(s, "B") // lô B không phải lô FEFO đầu tiên
        val r = w.waste("STAFF", w.line(s, 30, b), reason = "do vo")
        assertEquals(201, r.statusCode(), r.body())
        assertContains(r.body(), "\"type\":\"WASTE\"")
        assertContains(r.body(), "\"status\":\"POSTED\"")
        assertContains(r.body(), "\"reason\":\"do vo\"")
        assertContains(r.body(), "\"fefoOverrideReason\":null")
        assertTrue(r.headers().firstValue("Location").get().endsWith("/api/documents/" + jsonLong(r.body(), "id")))
        val id = jsonLong(r.body(), "id")
        assertEquals(listOf(b to 30L), k.docLines(id))
        assertEquals(70L, k.lotBalance(b))
        assertEquals(100L, k.lotBalance(k.lotId(s, "A")))
        assertEquals(1L, movementsOfDoc(id))
        assertEquals(1L, f.audits("POST", "document", id))
        assertEquals(0L, f.audits("FEFO_OVERRIDE", "document", id))
        assertEquals("do vo", f.admin().use { it.scalarString("SELECT reason FROM documents WHERE id = ?", id) })
    }

    @Test
    fun `the entered unit is kept and the line equals the base quantity`() {
        val s = ib.sku()
        k.receive(s, 30_000, "A")
        val a = k.lotId(s, "A")
        val r = w.waste("STAFF", w.line(s, 1, a, unit = s.box))
        assertEquals(201, r.statusCode(), r.body())
        val id = jsonLong(r.body(), "id")
        assertEquals(listOf(a to 12_000L), k.docLines(id))
        assertEquals(s.box, f.admin().use { it.scalarLong("SELECT unit_id FROM document_lines WHERE document_id = ?", id) })
        assertEquals(18_000L, k.lotBalance(a))
    }

    @Test
    fun `an expired lot can be wasted although it cannot be issued`() {
        val s = ib.sku()
        k.receive(s, 100, "OLD", exp = k.today(-1), at = k.ago(47))
        val old = k.lotId(s, "OLD")
        val issue = k.issue("MANAGER", k.line(s, 10, lot = old, why = "thu xuat lo het han"))
        assertEquals(422, issue.statusCode(), issue.body())
        assertEquals("LOT_EXPIRED", jsonString(issue.body(), "code"))
        val r = w.waste("STAFF", w.line(s, 100, old), reason = "het han")
        assertEquals(201, r.statusCode(), r.body())
        assertEquals(0L, k.lotBalance(old))
        assertEquals(0L, ib.balance(s))
    }

    @Test
    fun `a sku without expiry tracking can be wasted by lot`() {
        val s = ib.sku(trackExpiry = false)
        k.receive(s, 100, "N", exp = null)
        val n = k.lotId(s, "N")
        val r = w.waste("STAFF", w.line(s, 40, n), reason = "roi vai")
        assertEquals(201, r.statusCode(), r.body())
        assertEquals(60L, k.lotBalance(n))
    }

    @Test
    fun `reason, lot and quantity are validated with per field paths and nothing is written`() {
        val s = ib.sku()
        k.receive(s, 100, "A")
        val a = k.lotId(s, "A")
        val docs = ib.docs()
        val noReason = w.waste("STAFF", w.line(s, 10, a), reason = null)
        assertEquals(422, noReason.statusCode(), noReason.body())
        assertContains(noReason.body(), "\"field\":\"reason\"")
        assertEquals(422, w.waste("STAFF", w.line(s, 10, a), reason = "  ").statusCode())
        assertEquals(422, w.waste("STAFF", w.line(s, 10, a), reason = "ab").statusCode())
        val noLot = w.waste("STAFF", w.line(s, 10, null))
        assertEquals(422, noLot.statusCode(), noLot.body())
        assertContains(noLot.body(), "lines[0].lotId")
        val withOverride = w.waste("MANAGER", w.line(s, 10, a, extra = mapOf("fefoOverrideReason" to "ly do ghi de")))
        assertEquals(422, withOverride.statusCode(), withOverride.body())
        assertContains(withOverride.body(), "lines[0].fefoOverrideReason")
        val frac = w.waste("STAFF", w.line(s, 0.5, a, unit = s.baseUnit))
        assertEquals(422, frac.statusCode(), frac.body())
        assertContains(frac.body(), "lines[0].enteredQty")
        assertEquals(docs, ib.docs())
        assertEquals(100L, ib.balance(s))
    }

    @Test
    fun `a lot of another sku or an unknown lot is rejected as VALIDATION_FAILED`() {
        val s1 = ib.sku()
        val s2 = ib.sku()
        k.receive(s1, 100, "A")
        k.receive(s2, 100, "A")
        val other = k.lotId(s2, "A")
        val docs = ib.docs()
        val wrong = w.waste("STAFF", w.line(s1, 10, other))
        assertEquals(422, wrong.statusCode(), wrong.body())
        assertEquals("VALIDATION_FAILED", jsonString(wrong.body(), "code"))
        assertContains(wrong.body(), "lines[0].lotId")
        val unknown = w.waste("STAFF", w.line(s1, 10, 999_999_999L))
        assertEquals(422, unknown.statusCode(), unknown.body())
        assertEquals(docs, ib.docs())
        assertEquals(100L, k.lotBalance(other))
    }

    @Test
    fun `shortage of the current lot stock is INSUFFICIENT_STOCK with the lot and writes nothing`() {
        val s = ib.sku()
        k.receive(s, 100, "A")
        k.receive(s, 500, "B")
        val a = k.lotId(s, "A")
        val docs = ib.docs()
        val r = w.waste("STAFF", w.line(s, 150, a))
        assertEquals(409, r.statusCode(), r.body())
        assertEquals("INSUFFICIENT_STOCK", jsonString(r.body(), "code"))
        assertContains(r.body(), "\"lotId\":$a")
        assertContains(r.body(), "\"lotCode\":\"A\"")
        assertContains(r.body(), "\"availableNow\":100")
        assertEquals(docs, ib.docs())
        assertEquals(600L, ib.balance(s))
    }

    @Test
    fun `current stock enough but historical stock not enough is INSUFFICIENT_STOCK_AT_TIME`() {
        val s = ib.sku()
        k.receive(s, 100, "A", at = k.ago(10))
        k.receive(s, 1_000, "A", at = k.ago(1))
        val a = k.lotId(s, "A")
        val docs = ib.docs()
        val r = w.waste("MANAGER", w.line(s, 150, a), at = k.ago(5))
        assertEquals(409, r.statusCode(), r.body())
        assertEquals("INSUFFICIENT_STOCK_AT_TIME", jsonString(r.body(), "code"))
        assertContains(r.body(), "\"availableAtTime\":100")
        assertContains(r.body(), "\"availableNow\":1100")
        assertEquals(docs, ib.docs())
        assertEquals(201, w.waste("MANAGER", w.line(s, 100, a), at = k.ago(5)).statusCode())
        assertEquals(1_000L, ib.balance(s))
    }

    @Test
    fun `an expired lot is also capped by its historical stock`() {
        val s = ib.sku()
        // cả hai lần nhập đều trước ngày hết hạn (hôm qua), nên hợp lệ lúc nhập; hôm nay lô đã hết hạn
        k.receive(s, 100, "OLD", exp = k.today(-1), at = k.ago(47))
        k.receive(s, 50, "OLD", exp = k.today(-1), at = k.ago(30))
        val old = k.lotId(s, "OLD")
        val over = w.waste("MANAGER", w.line(s, 120, old), at = k.ago(40))
        assertEquals(409, over.statusCode(), over.body())
        assertEquals("INSUFFICIENT_STOCK_AT_TIME", jsonString(over.body(), "code"))
        assertContains(over.body(), "\"availableAtTime\":100")
        assertEquals(201, w.waste("MANAGER", w.line(s, 100, old), at = k.ago(40)).statusCode())
        assertEquals(50L, k.lotBalance(old))
    }

    @Test
    fun `several lines on one lot share its stock and are posted as one movement`() {
        val s = ib.sku()
        k.receive(s, 100, "A")
        val a = k.lotId(s, "A")
        val docs = ib.docs()
        val over = w.waste("STAFF", w.line(s, 60, a), w.line(s, 60, a))
        assertEquals(409, over.statusCode(), over.body())
        assertEquals("INSUFFICIENT_STOCK", jsonString(over.body(), "code"))
        assertEquals(docs, ib.docs())
        assertEquals(100L, k.lotBalance(a))
        val ok = w.waste("STAFF", w.line(s, 60, a), w.line(s, 40, a))
        assertEquals(201, ok.statusCode(), ok.body())
        val id = jsonLong(ok.body(), "id")
        assertEquals(listOf(a to 60L, a to 40L), k.docLines(id))
        assertEquals(1L, movementsOfDoc(id))
        assertEquals(0L, k.lotBalance(a))
    }

    @Test
    fun `one short line rejects the whole document across lots and skus`() {
        val s1 = ib.sku()
        val s2 = ib.sku()
        k.receive(s1, 100, "A")
        k.receive(s2, 10, "B")
        val a = k.lotId(s1, "A")
        val b = k.lotId(s2, "B")
        val docs = ib.docs()
        val bad = w.waste("STAFF", w.line(s1, 50, a), w.line(s2, 20, b))
        assertEquals(409, bad.statusCode(), bad.body())
        assertEquals(docs, ib.docs())
        assertEquals(100L, k.lotBalance(a))
        assertEquals(10L, k.lotBalance(b))
        val ok = w.waste("STAFF", w.line(s1, 50, a), w.line(s2, 10, b))
        assertEquals(201, ok.statusCode(), ok.body())
        assertEquals(50L, k.lotBalance(a))
        assertEquals(0L, k.lotBalance(b))
    }

    @Test
    fun `an inactive sku can still be wasted`() {
        val s = ib.sku()
        k.receive(s, 100, "A")
        f.admin().use { it.exec("UPDATE skus SET is_active = false WHERE id = ?", s.id) }
        val r = w.waste("STAFF", w.line(s, 100, k.lotId(s, "A")), reason = "ngung kinh doanh")
        assertEquals(201, r.statusCode(), r.body())
        assertEquals(0L, ib.balance(s))
    }

    @Test
    fun `waste is not consumption - only issues count towards daily consumption`() {
        val s = ib.sku()
        k.receive(s, 100, "A")
        val a = k.lotId(s, "A")
        assertEquals(201, w.waste("STAFF", w.line(s, 10, a)).statusCode())
        assertEquals(0L, f.admin().use { it.scalarLong("SELECT count(*) FROM v_daily_consumption WHERE sku_id = ?", s.id) })
        assertEquals(201, k.issue("STAFF", k.line(s, 5)).statusCode())
        assertEquals(5L, f.admin().use { it.scalarLong("SELECT coalesce(sum(qty), 0) FROM v_daily_consumption WHERE sku_id = ?", s.id) })
        assertEquals(85L, ib.balance(s))
    }

    @Test
    fun `a backdated waste by staff is refused by the database while a manager can backdate`() {
        val s = ib.sku()
        k.receive(s, 100, "A", at = k.ago(5))
        val a = k.lotId(s, "A")
        val staff = w.waste("STAFF", w.line(s, 10, a), at = k.ago(1))
        assertEquals(403, staff.statusCode(), staff.body())
        assertEquals(100L, ib.balance(s))
        assertEquals(201, w.waste("MANAGER", w.line(s, 10, a), at = k.ago(1)).statusCode())
        assertEquals(90L, ib.balance(s))
    }

    @Test
    fun `preview shows lot stock at the business time including an expired lot and never the cost`() {
        val s = ib.sku()
        k.receive(s, 100, "OLD", exp = k.today(-1), at = k.ago(47), cost = 5151)
        k.receive(s, 100, "NEW", exp = k.today(30), cost = 6161)
        val old = k.lotId(s, "OLD")
        val p = w.preview("STAFF", w.line(s, 60, old))
        assertEquals(200, p.statusCode(), p.body())
        assertContains(p.body(), "\"feasible\":true")
        assertContains(p.body(), "\"expired\":true")
        assertContains(p.body(), "\"availableAtTime\":100")
        assertFalse(p.body().contains("5151") || p.body().contains("6161") || p.body().contains("unitCost"))
        val short = w.preview("STAFF", w.line(s, 900, old))
        assertEquals(200, short.statusCode())
        assertContains(short.body(), "\"feasible\":false")
        assertContains(short.body(), "INSUFFICIENT_STOCK")
        assertEquals(200L, ib.balance(s))
        assertEquals(2L, ib.movements(s))
    }

    @Test
    fun `preview is advisory - posting recomputes after the stock changed`() {
        val s = ib.sku()
        k.receive(s, 100, "A")
        val a = k.lotId(s, "A")
        assertContains(w.preview("STAFF", w.line(s, 80, a)).body(), "\"feasible\":true")
        assertEquals(201, w.waste("STAFF", w.line(s, 90, a)).statusCode())
        val r = w.waste("STAFF", w.line(s, 80, a))
        assertEquals(409, r.statusCode(), r.body())
        assertEquals(10L, ib.balance(s))
    }

    @Test
    fun `preview validates like posting - lot is required and a foreign lot is rejected`() {
        val s1 = ib.sku()
        val s2 = ib.sku()
        k.receive(s1, 100, "A")
        k.receive(s2, 100, "A")
        assertEquals(422, w.preview("STAFF", w.line(s1, 10, null)).statusCode())
        assertEquals(422, w.preview("STAFF", w.line(s1, 10, k.lotId(s2, "A"))).statusCode())
    }

    @Test
    fun `waste leaves issue behavior unchanged - an issue still skips expired lots and splits by fefo`() {
        val s = ib.sku()
        k.receive(s, 100, "OLD", exp = k.today(-1), at = k.ago(47))
        k.receive(s, 100, "A", exp = k.today(30))
        k.receive(s, 100, "B", exp = k.today(60))
        val r = k.issue("STAFF", k.line(s, 150))
        assertEquals(201, r.statusCode(), r.body())
        assertEquals(listOf(k.lotId(s, "A") to 100L, k.lotId(s, "B") to 50L), k.docLines(jsonLong(r.body(), "id")))
        assertEquals(100L, k.lotBalance(k.lotId(s, "OLD")))
    }
}
