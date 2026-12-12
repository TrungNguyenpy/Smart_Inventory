package com.smartinventory.inventory

import com.smartinventory.support.ApiFixture
import com.smartinventory.support.SharedCluster
import com.smartinventory.support.TestHttp
import com.smartinventory.support.TestSecrets
import com.smartinventory.support.appProperties
import com.smartinventory.support.exec
import com.smartinventory.support.jsonLong
import com.smartinventory.support.scalarLong
import org.junit.jupiter.api.Test
import org.springframework.boot.test.context.SpringBootTest
import org.springframework.boot.test.web.server.LocalServerPort
import org.springframework.test.context.DynamicPropertyRegistry
import org.springframework.test.context.DynamicPropertySource
import java.net.http.HttpResponse
import java.util.UUID
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

/** `GET /api/alerts` (3.5.1) trên database `si_alerts`. Mỗi test dùng nhóm SKU riêng nên độc lập thứ tự. */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class AlertApiIT {
    companion object {
        private const val DB = "si_alerts"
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

    /** Một phần tử của `items`, đọc các trường mà test cần. */
    private data class A(val type: String, val skuId: Long, val available: Long, val min: Long, val lot: String?, val qty: Long?, val days: Long?)

    private fun get(role: String, path: String): HttpResponse<String> = f.http.send("GET", path, null, f.token(role))

    private fun alerts(query: String, role: String = "STAFF"): List<A> {
        val r = get(role, "/api/alerts?size=100&$query")
        assertEquals(200, r.statusCode(), r.body())
        return parse(r.body())
    }

    private fun parse(body: String): List<A> = body.split("{\"type\":").drop(1).map { s ->
        fun num(name: String): Long? = Regex("\"$name\":(-?\\d+|null)").find(s)!!.groupValues[1].toLongOrNull()
        A(
            Regex("^\"([A-Z_]+)\"").find(s)!!.groupValues[1],
            Regex("\"sku\":\\{\"id\":(\\d+)").find(s)!!.groupValues[1].toLong(),
            num("availableQty")!!, num("minStock")!!,
            Regex("\"lot\":\\{\"id\":\\d+,\"code\":\"([^\"]+)\"").find(s)?.groupValues?.get(1),
            num("qty"), num("daysLeft"),
        )
    }

    private fun total(query: String): Long = jsonLong(get("STAFF", "/api/alerts?$query").body(), "totalItems")

    private fun category() = "al-" + UUID.randomUUID().toString().take(8)

    /** SKU trong nhóm [cat] với tồn tối thiểu [min] và ngày cảnh báo 7. */
    private fun sku(cat: String, min: Long = 0, trackExpiry: Boolean = true): TestSku {
        val s = ib.sku(trackExpiry = trackExpiry)
        f.admin().use { it.exec("UPDATE skus SET category = ?, min_stock = ?, expiry_warn_days = 7 WHERE id = ?", cat, min, s.id) }
        return s
    }

    private fun issueAll(s: TestSku, qty: Long) = assertEquals(201, k.issue("MANAGER", k.line(s, qty)).statusCode())

    @Test
    fun `every role can read, anonymous gets 401, no purchase price and nothing is written`() {
        val cat = category()
        val s = sku(cat, min = 500)
        k.receive(s, 100, "A", exp = k.today(1), cost = 31337)
        val count = { t: String -> f.admin().use { it.scalarLong("SELECT count(*) FROM $t") } }
        listOf("OWNER", "STAFF").forEach { f.token(it) } // đăng nhập trước để audit đăng nhập không lẫn vào phép đếm
        val before = listOf("documents", "stock_movements", "audit_log", "idempotency_keys").map(count)
        for (role in listOf("OWNER", "MANAGER", "STAFF")) {
            val r = get(role, "/api/alerts?category=$cat")
            assertEquals(200, r.statusCode(), role)
            assertEquals(2L, jsonLong(r.body(), "totalItems"), role)
            assertFalse(r.body().contains("unitCost") || r.body().contains(":31337"), r.body())
        }
        assertEquals(401, f.http.send("GET", "/api/alerts", null, null).statusCode())
        assertEquals(before, listOf("documents", "stock_movements", "audit_log", "idempotency_keys").map(count))
    }

    @Test
    fun `expiry boundaries - yesterday expired, today and today plus warn days near, one day later nothing`() {
        val cat = category()
        val s = sku(cat)
        k.receive(s, 100, "OLD", exp = k.today(-1), at = k.ago(47))
        k.receive(s, 30, "T0", exp = k.today(0))
        k.receive(s, 20, "T7", exp = k.today(7))
        k.receive(s, 50, "T8", exp = k.today(8))
        val a = alerts("category=$cat")
        assertEquals(listOf("EXPIRED", "NEAR_EXPIRY", "NEAR_EXPIRY"), a.map { it.type })
        assertEquals(listOf("OLD", "T0", "T7"), a.map { it.lot })
        assertEquals(listOf(100L, 30L, 20L), a.map { it.qty })
        assertEquals(listOf(-1L, 0L, 7L), a.map { it.days })
        assertTrue(a.all { it.available == 100L }) // 200 - 100 hết hạn

        val noExpiry = sku(cat, trackExpiry = false)
        k.receive(noExpiry, 10, "P1", exp = null)
        assertEquals(emptyList<A>(), alerts("skuId=${noExpiry.id}"))
    }

    @Test
    fun `out of stock and low stock are exclusive and follow the accepted belowMin rule`() {
        val cat = category()
        val neverNoMin = sku(cat)
        val neverWithMin = sku(cat, min = 10)
        val usedUpNoMin = sku(cat)
        val usedUpWithMin = sku(cat, min = 10)
        val atMin = sku(cat, min = 100)
        val aboveMin = sku(cat, min = 100)
        val onlyExpired = sku(cat)
        k.receive(usedUpNoMin, 5, "A")
        k.receive(usedUpWithMin, 5, "A")
        issueAll(usedUpNoMin, 5)
        issueAll(usedUpWithMin, 5)
        k.receive(atMin, 100, "A")
        k.receive(aboveMin, 101, "A")
        k.receive(onlyExpired, 40, "OLD", exp = k.today(-1), at = k.ago(47))

        val a = alerts("category=$cat")
        val typesOf = { s: TestSku -> a.filter { it.skuId == s.id }.map { it.type } }
        assertEquals(emptyList<String>(), typesOf(neverNoMin))
        assertEquals(listOf("OUT_OF_STOCK"), typesOf(neverWithMin))
        assertEquals(listOf("OUT_OF_STOCK"), typesOf(usedUpNoMin))
        assertEquals(listOf("OUT_OF_STOCK"), typesOf(usedUpWithMin)) // không kèm LOW_STOCK
        assertEquals(listOf("LOW_STOCK"), typesOf(atMin)) // khả dụng = M
        assertEquals(emptyList<String>(), typesOf(aboveMin)) // khả dụng = M + 1
        assertEquals(listOf("OUT_OF_STOCK", "EXPIRED"), typesOf(onlyExpired))
        val low = a.single { it.type == "LOW_STOCK" }
        assertEquals(listOf(100L, 100L), listOf(low.available, low.min))
        assertTrue(a.filter { it.type == "OUT_OF_STOCK" }.all { it.lot == null && it.qty == null && it.days == null })
    }

    @Test
    fun `a reversed receipt does not count as ever received`() {
        val cat = category()
        val s = sku(cat)
        val doc = k.receive(s, 25, "A")
        val rv = ReversalKit(f, ib, k)
        val approve = rv.approve(rv.user("MANAGER").token, rv.requested(rv.user("MANAGER").token, doc))
        assertEquals(200, approve.statusCode(), approve.body())
        assertEquals(emptyList<A>(), alerts("category=$cat"))
    }

    @Test
    fun `an inactive sku keeps its expiry alerts and gets no stock alert`() {
        val cat = category()
        val stocked = sku(cat, min = 1000)
        val empty = sku(cat, min = 10)
        k.receive(stocked, 30, "T1", exp = k.today(1))
        f.admin().use { it.exec("UPDATE skus SET is_active = false WHERE id IN (?, ?)", stocked.id, empty.id) }
        val a = alerts("category=$cat")
        assertEquals(listOf("NEAR_EXPIRY"), a.map { it.type })
        assertEquals(stocked.id, a.single().skuId)
        assertTrue(get("STAFF", "/api/alerts?category=$cat").body().contains("\"active\":false"))
    }

    @Test
    fun `alerts agree with inventory stock - belowMin set, expired and near-expiry quantities`() {
        val cat = category()
        val low = sku(cat, min = 100)
        val out = sku(cat, min = 100)
        val fine = sku(cat, min = 1)
        k.receive(low, 60, "OLD", exp = k.today(-1), at = k.ago(47))
        k.receive(low, 30, "NEAR", exp = k.today(3))
        k.receive(low, 20, "OK", exp = k.today(60))
        k.receive(fine, 40, "NEAR", exp = k.today(2))
        val a = alerts("category=$cat")

        val stock = get("STAFF", "/api/inventory/stock?category=$cat&hasStock=false&belowMin=true&active=true").body()
        val belowMin = Regex("\"skuId\":(\\d+)").findAll(stock).map { it.groupValues[1].toLong() }.toSet()
        assertEquals(setOf(low.id, out.id), belowMin)
        assertEquals(belowMin, a.filter { it.type == "LOW_STOCK" || it.type == "OUT_OF_STOCK" }.map { it.skuId }.toSet())

        val row = get("STAFF", "/api/inventory/stock?q=${low.code}").body()
        assertEquals(jsonLong(row, "expiredQty"), a.filter { it.skuId == low.id && it.type == "EXPIRED" }.sumOf { it.qty!! })
        assertEquals(jsonLong(row, "nearExpiryQty"), a.filter { it.skuId == low.id && it.type == "NEAR_EXPIRY" }.sumOf { it.qty!! })
        assertEquals(jsonLong(row, "availableQty"), a.first { it.skuId == low.id }.available)
    }

    @Test
    fun `filters combine, pages add up to totalItems without duplicates and bad parameters are 422`() {
        val cat = category()
        val skus = (1..3).map { sku(cat, min = 500) }
        skus.forEachIndexed { i, s ->
            k.receive(s, 100, "A", exp = k.today(1L + i))
            k.receive(s, 100, "B", exp = k.today(1L + i))
        }
        val all = alerts("category=${cat.uppercase()}")
        assertEquals(9, all.size) // 3 LOW_STOCK + 6 lô cận hạn
        assertEquals(listOf("LOW_STOCK", "LOW_STOCK", "LOW_STOCK"), all.take(3).map { it.type })
        assertEquals(3L, total("category=$cat&type=low_stock"))
        assertEquals(6L, total("category=$cat&type=NEAR_EXPIRY,EXPIRED"))
        assertEquals(3L, total("skuId=${skus[0].id}"))
        assertEquals(2L, total("skuId=${skus[0].id}&type=NEAR_EXPIRY&category=$cat"))
        val paged = (0..4).flatMap { pageOf(cat, it) }
        assertEquals(all, paged)
        assertEquals(0L, total("skuId=999999999"))
        for ((query, field) in listOf("type=REORDER" to "type", "skuId=x" to "skuId", "size=0" to "size", "page=-1" to "page", "category=" to "category")) {
            val r = get("STAFF", "/api/alerts?$query")
            assertEquals(422, r.statusCode(), query)
            assertTrue(r.body().contains("VALIDATION_FAILED") && r.body().contains("\"$field\""), r.body())
        }
    }

    /** Trang [page] cỡ 2 của nhóm [cat] (tổng 9 cảnh báo). */
    private fun pageOf(cat: String, page: Int): List<A> {
        val r = get("STAFF", "/api/alerts?category=$cat&size=2&page=$page")
        assertEquals(9L, jsonLong(r.body(), "totalItems"))
        assertEquals(5L, jsonLong(r.body(), "totalPages"))
        return parse(r.body()).also { assertEquals(if (page == 4) 1 else 2, it.size) }
    }
}
