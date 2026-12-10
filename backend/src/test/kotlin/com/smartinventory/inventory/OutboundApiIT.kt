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
import org.junit.jupiter.api.Test
import org.springframework.boot.test.context.SpringBootTest
import org.springframework.boot.test.web.server.LocalServerPort
import org.springframework.test.context.DynamicPropertyRegistry
import org.springframework.test.context.DynamicPropertySource
import kotlin.test.assertContains
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

/** Xuất kho, FEFO, ghi đè, tồn lịch sử, preview trên database `si_outbound`. */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class OutboundApiIT {
    companion object {
        private const val DB = "si_outbound"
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

    private fun movementsOfDoc(id: Long) = f.admin().use { it.scalarLong("SELECT count(*) FROM stock_movements WHERE document_id = ?", id) }

    @Test
    fun `fefo takes the earliest expiry first and splits one line across lots`() {
        val s = ib.sku()
        k.receive(s, 100, "A", exp = k.today(60))
        k.receive(s, 100, "B", exp = k.today(30))
        val r = k.issue("STAFF", k.line(s, 150))
        assertEquals(201, r.statusCode(), r.body())
        val id = jsonLong(r.body(), "id")
        assertEquals("/api/documents/$id", r.headers().firstValue("Location").get())
        assertEquals(listOf(k.lotId(s, "B") to 100L, k.lotId(s, "A") to 50L), k.docLines(id))
        assertEquals(50L, ib.balance(s))
        assertEquals(2L, movementsOfDoc(id))
        assertEquals(1L, f.audits("POST", "document", id))
        assertEquals(0L, f.audits("FEFO_OVERRIDE", "document", id))
        assertEquals("ISSUE", jsonString(r.body(), "type"))
    }

    @Test
    fun `entered unit is kept when the split piece is exact and base unit is used otherwise`() {
        val s = ib.sku()
        k.receive(s, 12_000, "A", exp = k.today(30))
        k.receive(s, 24_000, "B", exp = k.today(60))
        // 1,5 thung = 18000 ml: lo A 12000 (= 1 thung), lo B 6000 (= 0,5 thung)
        val r = k.issue("MANAGER", k.line(s, java.math.BigDecimal("1.5"), unit = s.box))
        assertEquals(201, r.statusCode(), r.body())
        val id = jsonLong(r.body(), "id")
        val rows = f.admin().use { c ->
            c.prepareStatement("SELECT entered_qty::text, factor_snapshot, base_qty FROM document_lines WHERE document_id = ? ORDER BY id").use { ps ->
                ps.setLong(1, id)
                ps.executeQuery().use { rs -> generateSequence { if (rs.next()) Triple(rs.getString(1), rs.getLong(2), rs.getLong(3)) else null }.toList() }
            }
        }
        assertEquals(listOf(Triple("1.000000", 12_000L, 12_000L), Triple("0.500000", 12_000L, 6_000L)), rows)
        // 5000 ml la 5/12 thung: khong chinh xac trong 6 chu so, dung don vi goc
        val t = ib.sku()
        k.receive(t, 5_000, "A", exp = k.today(30))
        k.receive(t, 20_000, "B", exp = k.today(60))
        val r2 = k.issue("MANAGER", k.line(t, java.math.BigDecimal("1"), unit = t.box))
        assertEquals(201, r2.statusCode(), r2.body())
        val rows2 = f.admin().use { c ->
            c.prepareStatement("SELECT factor_snapshot, base_qty FROM document_lines WHERE document_id = ? ORDER BY id").use { ps ->
                ps.setLong(1, jsonLong(r2.body(), "id"))
                ps.executeQuery().use { rs -> generateSequence { if (rs.next()) rs.getLong(1) to rs.getLong(2) else null }.toList() }
            }
        }
        // ca hai phan (5000 va 7000 ml) deu khong la boi chinh xac cua thung: ca hai dung don vi goc
        assertEquals(listOf(1L to 5_000L, 1L to 7_000L), rows2)
    }

    @Test
    fun `shortage of current stock is INSUFFICIENT_STOCK and writes nothing`() {
        val s = ib.sku()
        k.receive(s, 100, "A")
        val docs = ib.docs()
        val r = k.issue("STAFF", k.line(s, 101))
        assertEquals(409, r.statusCode(), r.body())
        assertEquals("INSUFFICIENT_STOCK", jsonString(r.body(), "code"))
        assertContains(r.body(), "\"requested\":101")
        assertContains(r.body(), "\"availableAtTime\":100")
        assertContains(r.body(), "\"availableNow\":100")
        assertEquals(docs, ib.docs())
        assertEquals(100L, ib.balance(s))
        assertEquals(1L, ib.movements(s))
    }

    @Test
    fun `current stock enough but historical stock not enough is INSUFFICIENT_STOCK_AT_TIME`() {
        val s = ib.sku()
        k.receive(s, 40, "A", at = k.ago(10))
        k.receive(s, 100, "A", at = k.ago(1))
        val docs = ib.docs()
        val r = k.issue("MANAGER", k.line(s, 100), at = k.ago(5))
        assertEquals(409, r.statusCode(), r.body())
        assertEquals("INSUFFICIENT_STOCK_AT_TIME", jsonString(r.body(), "code"))
        assertContains(r.body(), "\"availableAtTime\":40")
        assertContains(r.body(), "\"availableNow\":140")
        assertEquals(docs, ib.docs())
        assertEquals(201, k.issue("MANAGER", k.line(s, 40), at = k.ago(5)).statusCode())
        assertEquals(100L, ib.balance(s))
    }

    @Test
    fun `a lot received after the business time is not available at that time`() {
        val s = ib.sku()
        k.receive(s, 100, "A", at = k.ago(1))
        val r = k.issue("MANAGER", k.line(s, 1), at = k.ago(5))
        assertEquals(409, r.statusCode(), r.body())
        assertEquals("INSUFFICIENT_STOCK_AT_TIME", jsonString(r.body(), "code"))
        assertContains(r.body(), "\"availableAtTime\":0")
        assertEquals(201, k.issue("MANAGER", k.line(s, 100), at = k.ago(0, 30)).statusCode())
    }

    @Test
    fun `a movement at exactly the business time counts as already happened`() {
        val s = ib.sku()
        val t = k.ago(2)
        k.receive(s, 100, "A", at = t)
        assertEquals(201, k.issue("MANAGER", k.line(s, 100), at = t).statusCode())
        assertEquals(0L, ib.balance(s))
    }

    @Test
    fun `the lowest running stock between the business time and now limits the issue`() {
        val s = ib.sku()
        k.receive(s, 100, "A", at = k.ago(10))
        assertEquals(201, k.issue("MANAGER", k.line(s, 80), at = k.ago(6)).statusCode())
        k.receive(s, 50, "A", at = k.ago(3))
        // luc ago(8): ton 100, sau do 20 (ago 6), 70 (ago 3) -> toi da 20
        val over = k.issue("MANAGER", k.line(s, 30), at = k.ago(8))
        assertEquals(409, over.statusCode(), over.body())
        assertEquals("INSUFFICIENT_STOCK_AT_TIME", jsonString(over.body(), "code"))
        assertContains(over.body(), "\"availableAtTime\":20")
        assertEquals(201, k.issue("MANAGER", k.line(s, 20), at = k.ago(8)).statusCode())
        assertEquals(50L, ib.balance(s))
    }

    @Test
    fun `a backdated issue by staff is refused by the database and writes nothing`() {
        val s = ib.sku()
        k.receive(s, 100, "A", at = k.ago(5))
        val r = k.issue("STAFF", k.line(s, 10), at = k.ago(1))
        assertEquals(403, r.statusCode(), r.body())
        assertEquals(100L, ib.balance(s))
    }

    @Test
    fun `expired lots are skipped by fefo and an explicit expired lot is LOT_EXPIRED`() {
        val s = ib.sku()
        // nhap lui 47 gio voi han = hom qua (hop le luc nhap), den nay da het han
        k.receive(s, 100, "OLD", exp = k.today(-1), at = k.ago(47))
        k.receive(s, 100, "NEW", exp = k.today(30))
        val r = k.issue("STAFF", k.line(s, 150))
        assertEquals(409, r.statusCode(), r.body())
        assertEquals("INSUFFICIENT_STOCK", jsonString(r.body(), "code"))
        assertContains(r.body(), "\"availableNow\":100")
        val ok = k.issue("STAFF", k.line(s, 100))
        assertEquals(201, ok.statusCode(), ok.body())
        assertEquals(listOf(k.lotId(s, "NEW") to 100L), k.docLines(jsonLong(ok.body(), "id")))
        val ex = k.issue("MANAGER", k.line(s, 10, lot = k.lotId(s, "OLD"), why = "xuat lo cu"))
        assertEquals(422, ex.statusCode(), ex.body())
        assertEquals("LOT_EXPIRED", jsonString(ex.body(), "code"))
    }

    @Test
    fun `manager can pick a lot with a reason, it is stored and audited once`() {
        val s = ib.sku()
        k.receive(s, 100, "A", exp = k.today(30))
        k.receive(s, 100, "B", exp = k.today(60))
        val a = k.lotId(s, "A")
        val b = k.lotId(s, "B")
        val r = k.issue("MANAGER", k.line(s, 40, lot = b, why = "khach yeu cau lo moi"))
        assertEquals(201, r.statusCode(), r.body())
        val id = jsonLong(r.body(), "id")
        assertEquals(listOf(b to 40L), k.docLines(id))
        assertContains(r.body(), "\"fefoOverrideReason\":\"khach yeu cau lo moi\"")
        assertEquals(1L, f.audits("FEFO_OVERRIDE", "document", id))
        val detail = f.auditDetail("FEFO_OVERRIDE", "document", id)
        assertContains(detail, "khach yeu cau lo moi")
        assertContains(detail, "\"fefoFirstLotId\": $a")
        assertContains(detail, "\"lotId\": $b")
        val g = f.http.send("GET", "/api/documents/$id", null, f.token("STAFF"))
        assertContains(g.body(), "\"fefoOverrideReason\":\"khach yeu cau lo moi\"")
    }

    @Test
    fun `staff cannot pick a lot, a pick needs a reason and a lot of another sku is rejected`() {
        val s = ib.sku()
        val other = ib.sku()
        k.receive(s, 100, "A")
        k.receive(other, 100, "Z")
        val lot = k.lotId(s, "A")
        val docs = ib.docs()
        val staff = k.issue("STAFF", k.line(s, 10, lot = lot, why = "toi muon"))
        assertEquals(403, staff.statusCode(), staff.body())
        assertEquals("PERMISSION_DENIED", jsonString(staff.body(), "code"))
        val noReason = k.issue("MANAGER", k.line(s, 10, lot = lot))
        assertEquals(422, noReason.statusCode())
        assertContains(noReason.body(), "lines[0].fefoOverrideReason")
        val wrongSku = k.issue("MANAGER", k.line(s, 10, lot = k.lotId(other, "Z"), why = "nham lo"))
        assertEquals(422, wrongSku.statusCode())
        assertContains(wrongSku.body(), "lines[0].lotId")
        assertEquals(docs, ib.docs())
        assertEquals(100L, ib.balance(s))
    }

    @Test
    fun `an explicit lot cannot exceed the historical stock of that lot`() {
        val s = ib.sku()
        k.receive(s, 40, "A", at = k.ago(10))
        k.receive(s, 500, "A", at = k.ago(1))
        val lot = k.lotId(s, "A")
        val r = k.issue("MANAGER", k.line(s, 100, lot = lot, why = "uu tien lo A"), at = k.ago(5))
        assertEquals(409, r.statusCode(), r.body())
        assertEquals("INSUFFICIENT_STOCK_AT_TIME", jsonString(r.body(), "code"))
        assertContains(r.body(), "\"lotId\":$lot")
        assertEquals(540L, ib.balance(s))
    }

    @Test
    fun `several lines of one sku never double allocate and mix auto with explicit lots`() {
        val s = ib.sku()
        k.receive(s, 100, "A", exp = k.today(30))
        k.receive(s, 100, "B", exp = k.today(60))
        val a = k.lotId(s, "A")
        val b = k.lotId(s, "B")
        val ok = k.issue("MANAGER", k.line(s, 80), k.line(s, 60))
        assertEquals(201, ok.statusCode(), ok.body())
        assertEquals(listOf(a to 80L, a to 20L, b to 40L), k.docLines(jsonLong(ok.body(), "id")))
        assertEquals(60L, ib.balance(s))
        // tu dong + chi dinh lo A (100): dong chi dinh duoc giu truoc, dong tu dong lay phan con lai tu B
        val s2 = ib.sku()
        k.receive(s2, 100, "A", exp = k.today(30))
        k.receive(s2, 100, "B", exp = k.today(60))
        val a2 = k.lotId(s2, "A")
        val b2 = k.lotId(s2, "B")
        val mix = k.issue("MANAGER", k.line(s2, 100), k.line(s2, 100, lot = a2, why = "giu lo A"))
        assertEquals(201, mix.statusCode(), mix.body())
        assertEquals(setOf(b2 to 100L, a2 to 100L), k.docLines(jsonLong(mix.body(), "id")).toSet())
        // hai dong cung lay qua ton
        val s3 = ib.sku()
        k.receive(s3, 100, "A")
        val over = k.issue("MANAGER", k.line(s3, 60), k.line(s3, 60))
        assertEquals(409, over.statusCode(), over.body())
        assertEquals(100L, ib.balance(s3))
    }

    @Test
    fun `an inactive sku can still be issued`() {
        val s = ib.sku()
        k.receive(s, 100, "A")
        f.admin().use { it.exec("UPDATE skus SET is_active = false WHERE id = ?", s.id) }
        assertEquals(201, k.issue("STAFF", k.line(s, 30)).statusCode())
        assertEquals(70L, ib.balance(s))
    }

    @Test
    fun `sku without expiry allocates by lot creation order`() {
        val s = ib.sku(trackExpiry = false)
        k.receive(s, 50, "FIRST", exp = null)
        k.receive(s, 50, "SECOND", exp = null)
        val r = k.issue("STAFF", k.line(s, 70))
        assertEquals(201, r.statusCode(), r.body())
        assertEquals(listOf(k.lotId(s, "FIRST") to 50L, k.lotId(s, "SECOND") to 20L), k.docLines(jsonLong(r.body(), "id")))
    }

    @Test
    fun `validation errors use per line paths and write nothing`() {
        val s = ib.sku()
        k.receive(s, 100, "A")
        val docs = ib.docs()
        val r = k.issue("STAFF", k.line(s, 1), k.line(s, 0))
        assertEquals(422, r.statusCode())
        assertContains(r.body(), "lines[1].enteredQty")
        val frac = k.issue("STAFF", k.line(s, java.math.BigDecimal("0.00001")))
        assertEquals(422, frac.statusCode())
        assertContains(frac.body(), "lines[0].enteredQty")
        assertEquals(docs, ib.docs())
        assertEquals(100L, ib.balance(s))
    }

    @Test
    fun `preview proposes the allocation, lists candidates and hides cost`() {
        val s = ib.sku()
        k.receive(s, 100, "A", exp = k.today(30), cost = 7777)
        k.receive(s, 100, "B", exp = k.today(60), cost = 8888)
        val p = k.preview("STAFF", k.line(s, 130))
        assertEquals(200, p.statusCode(), p.body())
        assertContains(p.body(), "\"feasible\":true")
        assertContains(p.body(), "\"fefoRank\":1")
        assertContains(p.body(), "\"fefoRank\":2")
        assertFalse(p.body().contains("7777") || p.body().contains("8888") || p.body().contains("unitCost"))
        assertEquals(200L, ib.balance(s))
        assertEquals(2L, ib.movements(s))
        val short = k.preview("STAFF", k.line(s, 900))
        assertEquals(200, short.statusCode())
        assertContains(short.body(), "\"feasible\":false")
        assertContains(short.body(), "INSUFFICIENT_STOCK")
    }

    @Test
    fun `preview is advisory - posting recomputes after the stock changed`() {
        val s = ib.sku()
        k.receive(s, 100, "A")
        val p = k.preview("STAFF", k.line(s, 80))
        assertContains(p.body(), "\"feasible\":true")
        assertEquals(201, k.issue("STAFF", k.line(s, 90)).statusCode())
        val r = k.issue("STAFF", k.line(s, 80))
        assertEquals(409, r.statusCode(), r.body())
        assertEquals(10L, ib.balance(s))
    }

    @Test
    fun `preview of an explicit lot by staff is forbidden`() {
        val s = ib.sku()
        k.receive(s, 100, "A")
        val r = k.preview("STAFF", k.line(s, 10, lot = k.lotId(s, "A"), why = "thu"))
        assertEquals(403, r.statusCode(), r.body())
        assertTrue(k.preview("MANAGER", k.line(s, 10, lot = k.lotId(s, "A"), why = "thu")).statusCode() == 200)
    }
}
