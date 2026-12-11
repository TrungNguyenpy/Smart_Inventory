package com.smartinventory.inventory

import com.smartinventory.support.ApiFixture
import com.smartinventory.support.SharedCluster
import com.smartinventory.support.TestHttp
import com.smartinventory.support.TestSecrets
import com.smartinventory.support.appProperties
import com.smartinventory.support.count
import com.smartinventory.support.jsonLong
import com.smartinventory.support.jsonString
import com.smartinventory.support.scalarLong
import com.smartinventory.support.scalarString
import org.junit.jupiter.api.Test
import org.springframework.boot.test.context.SpringBootTest
import org.springframework.boot.test.web.server.LocalServerPort
import org.springframework.test.context.DynamicPropertyRegistry
import org.springframework.test.context.DynamicPropertySource
import java.net.http.HttpResponse
import kotlin.test.assertContains
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

/** `GET /api/documents` (3.3.3b): bộ lọc, khớp cùng dòng, COUNT khớp danh sách, thứ tự, phân trang, validation trên database `si_doclist`. */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class DocumentListApiIT {
    companion object {
        private const val DB = "si_doclist"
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

    private fun get(role: String, query: String): HttpResponse<String> = f.http.send("GET", "/api/documents$query", null, f.token(role))
    private fun ids(body: String): List<Long> = Regex("\"id\":(\\d+),\"type\"").findAll(body).map { it.groupValues[1].toLong() }.toList()
    private fun total(body: String) = jsonLong(body, "totalItems")

    @Test
    fun `every role can list, an anonymous caller cannot, and an item carries no cost or lines`() {
        val s = ib.sku()
        val id = k.receive(s, 100, "A", cost = 7)
        for (role in listOf("OWNER", "MANAGER", "STAFF")) {
            val r = get(role, "?skuId=${s.id}")
            assertEquals(200, r.statusCode(), r.body())
            assertEquals(listOf(id), ids(r.body()))
            assertEquals(1L, total(r.body()))
            assertContains(r.body(), "\"lineCount\":1")
            assertContains(r.body(), "\"locationCode\"")
            assertContains(r.body(), "\"createdBy\":{\"id\":")
            assertFalse(r.body().contains("unitCost"), r.body())
            assertFalse(r.body().contains("\"lines\""), r.body())
        }
        assertEquals(401, f.http.send("GET", "/api/documents?skuId=${s.id}", null, null).statusCode())
    }

    @Test
    fun `type and status accept several values and WASTE appears with its reason`() {
        val s = ib.sku()
        val rec = k.receive(s, 100, "A", at = k.ago(3))
        val lotA = k.lotId(s, "A")
        val iss = jsonLong(k.issue("MANAGER", k.line(s, 10), at = k.ago(2)).body(), "id")
        val ws = w.waste("MANAGER", w.line(s, 5, lotA), at = k.ago(1), reason = "do vo chai")
        assertEquals(201, ws.statusCode(), ws.body())
        val wid = jsonLong(ws.body(), "id")

        assertEquals(listOf(wid, iss, rec), ids(get("STAFF", "?skuId=${s.id}").body()))
        assertEquals(listOf(wid, rec), ids(get("STAFF", "?skuId=${s.id}&type=RECEIPT,WASTE").body()))
        assertEquals(listOf(iss), ids(get("STAFF", "?skuId=${s.id}&type=ISSUE").body()))
        assertEquals(listOf(wid, iss, rec), ids(get("STAFF", "?skuId=${s.id}&status=POSTED,REVERSED&type=issue,waste,receipt").body()))
        val w1 = get("STAFF", "?skuId=${s.id}&type=WASTE").body()
        assertContains(w1, "\"reason\":\"do vo chai\"")
        assertContains(w1, "\"status\":\"POSTED\"")
        val none = get("STAFF", "?skuId=${s.id}&status=DRAFT,CANCELLED")
        assertEquals(200, none.statusCode())
        assertEquals(0L, total(none.body()))
        assertEquals(0, count(none.body(), "lineCount"))
    }

    @Test
    fun `skuId and lotId must match on the same line, not on different lines of the document`() {
        val a = ib.sku()
        val b = ib.sku()
        val r = ib.post(
            "MANAGER", "/api/receipts",
            ib.body(ib.line(a, 5, unit = a.baseUnit, lot = "LA", exp = k.today(60)), ib.line(b, 5, unit = b.baseUnit, lot = "LB", exp = k.today(60))),
        )
        assertEquals(201, r.statusCode(), r.body())
        val doc = jsonLong(r.body(), "id")
        val lotA = k.lotId(a, "LA")
        val lotB = k.lotId(b, "LB")
        assertEquals(listOf(doc), ids(get("STAFF", "?skuId=${a.id}&lotId=$lotA").body()))
        assertEquals(listOf(doc), ids(get("STAFF", "?skuId=${b.id}&lotId=$lotB").body()))
        // sku của dòng 1 nhưng lô của dòng 2: phiếu có cả hai nhưng không có dòng nào khớp cả hai điều kiện
        val cross = get("STAFF", "?skuId=${a.id}&lotId=$lotB")
        assertEquals(200, cross.statusCode())
        assertEquals(0L, total(cross.body()))
        assertEquals(emptyList(), ids(cross.body()))
        assertEquals(listOf(doc), ids(get("STAFF", "?lotId=$lotB").body()))
    }

    @Test
    fun `a document with several lines of one sku is listed once and totalItems equals the listed rows`() {
        val s = ib.sku()
        k.receive(s, 100, "A", exp = k.today(30), at = k.ago(4))
        k.receive(s, 100, "B", exp = k.today(60), at = k.ago(3))
        val lotA = k.lotId(s, "A")
        val lotB = k.lotId(s, "B")
        val ws = w.waste("STAFF", w.line(s, 10, lotA), w.line(s, 10, lotB), w.line(s, 5, lotA), reason = "kiem ke huy")
        assertEquals(201, ws.statusCode(), ws.body())
        val wid = jsonLong(ws.body(), "id")
        val r = get("STAFF", "?skuId=${s.id}&type=WASTE")
        assertEquals(listOf(wid), ids(r.body()))
        assertEquals(1L, total(r.body()))
        assertContains(r.body(), "\"lineCount\":3")
        val byLot = get("STAFF", "?lotId=$lotA&type=WASTE")
        assertEquals(listOf(wid), ids(byLot.body()))
        assertEquals(1L, total(byLot.body()))
    }

    @Test
    fun `order is occurredAt then id descending and pages add up to totalItems with no gaps or repeats`() {
        val s = ib.sku()
        val made = (5 downTo 1).map { h -> k.receive(s, 10, "L$h", at = k.ago(h.toLong())) } // cũ nhất tạo trước
        val expected = made.reversed() // mới nhất trước
        val p0 = get("MANAGER", "?skuId=${s.id}&size=2&page=0").body()
        val p1 = get("MANAGER", "?skuId=${s.id}&size=2&page=1").body()
        val p2 = get("MANAGER", "?skuId=${s.id}&size=2&page=2").body()
        val p3 = get("MANAGER", "?skuId=${s.id}&size=2&page=3").body()
        assertEquals(expected, ids(p0) + ids(p1) + ids(p2))
        assertEquals(5L, total(p0))
        assertEquals(5L, total(p2))
        assertEquals(5L, total(p3))
        assertEquals(3L, jsonLong(p0, "totalPages"))
        assertEquals(emptyList(), ids(p3))
        assertEquals(2L, jsonLong(p0, "size"))
        assertEquals(1L, jsonLong(p1, "page"))
        // cùng occurredAt thì id lớn hơn đứng trước
        val same = k.ago(1)
        val s2 = ib.sku()
        val x = k.receive(s2, 10, "X", at = same)
        val y = k.receive(s2, 10, "Y", at = same)
        assertEquals(listOf(y, x), ids(get("MANAGER", "?skuId=${s2.id}").body()))
    }

    @Test
    fun `date range uses Ho Chi Minh calendar days and createdBy filters by author`() {
        val s = ib.sku()
        val old = k.receive(s, 10, "OLD", at = k.ago(30))
        val nowDoc = k.receive(s, 5, "NEW", at = null, role = "MANAGER")
        val vn = "Asia/Ho_Chi_Minh"
        val oldDay = f.admin().use { it.scalarString("SELECT (occurred_at AT TIME ZONE '$vn')::date::text FROM documents WHERE id = ?", old) }!!
        val today = k.today()
        assertEquals(listOf(old), ids(get("STAFF", "?skuId=${s.id}&from=$oldDay&to=$oldDay").body()))
        assertEquals(listOf(old), ids(get("STAFF", "?skuId=${s.id}&to=${k.today(-1)}").body()))
        val fromToday = ids(get("STAFF", "?skuId=${s.id}&from=$today").body())
        assertEquals(listOf(nowDoc), fromToday)
        assertEquals(0L, total(get("STAFF", "?skuId=${s.id}&from=${k.today(1)}").body()))
        val staffId = f.admin().use { it.scalarLong("SELECT id FROM app_users WHERE username = 'fxstaff'") }
        val managerId = f.admin().use { it.scalarLong("SELECT id FROM app_users WHERE username = 'fxmanager'") }
        assertEquals(listOf(nowDoc, old), ids(get("OWNER", "?skuId=${s.id}&createdBy=$managerId").body()))
        assertEquals(0L, total(get("OWNER", "?skuId=${s.id}&createdBy=$staffId").body()))
        assertEquals(0L, total(get("OWNER", "?skuId=${s.id}&createdBy=999999999").body()))
    }

    @Test
    fun `invalid page, id and filter values are 422 VALIDATION_FAILED with the offending fields, and nothing is written`() {
        val before = ib.docs()
        val cases = mapOf(
            "?size=101" to "size", "?size=0" to "size", "?page=-1" to "page", "?page=x" to "page",
            "?type=SALE" to "type", "?type=STOCKTAKE" to "type", "?status=DONE" to "status", "?type=RECEIPT,," to "type",
            "?skuId=abc" to "skuId", "?skuId=0" to "skuId", "?lotId=-1" to "lotId", "?createdBy=1.5" to "createdBy",
            "?from=2026-13-40" to "from", "?to=hom-nay" to "to", "?from=2026-12-11&to=2026-12-10" to "from",
        )
        for ((q, field) in cases) {
            val r = get("STAFF", q)
            assertEquals(422, r.statusCode(), "$q -> ${r.body()}")
            assertEquals("VALIDATION_FAILED", jsonString(r.body(), "code"), q)
            assertTrue(r.body().contains("\"$field\""), q + " -> " + r.body())
        }
        val many = get("STAFF", "?size=500&page=-1&type=x&skuId=y")
        assertEquals(422, many.statusCode())
        for (fld in listOf("size", "page", "type", "skuId")) assertContains(many.body(), "\"$fld\"")
        assertEquals(before, ib.docs())
        assertTrue(get("STAFF", "?size=100&page=0").statusCode() == 200)
    }

    @Test
    fun `COUNT and the page use one filter - totalItems equals the rows over all pages for combined filters`() {
        val s = ib.sku()
        val t = ib.sku()
        k.receive(s, 100, "A", at = k.ago(6))
        k.receive(t, 100, "T", at = k.ago(5))
        k.issue("MANAGER", k.line(s, 10), at = k.ago(4))
        k.issue("MANAGER", k.line(t, 10), at = k.ago(3))
        w.waste("MANAGER", w.line(s, 5, k.lotId(s, "A")), at = k.ago(2), reason = "do vo")
        val queries = listOf(
            "?skuId=${s.id}", "?skuId=${s.id}&type=ISSUE,WASTE", "?skuId=${t.id}&type=RECEIPT", "?type=WASTE&status=POSTED&skuId=${s.id}",
            "?skuId=${s.id}&lotId=${k.lotId(s, "A")}&from=${k.today(-2)}&to=${k.today()}",
        )
        for (q in queries) {
            var seen = 0
            var page = 0
            var reported = -1L
            while (true) {
                val b = get("OWNER", "$q&size=1&page=$page").body()
                reported = total(b)
                val n = count(b, "lineCount")
                seen += n
                if (n == 0) break
                page++
            }
            assertEquals(reported, seen.toLong(), q)
        }
        assertEquals(3L, total(get("OWNER", "?skuId=${s.id}").body()))
        assertEquals(2L, total(get("OWNER", "?skuId=${s.id}&type=ISSUE,WASTE").body()))
        assertEquals(1L, total(get("OWNER", "?skuId=${t.id}&type=RECEIPT").body()))
    }

    @Test
    fun `an inactive sku with stock still lists its documents`() {
        val s = ib.sku()
        val id = k.receive(s, 10, "A")
        f.admin().use { c -> c.prepareStatement("UPDATE skus SET is_active = false WHERE id = ?").use { it.setLong(1, s.id); it.executeUpdate() } }
        assertEquals(listOf(id), ids(get("STAFF", "?skuId=${s.id}").body()))
    }

}
