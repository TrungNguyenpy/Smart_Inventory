package com.smartinventory.inventory

import com.smartinventory.support.ApiFixture
import com.smartinventory.support.SharedCluster
import com.smartinventory.support.TestHttp
import com.smartinventory.support.TestSecrets
import com.smartinventory.support.appProperties
import com.smartinventory.support.count
import com.smartinventory.support.exec
import com.smartinventory.support.jsonLong
import com.smartinventory.support.jsonString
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

/** `/api/inventory/stock|lots|movements` (3.3.3c) trên database `si_invq`: availableQty, ranh giới hạn dùng, hasStock, belowMin, unitCost, COUNT. */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class InventoryQueryApiIT {
    companion object {
        private const val DB = "si_invq"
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

    private fun get(role: String, path: String): HttpResponse<String> = f.http.send("GET", path, null, f.token(role))
    private fun num(body: String, name: String): Long = Regex("\"$name\":(-?\\d+)").find(body)!!.groupValues[1].toLong()
    private fun total(body: String) = jsonLong(body, "totalItems")
    private fun codes(body: String): List<String> = Regex("\"code\":\"([^\"]+)\"").findAll(body).map { it.groupValues[1] }.toList()
    private fun lotCodes(body: String): List<String> = Regex("\"lotCode\":\"([^\"]+)\"").findAll(body).map { it.groupValues[1] }.toList()
    private fun statuses(body: String): List<String> = Regex("\"expiryStatus\":\"([^\"]+)\"").findAll(body).map { it.groupValues[1] }.toList()

    /** Đặt nhóm, tồn tối thiểu và ngày cảnh báo (7) cho SKU. */
    private fun setup(s: TestSku, category: String? = null, min: Long = 0) {
        f.admin().use { it.exec("UPDATE skus SET category = ?, min_stock = ?, expiry_warn_days = 7 WHERE id = ?", category, min, s.id) }
    }

    private fun stockOf(s: TestSku, role: String = "MANAGER", extra: String = ""): String {
        val r = get(role, "/api/inventory/stock?q=${s.code}&hasStock=false$extra")
        assertEquals(200, r.statusCode(), r.body())
        return r.body()
    }

    @Test
    fun `every role can read all three endpoints, anonymous gets 401, unitCost is hidden from STAFF only`() {
        val s = ib.sku()
        setup(s)
        k.receive(s, 100, "A", cost = 7)
        k.receive(s, 50, "B", exp = k.today(90))
        for (role in listOf("OWNER", "MANAGER", "STAFF")) {
            assertEquals(1L, total(stockOf(s, role)), role)
            assertEquals(2L, total(get(role, "/api/inventory/lots?skuId=${s.id}").body()), role)
            assertEquals(200, get(role, "/api/inventory/movements?skuId=${s.id}").statusCode(), role)
        }
        for (role in listOf("OWNER", "MANAGER")) {
            val b = get(role, "/api/inventory/lots?skuId=${s.id}").body()
            assertTrue(Regex("\"unitCost\":7(\\.0+)?[,}]").containsMatchIn(b), "$role $b")
            assertEquals(1, Regex("\"unitCost\":null").findAll(b).count(), "lô không có giá thì null: $role")
        }
        val staff = get("STAFF", "/api/inventory/lots?skuId=${s.id}").body()
        assertEquals(2, count(staff, "unitCost"))
        assertEquals(2, Regex("\"unitCost\":null").findAll(staff).count(), staff)
        assertFalse(get("STAFF", "/api/inventory/stock?q=${s.code}").body().contains("unitCost"))
        assertFalse(get("MANAGER", "/api/inventory/movements?skuId=${s.id}").body().contains("unitCost"))
        for (p in listOf("/api/inventory/stock", "/api/inventory/lots", "/api/inventory/movements?skuId=${s.id}")) {
            assertEquals(401, f.http.send("GET", p, null, null).statusCode(), p)
        }
    }

    @Test
    fun `quantity, expiredQty, nearExpiryQty and availableQty are base-unit sums over lots with no double counting`() {
        val s = ib.sku()
        setup(s)
        k.receive(s, 100, "OLD", exp = k.today(-1), at = k.ago(47)) // đã hết hạn (hôm qua)
        k.receive(s, 30, "T0", exp = k.today(0)) // đúng ngày hạn: cận hạn, chưa hết hạn
        k.receive(s, 20, "T7", exp = k.today(7)) // còn đúng bằng số ngày cảnh báo: cận hạn
        k.receive(s, 50, "T8", exp = k.today(8)) // còn hơn số ngày cảnh báo: OK
        val b = stockOf(s)
        assertEquals(200L, num(b, "quantity"))
        assertEquals(100L, num(b, "expiredQty"))
        assertEquals(50L, num(b, "nearExpiryQty")) // 30 + 20: tổng số lượng, không phải số lô (2)
        assertEquals(100L, num(b, "availableQty")) // quantity - expiredQty; lô cận hạn vẫn khả dụng
        assertEquals(4L, num(b, "lotCount"))
        assertEquals(num(b, "quantity"), num(b, "expiredQty") + num(b, "nearExpiryQty") + 50L) // ba nhóm rời nhau
        assertTrue(b.contains("\"nearestExpiryDate\":\"${k.today(-1)}\""), b)
        assertEquals(-1L, num(b, "nearestDaysLeft"))
        assertTrue(b.contains("\"baseUnit\":\"ml\"") && b.contains("\"active\":true") && b.contains("\"trackExpiry\":true"), b)
    }

    @Test
    fun `expiry boundaries - expiry day has daysLeft 0 and is not expired, status filter matches the per-lot status`() {
        val s = ib.sku()
        setup(s)
        k.receive(s, 100, "OLD", exp = k.today(-1), at = k.ago(47))
        k.receive(s, 30, "T0", exp = k.today(0))
        k.receive(s, 20, "T7", exp = k.today(7))
        k.receive(s, 50, "T8", exp = k.today(8))
        val all = get("MANAGER", "/api/inventory/lots?skuId=${s.id}").body()
        assertEquals(listOf("OLD", "T0", "T7", "T8"), lotCodes(all)) // FEFO: hạn gần nhất trước
        assertEquals(listOf("EXPIRED", "NEAR", "NEAR", "OK"), statuses(all))
        val days = Regex("\"daysLeft\":(-?\\d+)").findAll(all).map { it.groupValues[1].toLong() }.toList()
        assertEquals(listOf(-1L, 0L, 7L, 8L), days)
        for ((st, expected) in mapOf("EXPIRED" to listOf("OLD"), "NEAR" to listOf("T0", "T7"), "OK" to listOf("T8"), "NO_EXPIRY" to emptyList<String>())) {
            assertEquals(expected, lotCodes(get("MANAGER", "/api/inventory/lots?skuId=${s.id}&status=$st").body()), st)
        }
        assertEquals(listOf("OLD", "T8"), lotCodes(get("MANAGER", "/api/inventory/lots?skuId=${s.id}&status=expired,ok").body()))
        assertEquals(listOf("T0", "T7"), lotCodes(get("MANAGER", "/api/inventory/lots?skuId=${s.id}&from=${k.today(0)}&to=${k.today(7)}").body()))
        assertEquals(listOf("T0"), lotCodes(get("MANAGER", "/api/inventory/lots?skuId=${s.id}&from=${k.today(0)}&to=${k.today(0)}").body()))
    }

    @Test
    fun `a lot without expiry has null expiryDate and daysLeft, status NO_EXPIRY, and sorts after dated lots`() {
        val dated = ib.sku()
        val plain = ib.sku(trackExpiry = false)
        setup(dated)
        setup(plain)
        k.receive(dated, 10, "D1", exp = k.today(40))
        k.receive(plain, 10, "P1", exp = null)
        val p = get("STAFF", "/api/inventory/lots?skuId=${plain.id}").body()
        assertEquals(listOf("NO_EXPIRY"), statuses(p))
        assertTrue(p.contains("\"expiryDate\":null") && p.contains("\"daysLeft\":null"), p)
        val st = stockOf(plain)
        assertTrue(st.contains("\"nearestExpiryDate\":null") && st.contains("\"nearestDaysLeft\":null"), st)
        assertEquals(0L, num(st, "expiredQty"))
        assertEquals(0L, num(st, "nearExpiryQty"))
        assertEquals(10L, num(st, "availableQty"))
        val q = "/api/inventory/lots?status=OK,NEAR,NO_EXPIRY&size=100"
        val pages = jsonLong(get("STAFF", q).body(), "totalPages")
        val mixed = statuses(get("STAFF", "$q&page=${pages - 1}").body()) // trang cuối chứa các lô không hạn (NULLS LAST)
        val firstNull = mixed.indexOf("NO_EXPIRY")
        assertTrue(firstNull >= 0 && mixed.drop(firstNull).all { it == "NO_EXPIRY" }, mixed.toString())
    }

    @Test
    fun `hasStock defaults to true and hasStock=false returns both stocked and empty skus and lots`() {
        val cat = "cat-" + UUID.randomUUID().toString().take(8)
        val stocked = ib.sku()
        val emptied = ib.sku()
        val never = ib.sku()
        for (s in listOf(stocked, emptied, never)) setup(s, category = cat)
        k.receive(stocked, 40, "A")
        k.receive(emptied, 10, "A")
        assertEquals(201, k.issue("MANAGER", k.line(emptied, 10)).statusCode())
        val def = get("STAFF", "/api/inventory/stock?category=$cat").body()
        assertEquals(listOf(stocked.code), codes(def))
        assertEquals(1L, total(def))
        val withEmpty = get("STAFF", "/api/inventory/stock?category=$cat&hasStock=false").body()
        assertEquals(listOf(stocked, emptied, never).map { it.code }.toSet(), codes(withEmpty).toSet())
        assertEquals(3L, total(withEmpty))
        val e = stockOf(emptied)
        assertEquals(0L, num(e, "quantity"))
        assertEquals(0L, num(e, "availableQty"))
        assertEquals(0L, num(e, "lotCount"))
        val n = stockOf(never)
        assertEquals(0L, num(n, "quantity"))
        assertTrue(n.contains("\"nearestExpiryDate\":null"), n)
        // lô: mặc định chỉ lô còn tồn; hasStock=false thêm lô đã hết sạch
        assertEquals(0L, total(get("STAFF", "/api/inventory/lots?skuId=${emptied.id}").body()))
        val l = get("STAFF", "/api/inventory/lots?skuId=${emptied.id}&hasStock=false").body()
        assertEquals(1L, total(l))
        assertEquals(0L, num(l, "quantity"))
    }

    @Test
    fun `belowMin uses the available stock (not the total) and the BA rule available less than or equal to minimum`() {
        val cat = "min-" + UUID.randomUUID().toString().take(8)
        val under = ib.sku(); val expiredHeavy = ib.sku(); val equal = ib.sku(); val above = ib.sku(); val noMin = ib.sku()
        setup(under, cat, 100); setup(expiredHeavy, cat, 100); setup(equal, cat, 100); setup(above, cat, 100); setup(noMin, cat, 0)
        k.receive(under, 80, "A")
        k.receive(expiredHeavy, 60, "OLD", exp = k.today(-1), at = k.ago(47))
        k.receive(expiredHeavy, 90, "NEW") // tổng 150 > 100 nhưng khả dụng 90 <= 100
        k.receive(equal, 100, "A") // đúng bằng mức tối thiểu: vẫn dưới/bằng (U <= M)
        k.receive(above, 101, "A")
        // noMin: minStock = 0 và không có tồn: không cảnh báo dưới mức tối thiểu
        val b = { v: String -> codes(get("STAFF", "/api/inventory/stock?category=$cat&hasStock=false&belowMin=$v").body()).toSet() }
        assertEquals(setOf(under.code, expiredHeavy.code, equal.code), b("true"))
        assertEquals(setOf(above.code, noMin.code), b("false"))
        val eh = stockOf(expiredHeavy)
        assertEquals(150L, num(eh, "quantity"))
        assertEquals(60L, num(eh, "expiredQty"))
        assertEquals(90L, num(eh, "availableQty"))
        assertTrue(eh.contains("\"belowMin\":true"), eh)
        assertTrue(stockOf(above).contains("\"belowMin\":false"))
        assertTrue(stockOf(noMin).contains("\"belowMin\":false"))
        assertEquals(5L, total(get("STAFF", "/api/inventory/stock?category=$cat&hasStock=false").body()))
        assertEquals(4L, total(get("STAFF", "/api/inventory/stock?category=$cat").body()))
    }

    @Test
    fun `an inactive sku that still has stock is listed by default and can be filtered by active`() {
        val cat = "act-" + UUID.randomUUID().toString().take(8)
        val s = ib.sku()
        val t = ib.sku()
        setup(s, cat); setup(t, cat)
        k.receive(s, 25, "A")
        k.receive(t, 25, "A")
        f.admin().use { it.exec("UPDATE skus SET is_active = false WHERE id = ?", s.id) }
        val def = get("STAFF", "/api/inventory/stock?category=$cat").body()
        assertEquals(setOf(s.code, t.code), codes(def).toSet())
        assertTrue(stockOf(s).contains("\"active\":false"))
        assertEquals(listOf(s.code), codes(get("STAFF", "/api/inventory/stock?category=$cat&active=false").body()))
        assertEquals(listOf(t.code), codes(get("STAFF", "/api/inventory/stock?category=$cat&active=true").body()))
        val lots = get("STAFF", "/api/inventory/lots?skuId=${s.id}").body()
        assertEquals(1L, total(lots))
        assertTrue(lots.contains("\"active\":false"), lots)
    }

    @Test
    fun `text search matches code or name, is case-insensitive, and percent and underscore are literal`() {
        val s = ib.sku()
        setup(s)
        k.receive(s, 5, "A")
        assertEquals(listOf(s.code), codes(get("STAFF", "/api/inventory/stock?q=${s.code.lowercase()}").body()))
        assertEquals(listOf(s.code), codes(get("STAFF", "/api/inventory/stock?q=${s.code.drop(2).dropLast(1)}").body()))
        assertEquals(1L, total(get("STAFF", "/api/inventory/stock?q=Nguy%C3%AAn%20li%E1%BB%87u%20${s.code}").body()))
        assertEquals(0L, total(get("STAFF", "/api/inventory/stock?q=%25").body())) // '%' không phải ký tự đại diện
        assertEquals(0L, total(get("STAFF", "/api/inventory/stock?q=IB_").body())) // '_' không khớp một ký tự bất kỳ
    }

    @Test
    fun `movements are the ledger - they sum to the balance, newest first, filter by sku lot document type and date`() {
        val s = ib.sku()
        setup(s)
        val rec = k.receive(s, 100, "A", at = k.ago(3))
        val lot = k.lotId(s, "A")
        val iss = jsonLong(k.issue("MANAGER", k.line(s, 30), at = k.ago(2)).body(), "id")
        val ws = jsonLong(w.waste("MANAGER", w.line(s, 5, lot), at = k.ago(1), reason = "do vo").body(), "id")
        val all = get("STAFF", "/api/inventory/movements?skuId=${s.id}").body()
        assertEquals(3L, total(all))
        assertEquals(listOf(ws, iss, rec), Regex("\"documentId\":(\\d+)").findAll(all).map { it.groupValues[1].toLong() }.toList())
        assertEquals(listOf("WASTE", "ISSUE", "RECEIPT"), Regex("\"docType\":\"([A-Z]+)\"").findAll(all).map { it.groupValues[1] }.toList())
        assertEquals(listOf(-5L, -30L, 100L), Regex("\"qtyDelta\":(-?\\d+)").findAll(all).map { it.groupValues[1].toLong() }.toList())
        assertEquals(65L, k.lotBalance(lot)) // tổng biến động = số dư
        assertEquals(1L, total(get("STAFF", "/api/inventory/movements?documentId=$iss").body()))
        assertEquals(3L, total(get("STAFF", "/api/inventory/movements?lotId=$lot").body()))
        assertEquals(listOf(ws, rec), Regex("\"documentId\":(\\d+)").findAll(get("STAFF", "/api/inventory/movements?skuId=${s.id}&type=waste,receipt").body()).map { it.groupValues[1].toLong() }.toList())
        assertEquals(3L, total(get("STAFF", "/api/inventory/movements?skuId=${s.id}&from=${k.today(-1)}&to=${k.today(0)}").body()))
        assertEquals(0L, total(get("STAFF", "/api/inventory/movements?skuId=${s.id}&from=${k.today(1)}").body()))
        assertTrue(all.contains("\"lotCode\":\"A\"") && all.contains("\"createdBy\":{\"id\":"), all)
    }

    @Test
    fun `invalid parameters are 422 VALIDATION_FAILED naming the field, and movements without a filter are refused`() {
        val cases = mapOf(
            "/api/inventory/stock?size=101" to "size", "/api/inventory/stock?page=-1" to "page", "/api/inventory/stock?hasStock=maybe" to "hasStock",
            "/api/inventory/stock?belowMin=1" to "belowMin", "/api/inventory/stock?active=x" to "active", "/api/inventory/stock?supplierId=0" to "supplierId",
            "/api/inventory/stock?q=" to "q", "/api/inventory/lots?status=FRESH" to "status", "/api/inventory/lots?skuId=abc" to "skuId",
            "/api/inventory/lots?from=2027-13-01" to "from", "/api/inventory/lots?from=2027-01-02&to=2027-01-01" to "from", "/api/inventory/lots?hasStock=no" to "hasStock",
            "/api/inventory/movements" to "filter", "/api/inventory/movements?type=ISSUE" to "filter", "/api/inventory/movements?skuId=0" to "skuId",
            "/api/inventory/movements?lotId=x" to "lotId", "/api/inventory/movements?documentId=-1" to "documentId", "/api/inventory/movements?skuId=1&type=STOCKTAKE" to "type",
            "/api/inventory/movements?from=a" to "from", "/api/inventory/movements?skuId=1&size=0" to "size",
        )
        for ((p, field) in cases) {
            val r = get("STAFF", p)
            assertEquals(422, r.statusCode(), "$p -> ${r.body()}")
            assertEquals("VALIDATION_FAILED", jsonString(r.body(), "code"), p)
            assertTrue(r.body().contains("\"$field\""), "$p -> ${r.body()}")
        }
        val many = get("STAFF", "/api/inventory/stock?size=500&page=-1&hasStock=z&supplierId=y")
        assertEquals(422, many.statusCode())
        for (fld in listOf("size", "page", "hasStock", "supplierId")) assertTrue(many.body().contains("\"$fld\""), many.body())
        assertEquals(200, get("STAFF", "/api/inventory/stock?size=100&page=0").statusCode())
    }

    @Test
    fun `COUNT and the page share one filter and one date - pages add up to totalItems for stock, lots and movements`() {
        val cat = "cnt-" + UUID.randomUUID().toString().take(8)
        val skus = (1..4).map { ib.sku() }
        skus.forEachIndexed { i, s ->
            setup(s, cat, if (i % 2 == 0) 1000 else 0)
            k.receive(s, 100L + i, "A", exp = k.today(5L + i), at = k.ago(4L - i))
            k.receive(s, 10, "B", exp = k.today(60))
        }
        k.issue("MANAGER", k.line(skus[0], 20))
        fun walk(base: String, marker: String): Pair<Long, Int> {
            var seen = 0
            var page = 0
            var reported = -1L
            while (true) {
                val b = get("OWNER", "$base&size=3&page=$page").body()
                reported = total(b)
                val n = count(b, marker)
                seen += n
                if (n == 0) break
                page++
            }
            return Pair(reported, seen)
        }
        for (q in listOf("category=$cat", "category=$cat&belowMin=true", "category=$cat&hasStock=false&active=true", "category=$cat&belowMin=false")) {
            val (rep, seen) = walk("/api/inventory/stock?$q", "belowMin")
            assertEquals(rep, seen.toLong(), q)
        }
        assertEquals(4L, total(get("OWNER", "/api/inventory/stock?category=$cat").body()))
        assertEquals(2L, total(get("OWNER", "/api/inventory/stock?category=$cat&belowMin=true").body()))
        val skuLots = skus.map { it.id }
        for (id in skuLots) {
            for (q in listOf("skuId=$id", "skuId=$id&status=NEAR,OK", "skuId=$id&hasStock=false&from=${k.today(0)}&to=${k.today(70)}")) {
                val (rep, seen) = walk("/api/inventory/lots?$q", "expiryStatus")
                assertEquals(rep, seen.toLong(), q)
            }
        }
        for (id in skuLots) {
            val (rep, seen) = walk("/api/inventory/movements?skuId=$id", "qtyDelta")
            assertEquals(rep, seen.toLong(), "movements $id")
        }
        assertEquals(3L, total(get("OWNER", "/api/inventory/movements?skuId=${skus[0].id}").body())) // 2 nhập + 1 xuất
    }

    @Test
    fun `reading inventory writes nothing`() {
        val s = ib.sku()
        setup(s)
        k.receive(s, 10, "A")
        val before = ib.docs()
        for (p in listOf("/api/inventory/stock", "/api/inventory/lots", "/api/inventory/movements?skuId=${s.id}")) get("OWNER", p)
        assertEquals(before, ib.docs())
    }
}
