package com.smartinventory.inventory

import com.smartinventory.support.ApiFixture
import com.smartinventory.support.SharedCluster
import com.smartinventory.support.TestHttp
import com.smartinventory.support.TestSecrets
import com.smartinventory.support.appProperties
import com.smartinventory.support.json
import com.smartinventory.support.jsonLong
import com.smartinventory.support.jsonString
import com.smartinventory.support.scalarBool
import com.smartinventory.support.scalarLong
import com.smartinventory.support.scalarString
import org.junit.jupiter.api.Test
import org.springframework.boot.test.context.SpringBootTest
import org.springframework.boot.test.web.server.LocalServerPort
import org.springframework.test.context.DynamicPropertyRegistry
import org.springframework.test.context.DynamicPropertySource
import java.time.LocalDate
import kotlin.test.assertContains
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertTrue

/** Nhập kho / tồn đầu kỳ / preview / xem phiếu trên database trống `si_inbound`. */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class InboundApiIT {
    companion object {
        private const val DB = "si_inbound"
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
    private val k by lazy { InboundKit(f) }
    private val future = LocalDate.now().plusDays(400).toString()

    @Test
    fun `receipt converts units, posts to the ledger and returns 201 with Location`() {
        val s = k.sku()
        val r = k.post("STAFF", "/api/receipts", k.body(k.line(s, 12, exp = future)))
        assertEquals(201, r.statusCode(), r.body())
        val id = jsonLong(r.body(), "id")
        assertEquals("/api/documents/$id", r.headers().firstValue("Location").get())
        assertEquals("POSTED", jsonString(r.body(), "status"))
        assertEquals(144_000L, k.balance(s))
        assertEquals(1L, k.movements(s))
        assertEquals(1L, f.audits("POST", "document", id))
        assertContains(r.body(), "\"factor\":12000")
    }

    @Test
    fun `auto lot code is generated per line and fractional entered quantity converts exactly`() {
        val s = k.sku()
        val r = k.post("MANAGER", "/api/receipts", k.body(k.line(s, java.math.BigDecimal("0.5"), exp = future), k.line(s, 1, exp = future)))
        assertEquals(201, r.statusCode(), r.body())
        assertEquals(18_000L, k.balance(s))
        assertContains(r.body(), "\"lotCode\":\"R${jsonLong(r.body(), "id")}-1\"")
        assertContains(r.body(), "\"lotCode\":\"R${jsonLong(r.body(), "id")}-2\"")
    }

    @Test
    fun `non integral base quantity is rejected and nothing is written`() {
        val s = k.sku()
        val before = k.docs()
        val r = k.post("STAFF", "/api/receipts", k.body(k.line(s, java.math.BigDecimal("0.00001"), exp = future)))
        assertEquals(422, r.statusCode(), r.body())
        assertContains(r.body(), "lines[0].enteredQty")
        assertEquals(before, k.docs())
        assertEquals(0L, k.movements(s))
    }

    @Test
    fun `validation errors use per line paths and write nothing`() {
        val s = k.sku()
        val r = k.post("STAFF", "/api/receipts", k.body(k.line(s, 1, exp = future), k.line(s, 0, exp = "bad")))
        assertEquals(422, r.statusCode())
        assertContains(r.body(), "VALIDATION_FAILED")
        assertContains(r.body(), "lines[1].enteredQty")
        assertContains(r.body(), "lines[1].expiryDate")
        assertEquals(0L, k.movements(s))
    }

    @Test
    fun `unknown sku, unit of another sku, missing or forbidden expiry are VALIDATION_FAILED`() {
        val a = k.sku()
        val b = k.sku()
        val noTrack = k.sku(trackExpiry = false)
        assertContains(k.post("STAFF", "/api/receipts", k.body(k.line(a, 1, exp = future).replace("\"skuId\":${a.id}", "\"skuId\":999999999"))).body(), "lines[0].skuId")
        assertContains(k.post("STAFF", "/api/receipts", k.body(k.line(a, 1, unit = b.box, exp = future))).body(), "lines[0].unitId")
        assertContains(k.post("STAFF", "/api/receipts", k.body(k.line(a, 1))).body(), "lines[0].expiryDate")
        assertContains(k.post("STAFF", "/api/receipts", k.body(k.line(noTrack, 1, exp = future))).body(), "lines[0].expiryDate")
        assertEquals(201, k.post("STAFF", "/api/receipts", k.body(k.line(noTrack, 1))).statusCode())
    }

    @Test
    fun `expired lot is rejected with LOT_EXPIRED and inactive sku with SKU_INACTIVE`() {
        val s = k.sku()
        val e = k.post("STAFF", "/api/receipts", k.body(k.line(s, 1, exp = LocalDate.now().minusDays(3).toString())))
        assertEquals(422, e.statusCode())
        assertContains(e.body(), "LOT_EXPIRED")
        val inactive = k.sku(active = false)
        val i = k.post("STAFF", "/api/receipts", k.body(k.line(inactive, 1, exp = future)))
        assertEquals(422, i.statusCode())
        assertContains(i.body(), "SKU_INACTIVE")
        assertEquals(0L, k.movements(s) + k.movements(inactive))
    }

    @Test
    fun `lot reuse never changes an existing lot`() {
        val s = k.sku()
        assertEquals(201, k.post("MANAGER", "/api/receipts", k.body(k.line(s, 1, lot = "L1", exp = future, cost = 10))).statusCode())
        // cùng lô, cùng hạn, không giá: dùng lại
        assertEquals(201, k.post("MANAGER", "/api/receipts", k.body(k.line(s, 1, lot = "L1", exp = future))).statusCode())
        // cùng giá (số tương đương): dùng lại
        assertEquals(201, k.post("MANAGER", "/api/receipts", k.body(k.line(s, 1, lot = "L1", exp = future, cost = java.math.BigDecimal("10.000")))).statusCode())
        assertEquals(36_000L, k.balance(s))
        // khác hạn / khác giá: xung đột, lô không đổi
        val e = k.post("MANAGER", "/api/receipts", k.body(k.line(s, 1, lot = "L1", exp = LocalDate.now().plusDays(500).toString())))
        assertEquals(409, e.statusCode()); assertContains(e.body(), "LOT_CONFLICT")
        val c = k.post("MANAGER", "/api/receipts", k.body(k.line(s, 1, lot = "L1", exp = future, cost = 11)))
        assertEquals(409, c.statusCode()); assertContains(c.body(), "LOT_CONFLICT")
        assertFalse(c.body().contains("\"unitCost\""))
        assertTrue(f.admin().use { it.scalarBool("SELECT unit_cost = 10 AND expiry_date = CAST(? AS date) FROM lots WHERE sku_id = ? AND lot_code = 'L1'", future, s.id) })
        assertEquals(36_000L, k.balance(s))
    }

    @Test
    fun `existing lot without cost cannot be given a cost later`() {
        val s = k.sku()
        assertEquals(201, k.post("MANAGER", "/api/receipts", k.body(k.line(s, 1, lot = "NC", exp = future))).statusCode())
        val r = k.post("MANAGER", "/api/receipts", k.body(k.line(s, 1, lot = "NC", exp = future, cost = 5)))
        assertEquals(409, r.statusCode(), r.body())
        assertEquals(null, f.admin().use { it.scalarString("SELECT unit_cost::text FROM lots WHERE sku_id = ? AND lot_code = 'NC'", s.id) })
    }

    @Test
    fun `several lines of the same new lot in one document share the lot, mismatch is a conflict`() {
        val s = k.sku()
        val ok = k.post("STAFF", "/api/receipts", k.body(k.line(s, 1, lot = "SAME", exp = future), k.line(s, 2, lot = "SAME", exp = future)))
        assertEquals(201, ok.statusCode(), ok.body())
        assertEquals(1L, f.admin().use { it.scalarLong("SELECT count(*) FROM lots WHERE sku_id = ?", s.id) })
        assertEquals(36_000L, k.balance(s))
        val bad = k.post("STAFF", "/api/receipts", k.body(k.line(s, 1, lot = "DIFF", exp = future), k.line(s, 1, lot = "DIFF", exp = LocalDate.now().plusDays(450).toString())))
        assertEquals(409, bad.statusCode())
        assertEquals(36_000L, k.balance(s))
    }

    @Test
    fun `multiple lines of one sku keep every line and the ledger matches line totals`() {
        val s = k.sku()
        val r = k.post("STAFF", "/api/receipts", k.body(k.line(s, 1, exp = future), k.line(s, 1, exp = future), k.line(s, 3, unit = s.baseUnit, exp = future)))
        assertEquals(201, r.statusCode(), r.body())
        val id = jsonLong(r.body(), "id")
        assertEquals(3L, f.admin().use { it.scalarLong("SELECT count(*) FROM document_lines WHERE document_id = ?", id) })
        assertEquals(24_003L, k.balance(s))
        assertEquals(24_003L, f.admin().use { it.scalarLong("SELECT sum(qty_delta) FROM stock_movements WHERE document_id = ?", id) })
    }

    @Test
    fun `occurredAt must carry an offset and is honoured within the backdating window`() {
        val s = k.sku()
        assertEquals(422, k.post("STAFF", "/api/receipts", k.body(k.line(s, 1, exp = future), extra = mapOf("occurredAt" to "2026-12-09T10:00:00"))).statusCode())
        val recent = java.time.OffsetDateTime.now(java.time.ZoneOffset.UTC).minusMinutes(1).toString()
        val ok = k.post("STAFF", "/api/receipts", k.body(k.line(s, 1, exp = future), extra = mapOf("occurredAt" to recent)))
        assertEquals(201, ok.statusCode(), ok.body())
        val old = java.time.OffsetDateTime.now(java.time.ZoneOffset.UTC).minusDays(10).toString()
        val tooOld = k.post("STAFF", "/api/receipts", k.body(k.line(s, 1, exp = future), extra = mapOf("occurredAt" to old)))
        assertTrue(tooOld.statusCode() in 400..499, tooOld.body())
        assertEquals(12_000L, k.balance(s))
    }

    @Test
    fun `large quantity needs confirmation only after three earlier receipts and the confirmation flag is accepted`() {
        val s = k.sku(trackExpiry = false)
        repeat(2) { assertEquals(201, k.post("STAFF", "/api/receipts", k.body(k.line(s, 1))).statusCode()) }
        // mới có 2 lần nhập trước: chưa đủ lịch sử, số lượng lớn vẫn nhận
        assertEquals(201, k.post("STAFF", "/api/receipts", k.body(k.line(s, 50))).statusCode())
        val t = k.sku(trackExpiry = false)
        repeat(3) { assertEquals(201, k.post("STAFF", "/api/receipts", k.body(k.line(t, 1))).statusCode()) }
        // 3 thung = đúng 3 lần trung vị: chưa vượt
        assertEquals(201, k.post("STAFF", "/api/receipts", k.body(k.line(t, 3))).statusCode())
        // lịch sử 12000,12000,12000,36000 -> trung vị 12000 -> ngưỡng 36000; 48000 vượt
        val big = k.body(k.line(t, 4))
        val need = k.post("STAFF", "/api/receipts", big)
        assertEquals(409, need.statusCode(), need.body())
        assertContains(need.body(), "CONFIRMATION_REQUIRED")
        assertContains(need.body(), "\"items\"")
        assertEquals(72_000L, k.balance(t))
        val ok = k.post("STAFF", "/api/receipts", k.body(k.line(t, 4), extra = mapOf("confirmLargeQuantity" to true)))
        assertEquals(201, ok.statusCode(), ok.body())
        assertEquals(120_000L, k.balance(t))
    }

    @Test
    fun `preview shows conversion, flags large quantity, writes nothing and never returns cost`() {
        val s = k.sku()
        val before = k.docs()
        val r = f.http.send("POST", "/api/receipts/preview", "{\"lines\":[" + k.line(s, 12, lot = "IGN", exp = future, cost = 7654321) + "]}", f.token("STAFF"))
        assertEquals(200, r.statusCode(), r.body())
        assertContains(r.body(), "12 thung = 144.000 ml")
        assertContains(r.body(), "\"requiresConfirmation\":false")
        assertFalse(r.body().contains("7654321"))
        assertFalse(r.body().contains("unitCost"))
        assertEquals(before, k.docs())
        assertEquals(0L, k.movements(s))
    }

    @Test
    fun `preview warns about near expiry`() {
        val s = k.sku()
        val near = LocalDate.now().plusDays(1).toString()
        val r = f.http.send("POST", "/api/receipts/preview", "{\"lines\":[" + k.line(s, 1, exp = near) + "]}", f.token("STAFF"))
        assertEquals(200, r.statusCode(), r.body())
        assertContains(r.body(), "NEAR_EXPIRY")
    }

    @Test
    fun `opening is allowed for manager and owner and forbidden for staff`() {
        val s = k.sku()
        assertEquals(403, k.post("STAFF", "/api/openings", k.body(k.line(s, 1, exp = future))).statusCode())
        assertEquals(0L, k.movements(s))
        val m = k.post("MANAGER", "/api/openings", k.body(k.line(s, 1, exp = future)))
        assertEquals(201, m.statusCode(), m.body())
        assertEquals("OPENING", jsonString(m.body(), "type"))
        assertEquals(201, k.post("OWNER", "/api/openings", k.body(k.line(s, 1, exp = future))).statusCode())
        assertEquals(24_000L, k.balance(s))
    }

    @Test
    fun `unauthenticated requests are rejected`() {
        assertEquals(401, f.http.send("POST", "/api/receipts", "{}").statusCode())
        assertEquals(401, f.http.send("POST", "/api/receipts/preview", "{}").statusCode())
        assertEquals(401, f.http.send("GET", "/api/documents/1").statusCode())
    }

    @Test
    fun `get document returns lines and movements, 404 for unknown id`() {
        val s = k.sku()
        val id = jsonLong(k.post("STAFF", "/api/receipts", k.body(k.line(s, 1, exp = future))).body(), "id")
        val g = f.http.send("GET", "/api/documents/$id", null, f.token("STAFF"))
        assertEquals(200, g.statusCode())
        assertContains(g.body(), "\"movements\"")
        assertContains(g.body(), "\"qtyDelta\":12000")
        val nf = f.http.send("GET", "/api/documents/999999999", null, f.token("STAFF"))
        assertEquals(404, nf.statusCode())
        assertContains(nf.body(), "NOT_FOUND")
        assertNotNull(g.headers())
    }
}
