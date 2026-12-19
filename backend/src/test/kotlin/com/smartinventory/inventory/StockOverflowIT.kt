package com.smartinventory.inventory

import com.smartinventory.support.ApiFixture
import com.smartinventory.support.SharedCluster
import com.smartinventory.support.TestHttp
import com.smartinventory.support.TestSecrets
import com.smartinventory.support.appProperties
import com.smartinventory.support.json
import com.smartinventory.support.jsonLong
import com.smartinventory.support.jsonString
import com.smartinventory.support.scalarLong
import org.junit.jupiter.api.Test
import org.springframework.boot.test.context.SpringBootTest
import org.springframework.boot.test.web.server.LocalServerPort
import org.springframework.test.context.DynamicPropertyRegistry
import org.springframework.test.context.DynamicPropertySource
import java.math.BigDecimal
import java.net.http.HttpResponse
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import kotlin.test.assertContains
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

/**
 * S3 (4.5S): tổng tồn của một SKU không bao giờ vượt Long.MAX_VALUE (9223372036854775807) đơn vị gốc, trên MỌI đường làm tăng tồn:
 * nhập, tồn đầu, đảo phiếu xuất, điều chỉnh kiểm kê. Đúng bằng Long.MAX vẫn hợp lệ. Vượt thì 422 STOCK_TOTAL_OVERFLOW, không ghi gì,
 * và danh sách tồn kho, cảnh báo của SKU khác vẫn đọc được (database `si_stock_overflow`).
 *
 * Số lượng dựng từ đơn vị `e18` (1 đơn vị = 10^18 đơn vị gốc): Long.MAX = 9 e18 + 0,223372 e18 + 36.854.775.807 đơn vị gốc.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class StockOverflowIT {
    companion object {
        private const val DB = "si_stock_overflow"
        private val SECRET = TestSecrets.jwtSecret()
        private const val MAX = 9223372036854775807L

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
    private val rv by lazy { ReversalKit(f, ib, k) }
    private val st by lazy { StocktakeKit(f, ib, k, rv) }

    /** SKU không theo dõi hạn, có thêm đơn vị `e18`. Trả (SKU, id đơn vị e18). */
    private fun bigSku(): Pair<TestSku, Long> {
        val s = ib.sku(trackExpiry = false)
        val r = f.http.send("POST", "/api/skus/${s.id}/units", json("code" to "e18", "factor" to 1_000_000_000_000_000_000L), f.token("MANAGER"))
        check(r.statusCode() == 201) { r.body() }
        val unit = f.admin().use { it.scalarLong("SELECT id FROM sku_units WHERE sku_id = ? AND code = 'e18'", s.id) }
        return s to unit
    }

    private fun total(s: TestSku): Long = f.admin().use { it.scalarLong("SELECT coalesce(sum(quantity), 0) FROM stock_balances WHERE sku_id = ?", s.id) }
    private fun receipt(role: String, s: TestSku, qty: Number, unit: Long): HttpResponse<String> =
        ib.post(role, "/api/receipts", ib.body(ib.line(s, qty, unit = unit), extra = mapOf("confirmLargeQuantity" to true)))

    private fun assertOverflow(r: HttpResponse<String>) {
        assertEquals(422, r.statusCode(), r.body())
        assertEquals("STOCK_TOTAL_OVERFLOW", jsonString(r.body(), "code"))
        assertContains(r.body(), "9223372036854775807")
    }

    private fun assertReadsStillWork() {
        for (p in listOf("/api/inventory/stock?size=100", "/api/alerts?size=100")) {
            val r = f.http.send("GET", p, null, f.token("OWNER"))
            assertEquals(200, r.statusCode(), "$p ${r.body()}")
        }
        assertEquals(emptyList<String>(), f.admin().use { LedgerInvariants.violations(it) })
    }

    @Test
    fun `a total of exactly Long MAX is accepted and one more base unit is rejected without writing anything`() {
        val (s, e18) = bigSku()
        assertEquals(201, receipt("MANAGER", s, 9, e18).statusCode())
        assertEquals(201, receipt("MANAGER", s, BigDecimal("0.223372"), e18).statusCode())
        assertEquals(201, receipt("MANAGER", s, 36_854_775_807L, s.baseUnit).statusCode())
        assertEquals(MAX, total(s))

        val docs = ib.docs()
        val moves = ib.movements(s)
        val r = receipt("MANAGER", s, 1, s.baseUnit)
        assertOverflow(r)
        assertEquals(docs, ib.docs())
        assertEquals(moves, ib.movements(s))
        assertEquals(MAX, total(s))
        assertReadsStillWork()
    }

    @Test
    fun `two lines each valid alone but over the limit across documents are rejected for every role`() {
        val (s, e18) = bigSku()
        assertEquals(201, receipt("STAFF", s, 9, e18).statusCode())
        for (role in listOf("STAFF", "MANAGER", "OWNER")) assertOverflow(receipt(role, s, 9, e18))
        assertEquals(9_000_000_000_000_000_000L, total(s))
    }

    @Test
    fun `an overflowing SKU rejection leaves other SKUs stock list and alerts working`() {
        val other = ib.sku(trackExpiry = false)
        assertEquals(201, ib.post("MANAGER", "/api/receipts", ib.body(ib.line(other, 5, unit = other.baseUnit))).statusCode())
        val (s, e18) = bigSku()
        assertEquals(201, receipt("MANAGER", s, 9, e18).statusCode())
        assertOverflow(receipt("MANAGER", s, 9, e18))
        val list = f.http.send("GET", "/api/inventory/stock?size=100", null, f.token("STAFF"))
        assertEquals(200, list.statusCode(), list.body())
        assertContains(list.body(), other.code)
        assertContains(list.body(), s.code)
        assertReadsStillWork()
    }

    @Test
    fun `concurrent receipts cannot both fit - exactly the ones that fit succeed`() {
        val (s, e18) = bigSku()
        val n = 8 // mỗi lệnh 1,2 e18: vừa 7 lệnh (8,4 e18), lệnh thứ 8 (9,6 e18) vượt Long.MAX
        val pool = Executors.newFixedThreadPool(n)
        val start = CountDownLatch(1)
        val results = (1..n).map { pool.submit<Pair<Int, String>> { start.await(); val r = receipt("MANAGER", s, BigDecimal("1.2"), e18); r.statusCode() to r.body() } }
        start.countDown()
        val got = results.map { it.get(60, TimeUnit.SECONDS) }
        pool.shutdown()
        assertEquals(7, got.count { it.first == 201 }, got.toString())
        assertEquals(1, got.count { it.first == 422 && it.second.contains("STOCK_TOTAL_OVERFLOW") }, got.toString())
        assertEquals(8_400_000_000_000_000_000L, total(s))
        assertEquals(7L, ib.movements(s))
        assertReadsStillWork()
    }

    @Test
    fun `an opening cannot push the total over the limit and nothing is written`() {
        val (s, e18) = bigSku()
        assertEquals(201, ib.post("MANAGER", "/api/openings", ib.body(ib.line(s, 9, unit = e18))).statusCode())
        val docs = ib.docs()
        assertOverflow(ib.post("MANAGER", "/api/openings", ib.body(ib.line(s, 9, unit = e18))))
        assertEquals(docs, ib.docs())
        assertEquals(1L, ib.movements(s))
    }

    @Test
    fun `approving the reversal of an issue is rejected when the returned stock would exceed the limit`() {
        val (s, e18) = bigSku()
        assertEquals(201, receipt("MANAGER", s, 9, e18).statusCode())
        val issue = k.issue("STAFF", k.line(s, 1, unit = e18))
        assertEquals(201, issue.statusCode(), issue.body())
        val issueId = jsonLong(issue.body(), "id")
        assertEquals(201, receipt("MANAGER", s, BigDecimal("1.2"), e18).statusCode()) // tổng 9,2 e18
        val requester = rv.user("MANAGER")
        val approver = rv.user("MANAGER")
        val revId = rv.requested(requester.token, issueId)
        val before = total(s)

        val r = rv.approve(approver.token, revId)
        assertOverflow(r)
        assertEquals("DRAFT", rv.status(revId))
        assertEquals(0L, rv.movementsOf(revId))
        assertEquals(before, total(s))
        assertEquals("POSTED", rv.status(issueId))
        assertReadsStillWork()
    }

    @Test
    fun `approving a stocktake whose positive adjustment would exceed the limit is rejected and the stocktake stays open`() {
        val (s, e18) = bigSku()
        assertEquals(201, receipt("MANAGER", s, 9, e18).statusCode())
        assertEquals(201, receipt("MANAGER", s, BigDecimal("0.2"), e18).statusCode()) // tổng 9,2 e18
        val lots = f.admin().use { c ->
            c.prepareStatement("SELECT lot_id FROM stock_balances WHERE sku_id = ? ORDER BY quantity DESC").use { ps ->
                ps.setLong(1, s.id)
                ps.executeQuery().use { rs -> generateSequence { if (rs.next()) rs.getLong(1) else null }.toList() }
            }
        }
        assertEquals(2, lots.size)
        val id = st.created(f.token("MANAGER"), s)
        val staff = f.token("STAFF")
        assertEquals(201, st.count(staff, id, lots[0], 9, e18).statusCode())
        assertEquals(201, st.count(staff, id, lots[1], BigDecimal("0.3"), e18, note = "dem lai thuc te").statusCode()) // +0,1 e18 => 9,3 e18 > Long.MAX; lệch 50% nên bắt buộc ghi chú (NOTE_REQUIRED)

        val r = st.approve(f.token("MANAGER"), id)
        assertOverflow(r)
        assertEquals("DRAFT", rv.status(id))
        assertEquals(0L, st.movementsOf(id))
        assertEquals(9_200_000_000_000_000_000L, total(s))
        assertFalse(r.body().isEmpty())
        assertTrue(total(s) <= MAX)
        assertReadsStillWork()
    }
}
