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
import java.math.BigDecimal
import java.net.http.HttpResponse
import java.util.UUID
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

/**
 * Gợi ý nhập và cảnh báo `EXPIRY_RISK`, `REORDER` (3.5.2) trên database `si_replen`.
 * Lịch sử được tạo bằng API thật rồi lùi `occurred_at` bằng kết nối quản trị (`session_replication_role = replica`),
 * vì API chỉ cho ghi lùi tối đa 48 giờ.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class ReplenishmentApiIT {
    companion object {
        private const val DB = "si_replen"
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
    private val rv by lazy { ReversalKit(f, ib, k) }
    private val w by lazy { WasteKit(ib, k) }
    private val st by lazy { StocktakeKit(f, ib, k, rv) }

    private fun get(path: String, role: String = "MANAGER"): HttpResponse<String> = f.http.send("GET", path, null, f.token(role))

    private fun ok(path: String, role: String = "MANAGER"): String {
        val r = get(path, role)
        assertEquals(200, r.statusCode(), r.body())
        return r.body()
    }

    private fun detail(s: TestSku): String = ok("/api/replenishment/suggestions/${s.id}")

    private fun raw(body: String, name: String): String =
        Regex("\"$name\":(\"[^\"]*\"|-?[0-9.]+|true|false|null)").find(body)!!.groupValues[1].trim('"')

    private fun num(body: String, name: String): BigDecimal? = raw(body, name).takeIf { it != "null" }?.let { BigDecimal(it) }

    private fun assertNum(expected: String, body: String, name: String) {
        val actual = num(body, name)
        assertTrue(actual != null && actual.compareTo(BigDecimal(expected)) == 0, "$name: cần $expected, nhận $actual trong $body")
    }

    private fun warnings(body: String): List<String> =
        Regex("\"warnings\":\\[([^\\]]*)\\]").find(body)!!.groupValues[1].split(",").map { it.trim('"') }.filter { it.isNotEmpty() }

    private fun dayStatus(body: String, daysAgo: Long): String =
        Regex("\"date\":\"${k.today(-daysAgo)}\",\"consumedQty\":\\d+,\"status\":\"([A-Z_]+)\"").find(body)!!.groupValues[1]

    private fun category() = "rp-" + UUID.randomUUID().toString().take(8)

    private fun sku(cat: String = category(), vararg set: Pair<String, Any>): TestSku {
        val s = ib.sku()
        f.admin().use { c ->
            c.exec("UPDATE skus SET category = ?, lead_time_days = 2, shelf_life_days = 30 WHERE id = ?", cat, s.id)
            set.forEach { (column, value) -> c.exec("UPDATE skus SET $column = ? WHERE id = ?", value, s.id) }
        }
        return s
    }

    /** Đưa phiếu [docId] về 10:00 giờ Việt Nam của ngày cách hôm nay [daysAgo] ngày. */
    private fun shift(docId: Long, daysAgo: Long) = f.admin().use { c ->
        c.createStatement().use { it.execute("SET session_replication_role = replica") }
        val at = "${k.today(-daysAgo)}T10:00:00+07:00"
        c.exec("UPDATE documents SET occurred_at = CAST(? AS timestamptz) WHERE id = ?", at, docId)
        c.exec("UPDATE stock_movements SET occurred_at = CAST(? AS timestamptz) WHERE document_id = ?", at, docId)
    }

    private fun receive(s: TestSku, qty: Long, lot: String, daysAgo: Long = 0, exp: String = k.today(60)): Long =
        k.receive(s, qty, lot, exp = exp).also { if (daysAgo > 0) shift(it, daysAgo) }

    private fun issue(s: TestSku, qty: Long, daysAgo: Long = 0, lot: String? = null): Long {
        val line = if (lot == null) k.line(s, qty) else k.line(s, qty, lot = k.lotId(s, lot), why = "chi dinh lo cho test")
        val r = k.issue("MANAGER", line)
        assertEquals(201, r.statusCode(), r.body())
        return jsonLong(r.body(), "id").also { if (daysAgo > 0) shift(it, daysAgo) }
    }

    /** Đảo phiếu [docId] (hai MANAGER khác nhau); trả id phiếu REVERSAL. */
    private fun reverse(docId: Long): Long {
        val requester = rv.user("MANAGER")
        val approver = rv.user("MANAGER")
        val id = rv.requested(requester.token, docId)
        val r = rv.approve(approver.token, id)
        assertEquals(200, r.statusCode(), r.body())
        return id
    }

    /** Nhập một lô ở ngày [days] rồi xuất [perDay] mỗi ngày từ ngày [days] đến hôm qua; còn dư [spare]. */
    private fun history(s: TestSku, days: Long, perDay: Long = 100, spare: Long = 300) {
        if (days == 0L) return
        receive(s, days * perDay + spare, "H", days)
        for (back in days downTo 1) issue(s, perDay, back)
    }

    private fun viewSum(s: TestSku): Long = f.admin().use {
        it.scalarLong(
            "SELECT coalesce(sum(qty), 0)::bigint FROM v_daily_consumption WHERE sku_id = ? " +
                "AND usage_date BETWEEN CAST(? AS date) AND CAST(? AS date)",
            s.id, k.today(-28), k.today(-1),
        )
    }

    @Test
    fun `valid days 0, 6, 7, 13 and 14 pick the source and confidence`() {
        data class Case(val days: Long, val d: String?, val source: String, val confidence: String)
        for (c in listOf(
            Case(0, null, "NONE", "NONE"), Case(6, null, "NONE", "NONE"), Case(7, "100", "HISTORY", "LOW"),
            Case(13, "100", "HISTORY", "LOW"), Case(14, "100", "HISTORY", "NORMAL"),
        )) {
            val s = sku()
            history(s, c.days)
            val body = detail(s)
            assertNum(c.days.toString(), body, "validDays")
            assertNum((c.days * 100).toString(), body, "consumedQty")
            assertEquals(c.source, raw(body, "usageSource"), "D=${c.days}")
            assertEquals(c.confidence, raw(body, "confidence"), "D=${c.days}")
            if (c.d == null) assertEquals("null", raw(body, "dailyUsage")) else assertNum(c.d, body, "dailyUsage")
        }
    }

    @Test
    fun `BA example 4_5 through the real ledger`() {
        val s = sku(category(), "safety_days" to 2, "review_days" to 7, "order_pack_qty" to 12000L)
        receive(s, 48000, "H", 24)
        for (back in 24L downTo 1) issue(s, 2000, back)
        receive(s, 3000, "A", exp = k.today(0))
        receive(s, 5000, "B", exp = k.today(19))
        val body = detail(s)
        assertNum("24", body, "validDays")
        assertNum("48000", body, "consumedQty")
        assertNum("2000", body, "dailyUsage")
        assertNum("7000", body, "usableQty")
        assertNum("8000", body, "availableQty")
        assertNum("4000", body, "safetyStock")
        assertNum("8000", body, "reorderPoint")
        assertNum("15000", body, "rawOrderQty")
        assertNum("24000", body, "suggestedQty")
        assertNum("57000", body, "maxOrderQty")
        assertNum("3.5", body, "daysOfCover")
        assertEquals("true", raw(body, "needsOrder"))
        assertEquals(listOf("EXPIRY_RISK"), warnings(body))
        assertFalse(body.contains("unitCost"), body)
    }

    @Test
    fun `a mistaken receipt that was reversed does not start the history`() {
        val s = sku()
        history(s, 14)
        val mistake = receive(s, 5000, "WRONG")
        reverse(mistake)
        shift(mistake, 25) // phiếu gốc cũ hơn lần nhập đầu thật, phiếu đảo ở hôm nay
        val body = detail(s)
        assertNum("14", body, "validDays")
        assertEquals("BEFORE_FIRST_RECEIPT", dayStatus(body, 20))
        assertNum("300", body, "availableQty")
    }

    @Test
    fun `a mistaken issue or waste that was reversed changes neither C nor the reconstructed stock`() {
        val s = sku()
        history(s, 14)
        val wrongIssue = issue(s, 250, 3)
        reverse(wrongIssue) // phiếu gốc trong W, phiếu đảo vào hôm nay
        val waste = w.waste("MANAGER", w.line(s, 300, k.lotId(s, "H")))
        assertEquals(201, waste.statusCode(), waste.body())
        val wasteId = jsonLong(waste.body(), "id")
        shift(wasteId, 5)
        reverse(wasteId)
        val body = detail(s)
        assertNum("14", body, "validDays")
        assertNum("1400", body, "consumedQty")
        assertNum("100", body, "dailyUsage")
        assertEquals(1400L, viewSum(s))
        assertEquals("COUNTED", dayStatus(body, 1)) // nếu còn tính phiếu hủy thì cuối ngày này đã cạn
        assertNum("0", body, "negativeHistoryDays")
    }

    @Test
    fun `original before the window with the reversal inside it also leaves the opening stock`() {
        val s = sku()
        val real = receive(s, 500, "A")
        val mistake = receive(s, 1000, "B")
        val reversal = reverse(mistake)
        val out = issue(s, 500, lot = "A")
        shift(real, 40)
        shift(mistake, 35)
        shift(reversal, 10)
        shift(out, 20)
        val body = detail(s)
        assertEquals("COUNTED", dayStatus(body, 25))
        assertEquals("NO_STOCK", dayStatus(body, 19)) // chỉ bỏ phiếu đảo trong W thì còn 1000 của phiếu nhập nhầm
        assertEquals("NO_STOCK", dayStatus(body, 1))
        assertNum("9", body, "validDays") // 8 ngày có hàng không xuất + ngày cạn (d_tạm = 0)
        assertNum("500", body, "consumedQty")
        assertNum("0", body, "negativeHistoryDays")
    }

    @Test
    fun `receipt inside the window reversed today, days without stock differ from days without usage`() {
        val s = sku()
        val real = receive(s, 100, "A")
        val mistake = receive(s, 900, "B")
        reverse(mistake)
        val out = issue(s, 100, lot = "A")
        shift(real, 10)
        shift(mistake, 9)
        shift(out, 5)
        val body = detail(s)
        assertEquals("COUNTED", dayStatus(body, 8)) // có hàng, không tiêu thụ
        assertEquals("NO_STOCK", dayStatus(body, 3))
        assertNum("6", body, "validDays")
    }

    @Test
    fun `negative reconstructed stock is zero when evaluated, the running total is not reset`() {
        val s = sku()
        val inbound = receive(s, 100, "A")
        val first = issue(s, 40)
        val second = issue(s, 60)
        shift(inbound, 5)
        shift(first, 8) // xuất trước khi nhập trong lịch sử
        shift(second, 3)
        val body = detail(s)
        assertNum("4", body, "negativeHistoryDays") // ngày -8..-5 (ngày -5 còn âm ở đầu ngày)
        assertTrue("NEGATIVE_HISTORY" in warnings(body), body)
        assertEquals("NO_STOCK", dayStatus(body, 2)) // nếu reset về 0 ở mốc âm thì còn 40
        assertNum("0", body, "availableQty")
    }

    @Test
    fun `usable quantity differs from availableQty and manual usage is labelled`() {
        val s = sku(category(), "manual_daily_usage" to BigDecimal("100"))
        receive(s, 5000, "A", exp = k.today(1))
        val body = detail(s)
        assertNum("5000", body, "availableQty")
        assertNum("200", body, "usableQty")
        assertNum("4800", body, "wasteRiskQty")
        assertEquals("MANUAL", raw(body, "usageSource"))
        assertTrue(warnings(body).containsAll(listOf("MANUAL_USAGE", "EXPIRY_RISK")), body)
    }

    @Test
    fun `stocktake shortage is reported beside usage, not added to it`() {
        val s = sku()
        history(s, 14, spare = 1000)
        val creator = rv.user("MANAGER")
        val approver = rv.user("MANAGER")
        val id = st.created(creator.token, s)
        st.counted(creator.token, id, s, k.lotId(s, "H"), 650, note = "hao hut khi kiem ke") // lệch > 10% phải có ghi chú
        assertEquals(200, st.approve(approver.token, id).statusCode())
        shift(id, 2)
        val body = detail(s)
        assertNum("350", body, "shortageQty")
        assertNum("1400", body, "consumedQty")
        assertNum("0.2", body, "shortageRatio")
    }

    @Test
    fun `open expected orders count into the inventory position`() {
        val s = sku(category(), "manual_daily_usage" to BigDecimal("10"))
        f.admin().use {
            it.exec(
                "INSERT INTO expected_orders(sku_id, ordered_qty, received_qty, expected_date, created_by) " +
                    "VALUES (?, 500, 100, CAST(? AS date), (SELECT min(id) FROM app_users))",
                s.id, k.today(-1),
            )
        }
        f.token("MANAGER")
        val body = detail(s)
        assertNum("400", body, "onOrderQty")
        assertNum("400", body, "inventoryPosition")
        assertTrue("ORDER_OVERDUE" in warnings(body), body)
    }

    @Test
    fun `roles, errors, filters and stable paging, and reading writes nothing`() {
        val cat = category()
        val a = sku(cat, "min_stock" to 10L)
        val b = sku(cat)
        val off = sku(cat)
        f.admin().use { it.exec("UPDATE skus SET is_active = false WHERE id = ?", off.id) }
        for (role in listOf("OWNER", "MANAGER", "STAFF")) f.token(role)
        val count = { t: String -> f.admin().use { it.scalarLong("SELECT count(*) FROM $t") } }
        val tables = listOf("documents", "stock_movements", "audit_log", "idempotency_keys")
        val before = tables.map(count)
        val base = "/api/replenishment/suggestions"
        assertEquals(200, get("$base?category=$cat", "OWNER").statusCode())
        assertEquals(403, get("$base?category=$cat", "STAFF").statusCode())
        assertEquals(403, get("$base/${a.id}", "STAFF").statusCode())
        assertEquals(401, f.http.send("GET", base, null, null).statusCode())
        val all = ok("$base?category=$cat")
        assertEquals(2L, jsonLong(all, "totalItems"))
        val first = ok("$base?category=$cat&size=1&page=0")
        val second = ok("$base?category=$cat&size=1&page=1")
        assertTrue(first.contains("\"code\":\"${a.code}\""), first) // cần đặt xếp trước
        assertTrue(second.contains("\"code\":\"${b.code}\""), second)
        assertEquals(1L, jsonLong(ok("$base?category=$cat&needsOrder=true"), "totalItems"))
        assertEquals(1L, jsonLong(ok("$base?q=${b.code.lowercase()}"), "totalItems"))
        val missing = get("$base/999999999")
        assertEquals(404, missing.statusCode())
        assertTrue(missing.body().contains("NOT_FOUND") && missing.body().contains("requestId"), missing.body())
        val inactive = get("$base/${off.id}")
        assertEquals(422, inactive.statusCode())
        assertTrue(inactive.body().contains("SKU_INACTIVE"), inactive.body())
        assertEquals(422, get("$base?size=0").statusCode())
        assertEquals(before, tables.map(count))
    }

    @Test
    fun `EXPIRY_RISK and REORDER alerts, no second shortage alert, REORDER hidden from STAFF`() {
        val cat = category()
        val manual = BigDecimal("100")
        val risk = sku(cat, "manual_daily_usage" to manual, "expiry_warn_days" to 2)
        receive(risk, 5000, "R", exp = k.today(20))
        val reorder = sku(cat, "manual_daily_usage" to manual)
        receive(reorder, 100, "O")
        val low = sku(cat, "manual_daily_usage" to manual, "min_stock" to 500L)
        receive(low, 100, "L")
        fun alerts(role: String, query: String = ""): List<Pair<String, Long>> =
            ok("/api/alerts?category=$cat&size=100$query", role).split("{\"type\":").drop(1).map { item ->
                item.substringAfter('"').substringBefore('"') to Regex("\"sku\":\\{\"id\":(\\d+)").find(item)!!.groupValues[1].toLong()
            }
        val expected = listOf("LOW_STOCK" to low.id, "EXPIRY_RISK" to risk.id, "REORDER" to reorder.id)
        assertEquals(expected, alerts("MANAGER"))
        assertEquals(expected.take(2), alerts("STAFF"))
        assertEquals(emptyList(), alerts("STAFF", "&type=REORDER"))
        val pages = (0..2).flatMap { p -> ok("/api/alerts?category=$cat&size=1&page=$p").split("{\"type\":").drop(1).map { it.substringAfter('"').substringBefore('"') } }
        assertEquals(expected.map { it.first }, pages)
        assertNum("2900", ok("/api/alerts?category=$cat&type=EXPIRY_RISK"), "wasteRiskQty")
        f.admin().use { it.exec("UPDATE skus SET is_active = false WHERE category = ?", cat) }
        assertEquals(listOf("EXPIRY_RISK" to risk.id), alerts("MANAGER")) // QĐ8: SKU vô hiệu chỉ còn cảnh báo hạn
    }

    @Test
    fun `200 SKUs with 10 lots each are listed within three seconds`() {
        val cat = category()
        f.admin().use { c ->
            c.createStatement().use { s ->
                s.execute("SET session_replication_role = replica")
                s.execute(
                    "INSERT INTO skus(code, name, category, base_unit, track_expiry) " +
                        "SELECT '$cat-' || g, 'perf ' || g, '$cat', 'ml', true FROM generate_series(1, 200) g",
                )
                s.execute(
                    "INSERT INTO lots(sku_id, lot_code, expiry_date) SELECT s.id, 'P' || g, current_date + 90 " +
                        "FROM skus s CROSS JOIN generate_series(1, 10) g WHERE s.category = '$cat'",
                )
                s.execute(
                    "INSERT INTO stock_balances(location_id, lot_id, sku_id, quantity) SELECT (SELECT id FROM locations WHERE code = 'MAIN'), l.id, l.sku_id, 1 " +
                        "FROM lots l JOIN skus s ON s.id = l.sku_id WHERE s.category = '$cat'",
                )
            }
        }
        try {
            ok("/api/replenishment/suggestions?category=$cat") // làm nóng
            val started = System.nanoTime()
            val body = ok("/api/replenishment/suggestions?category=$cat")
            val millis = (System.nanoTime() - started) / 1_000_000
            assertEquals(200L, jsonLong(body, "totalItems"))
            assertTrue(millis < 3000, "mất $millis ms")
        } finally {
            f.admin().use { c ->
                c.createStatement().use { s ->
                    s.execute("SET session_replication_role = replica")
                    s.execute("UPDATE stock_balances SET quantity = 0 WHERE sku_id IN (SELECT id FROM skus WHERE category = '$cat')")
                }
            }
        }
    }
}
