package com.smartinventory.inventory

import com.smartinventory.support.ApiFixture
import com.smartinventory.support.SharedCluster
import com.smartinventory.support.TestHttp
import com.smartinventory.support.TestSecrets
import com.smartinventory.support.appProperties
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
import java.util.UUID
import kotlin.test.assertContains
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

/**
 * Kiểm kê nền tảng và ghi số đếm (3.4.2): tạo đợt, phạm vi, quy tắc ghi chú, đếm lại, lịch sử, replay, lô ngoài phạm vi, tra cứu,
 * hủy, và việc KHÔNG đụng sổ cái hay số dư (database `si_stk`).
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class StocktakeApiIT {
    companion object {
        private const val DB = "si_stk"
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
    private val st by lazy { StocktakeKit(f, ib, k, rv) }

    private fun code(r: HttpResponse<String>) = jsonString(r.body(), "code")

    /** SKU mới có tồn theo từng (mã lô, số lượng). */
    private fun stocked(vararg lots: Pair<String, Long>): TestSku {
        val s = ib.sku()
        lots.forEach { k.receive(s, it.second, it.first) }
        return s
    }

    private fun summary(body: String, name: String) = jsonLong(st.section(body, "summary"), name)

    @Test
    fun `create snapshots every stocked lot of every selected SKU including expired lots, and touches neither ledger nor balances`() {
        val s1 = ib.sku()
        k.receive(s1, 100, "A")
        k.receive(s1, 50, "B")
        k.receive(s1, 20, "E", exp = k.today(-1), at = k.ago(40))
        k.receive(s1, 10, "Z", exp = k.today(10))
        assertEquals(201, k.issue("STAFF", k.line(s1, 10)).statusCode(), "FEFO rút hết lô Z")
        val s2 = stocked("A" to 30L)
        val before = st.ledger()

        val r = st.create(f.token("MANAGER"), listOf(s2.id, s1.id))
        assertEquals(201, r.statusCode(), r.body())
        val id = jsonLong(r.body(), "id")
        assertEquals("/api/stocktakes/$id", r.headers().firstValue("Location").orElse(""))
        assertEquals("DRAFT", jsonString(r.body(), "status"))
        assertEquals(4L, st.lineCount(id), "A, B, E (hết hạn nhưng còn tồn) và lô của SKU 2; lô Z đã hết tồn thì không có")
        assertEquals(4L, st.uncounted(id), "chưa đếm: counted_qty null, không phải 0")
        f.admin().use {
            assertEquals(0L, it.scalarLong("SELECT count(*) FROM stocktake_lines l JOIN lots t ON t.id = l.lot_id WHERE l.document_id = ? AND t.lot_code = 'Z'", id))
            assertEquals(1L, it.scalarLong("SELECT count(*) FROM stocktake_lines l JOIN lots t ON t.id = l.lot_id WHERE l.document_id = ? AND t.lot_code = 'E'", id))
            assertEquals(0L, it.scalarLong("SELECT count(*) FROM stocktake_lines WHERE document_id = ? AND (system_qty IS NOT NULL OR counted_at IS NOT NULL OR counted_by IS NOT NULL)", id))
            assertEquals("kiem ke dinh ky", it.scalarString("SELECT reason FROM documents WHERE id = ?", id))
        }
        assertEquals(4L, summary(r.body(), "lines"))
        assertEquals(4L, summary(r.body(), "uncounted"))
        assertEquals(0L, summary(r.body(), "counted"))
        assertContains(r.body(), "\"unlistedTotal\":0")
        assertEquals(1L, f.audits(StocktakeAudit.CREATE, "document", id))
        assertEquals(1L, f.admin().use { it.scalarLong("SELECT count(*) FROM idempotency_keys WHERE document_id = ?", id) })
        assertEquals(before, st.ledger(), "tạo đợt không đổi sổ cái hay số dư")
        assertContains(f.http.send("GET", "/api/documents?type=STOCKTAKE", null, f.token("STAFF")).body(), "\"id\":$id")
        assertEquals(200, f.http.send("GET", "/api/documents/$id", null, f.token("STAFF")).statusCode())
    }

    @Test
    fun `an invalid scope rejects the whole request - nothing is silently dropped or created`() {
        val good = stocked("A" to 10L)
        val empty = ib.sku()
        val drained = stocked("A" to 5L)
        assertEquals(201, k.issue("STAFF", k.line(drained, 5)).statusCode())
        val docs = ib.docs()

        val r = st.create(f.token("MANAGER"), listOf(good.id, empty.id, drained.id))
        assertEquals(422, r.statusCode(), r.body())
        assertEquals("EMPTY_SCOPE", code(r))
        assertContains(r.body(), "\"skuIds\":[${empty.id},${drained.id}]")
        assertEquals(docs, ib.docs(), "không tạo đợt nào")

        val unknown = st.create(f.token("MANAGER"), listOf(good.id, 999_999_999L))
        assertEquals(422, unknown.statusCode())
        assertEquals("VALIDATION_FAILED", code(unknown))
        assertContains(unknown.body(), "skuIds[1]")

        for (bad in listOf(emptyList<Long?>(), null, listOf(good.id, good.id), listOf(good.id, null), (1L..201L).toList())) {
            val x = st.create(f.token("MANAGER"), bad)
            assertEquals(422, x.statusCode(), "$bad: ${x.body()}")
            assertEquals("VALIDATION_FAILED", code(x))
        }
        assertEquals(422, st.create(f.token("MANAGER"), listOf(good.id), reason = null).statusCode())
        assertEquals(422, st.create(f.token("MANAGER"), listOf(good.id), reason = "ab").statusCode())
        assertEquals(docs, ib.docs())
        assertEquals(201, st.create(f.token("MANAGER"), listOf(good.id)).statusCode(), "phạm vi hợp lệ vẫn tạo được sau các lần bị từ chối")
    }

    @Test
    fun `scope of exactly 2000 lines is created in full and 2001 is refused, never truncated`() {
        val s = ib.sku()
        st.bulkLots(s.id, 2000, "BULK")
        try {
            val r = st.create(f.token("MANAGER"), listOf(s.id))
            assertEquals(201, r.statusCode(), r.body().take(300))
            val id = jsonLong(r.body(), "id")
            assertEquals(2000L, st.lineCount(id))
            assertEquals(2000L, summary(r.body(), "lines"))
            assertEquals(50, Regex("\"countedBy\"").findAll(r.body()).count(), "trang đầu mặc định 50 dòng")
            assertEquals(200, rv.cancel(f.token("MANAGER"), id).statusCode())

            st.bulkLots(s.id, 1, "BULKX")
            val docs = ib.docs()
            val over = st.create(f.token("MANAGER"), listOf(s.id))
            assertEquals(422, over.statusCode(), over.body().take(300))
            assertEquals("VALIDATION_FAILED", code(over))
            assertContains(over.body(), "2001")
            assertEquals(docs, ib.docs(), "không tạo đợt nào khi vượt 2000 dòng")
        } finally {
            st.zeroBulk(s.id)
        }
        assertEquals(emptyList<String>(), f.admin().use { LedgerInvariants.violations(it) })
    }

    @Test
    fun `unlisted lots are capped at 100 with the true total reported`() {
        val s = stocked("A" to 10L)
        val id = st.created(f.token("MANAGER"), s)
        st.bulkLots(s.id, 101, "BULK")
        try {
            val r = st.view(f.token("MANAGER"), id)
            assertEquals(200, r.statusCode(), r.body().take(300))
            assertContains(r.body(), "\"unlistedTotal\":101")
            assertContains(r.body(), "\"unlistedLimit\":100")
            assertEquals(100, Regex("\"currentQty\":1[,}]").findAll(r.body()).count(), "đúng 100 lô chưa có dòng được liệt kê")
        } finally {
            st.zeroBulk(s.id)
        }
        assertEquals(200, rv.cancel(f.token("MANAGER"), id).statusCode())
    }

    @Test
    fun `a SKU can sit in only one open stocktake, cancelling frees it`() {
        val a = stocked("A" to 10L)
        val b = stocked("A" to 10L)
        val first = st.created(f.token("MANAGER"), a)
        val docs = ib.docs()
        val r = st.create(f.token("OWNER"), listOf(b.id, a.id))
        assertEquals(409, r.statusCode(), r.body())
        assertEquals("STOCKTAKE_SKU_BUSY", code(r))
        assertContains(r.body(), "\"skuIds\":[${a.id}]")
        assertContains(r.body(), "\"stocktakeIds\":[$first]")
        assertEquals(docs, ib.docs(), "SKU b không bị kéo vào đợt nào")
        assertEquals(200, rv.cancel(f.token("MANAGER"), first).statusCode())
        assertEquals(201, st.create(f.token("OWNER"), listOf(b.id, a.id)).statusCode())
    }

    @Test
    fun `only OWNER and MANAGER create a stocktake, every signed-in role can count and read`() {
        val s = stocked("A" to 100L)
        val staff = st.create(f.token("STAFF"), listOf(s.id))
        assertEquals(403, staff.statusCode())
        assertEquals("FORBIDDEN", code(staff))
        assertEquals(401, f.http.send("POST", "/api/stocktakes", "{}", null).statusCode())
        assertEquals(401, f.http.send("GET", "/api/stocktakes/1", null, null).statusCode())
        val id = st.created(f.token("OWNER"), s)
        val lot = k.lotId(s, "A")
        assertEquals(201, st.count(f.token("STAFF"), id, lot, 100, s.baseUnit).statusCode(), "STAFF được đếm")
        assertEquals(201, st.count(f.token("MANAGER"), id, lot, 100, s.baseUnit).statusCode())
        assertEquals(201, st.count(f.token("OWNER"), id, lot, 100, s.baseUnit).statusCode())
        for (role in listOf("STAFF", "MANAGER", "OWNER")) {
            val v = st.view(f.token(role), id)
            assertEquals(200, v.statusCode(), role)
            assertContains(v.body(), "\"systemQty\":100", message = "STAFF cũng thấy tồn hệ thống: không đếm mù")
            assertEquals(200, st.history(f.token(role), id).statusCode())
        }
        assertEquals(401, f.http.send("POST", "/api/stocktakes/$id/counts", "{}", null).statusCode())
    }

    @Test
    fun `counting converts units exactly, accepts zero with a note, snapshots the system quantity and never touches the ledger`() {
        val s = stocked("A" to 24000L, "B" to 50L)
        val id = st.created(f.token("MANAGER"), s)
        val a = k.lotId(s, "A")
        val b = k.lotId(s, "B")
        val before = st.ledger()

        val box = st.count(f.token("STAFF"), id, a, 2, s.box)
        assertEquals(201, box.statusCode(), box.body())
        assertEquals(24000L, jsonLong(box.body(), "countedQty"))
        assertEquals(24000L, jsonLong(box.body(), "systemQty"))
        assertContains(box.body(), "\"variance\":0")
        assertContains(box.body(), "\"superseded\":false")
        assertContains(box.body(), "\"source\":\"COUNT\"")
        assertEquals(24000L, st.countOf(id, a))
        f.admin().use {
            assertEquals(24000L, it.scalarLong("SELECT system_qty FROM stocktake_lines WHERE document_id = ? AND lot_id = ?", id, a))
            assertEquals(1L, it.scalarLong("SELECT count(*) FROM stocktake_lines WHERE document_id = ? AND counted_by IS NOT NULL AND counted_at IS NOT NULL", id))
        }

        val frac = st.count(f.token("STAFF"), id, a, java.math.BigDecimal("0.0001"), s.box)
        assertEquals(422, frac.statusCode(), "1.2 ml không phải số nguyên đơn vị gốc: không làm tròn")
        assertContains(frac.body(), "enteredQty")

        val noNote = st.count(f.token("STAFF"), id, b, 0, s.baseUnit)
        assertEquals(422, noNote.statusCode(), noNote.body())
        assertEquals("NOTE_REQUIRED", code(noNote))
        assertContains(noNote.body(), "\"systemQty\":50")
        assertEquals(null, st.countOf(id, b), "bị từ chối thì dòng vẫn chưa đếm")
        val zero = st.count(f.token("STAFF"), id, b, 0, s.baseUnit, note = "het lo, khong con chai nao")
        assertEquals(201, zero.statusCode(), zero.body())
        assertEquals(0L, st.countOf(id, b), "đếm 0 là số đếm thật, khác chưa đếm")
        assertContains(zero.body(), "\"variance\":-50")
        assertContains(zero.body(), "\"variancePercent\":-100.00")
        assertEquals(0L, st.uncounted(id))
        assertEquals(before, st.ledger(), "đếm không đổi sổ cái hay số dư")
        assertEquals(2L, f.audits(StocktakeAudit.COUNT, "document", id))
        assertContains(f.auditDetail(StocktakeAudit.COUNT, "document", id), "het lo, khong con chai nao")
    }

    @Test
    fun `note is required above 10 percent but not at exactly 10 percent, whole-lot and from-zero counts always need one`() {
        val s = ib.sku()
        for (c in listOf("L1", "L2", "L3", "L4", "L5")) k.receive(s, 1000, c)
        k.receive(s, 10, "Z", exp = k.today(5))
        val id = st.created(f.token("MANAGER"), s)
        assertEquals(201, k.issue("STAFF", k.line(s, 10)).statusCode(), "FEFO rút hết lô Z sau khi đã có dòng: tồn hệ thống của Z thành 0")
        val staff = f.token("STAFF")
        fun lot(c: String) = k.lotId(s, c)

        assertEquals(201, st.count(staff, id, lot("L1"), 900, s.baseUnit).statusCode(), "lệch đúng -10%: không cần ghi chú")
        assertEquals(201, st.count(staff, id, lot("L3"), 1100, s.baseUnit).statusCode(), "lệch đúng +10%: không cần ghi chú")
        val under = st.count(staff, id, lot("L2"), 899, s.baseUnit)
        assertEquals(422, under.statusCode(), under.body())
        assertEquals("NOTE_REQUIRED", code(under))
        val over = st.count(staff, id, lot("L4"), 1101, s.baseUnit)
        assertEquals(422, over.statusCode())
        assertEquals("NOTE_REQUIRED", code(over))
        assertEquals(null, st.countOf(id, lot("L2")))
        assertEquals(201, st.count(staff, id, lot("L2"), 899, s.baseUnit, note = "roi vai chai").statusCode())
        assertEquals(201, st.count(staff, id, lot("L4"), 1101, s.baseUnit, note = "tinh nham").statusCode())
        assertEquals("NOTE_REQUIRED", code(st.count(staff, id, lot("L5"), 0, s.baseUnit)), "cả lô")
        assertEquals(201, st.count(staff, id, lot("L5"), 1000, s.baseUnit).statusCode(), "không lệch thì không cần")

        assertEquals("NOTE_REQUIRED", code(st.count(staff, id, lot("Z"), 3, s.baseUnit)), "tồn hệ thống 0 mà đếm > 0")
        val z = st.count(staff, id, lot("Z"), 3, s.baseUnit, note = "tim thay 3 chai")
        assertEquals(201, z.statusCode(), z.body())
        assertContains(z.body(), "\"systemQty\":0")
        assertContains(z.body(), "\"variancePercent\":null")
        val zeroZero = st.count(staff, id, lot("Z"), 0, s.baseUnit)
        assertEquals(201, zeroZero.statusCode(), "tồn 0, đếm 0: không lệch, không cần ghi chú")
        assertEquals(1L, f.audits(StocktakeAudit.CREATE, "document", id))
    }

    @Test
    fun `recount overwrites the current count, keeps every earlier count in the history, and a recount without note does not inherit the old note`() {
        val s = stocked("A" to 100L, "B" to 10L)
        val id = st.created(f.token("MANAGER"), s)
        val lot = k.lotId(s, "A")
        val other = k.lotId(s, "B")
        val staff = rv.user("STAFF")
        val mgr = rv.user("MANAGER")
        val before = st.ledger()

        val h1 = st.counted(staff.token, id, s, lot, 95, note = "dem tay lan 1")
        val h2 = st.counted(mgr.token, id, s, lot, 100)
        assertEquals(100L, st.countOf(id, lot))
        f.admin().use {
            assertEquals(mgr.id, it.scalarLong("SELECT counted_by FROM stocktake_lines WHERE document_id = ? AND lot_id = ?", id, lot))
            assertEquals("dem tay lan 1", it.scalarString("SELECT note FROM stocktake_lines WHERE document_id = ? AND lot_id = ?", id, lot), "cột ghi chú của DB còn ghi chú cũ")
        }
        val v = st.view(f.token("STAFF"), id, "?skuId=${s.id}")
        assertFalse(v.body().contains("dem tay lan 1"), "API không gán ghi chú cũ cho lần đếm mới")
        assertContains(v.body(), "\"countCount\":2")

        val h = st.history(f.token("STAFF"), id)
        assertEquals(200, h.statusCode(), h.body())
        assertEquals(2L, jsonLong(h.body(), "totalItems"))
        assertTrue(h.body().indexOf("\"id\":$h2") < h.body().indexOf("\"id\":$h1"), "mới nhất trước")
        assertContains(h.body(), "dem tay lan 1")
        assertEquals(1, Regex("\"superseded\":true").findAll(h.body()).count())
        assertEquals(1, Regex("\"superseded\":false").findAll(h.body()).count())

        val page = st.history(f.token("STAFF"), id, "?size=1&page=1")
        assertEquals(200, page.statusCode())
        assertEquals(2L, jsonLong(page.body(), "totalPages"))
        assertContains(page.body(), "\"countedQty\":95")
        assertFalse(page.body().contains("\"countedQty\":100"))
        assertEquals(0L, jsonLong(st.history(f.token("STAFF"), id, "?lotId=$other").body(), "totalItems"))
        assertEquals(2L, jsonLong(st.history(f.token("STAFF"), id, "?lotId=$lot").body(), "totalItems"))
        assertEquals(422, st.history(f.token("STAFF"), id, "?page=-1&size=0&lotId=x").statusCode())

        assertEquals(2L, f.audits(StocktakeAudit.COUNT, "document", id))
        assertContains(f.auditDetail(StocktakeAudit.COUNT, "document", id), "\"previousQty\": 95")
        assertEquals(2L, st.historyRows(id))
        assertEquals(before, st.ledger())
    }

    @Test
    fun `replaying an old count returns that count's snapshot and never changes the current count, even after a newer count or a cancel`() {
        val s = stocked("A" to 100L, "B" to 100L)
        val id = st.created(f.token("MANAGER"), s)
        val a = k.lotId(s, "A")
        val b = k.lotId(s, "B")
        val staff = rv.user("STAFF")
        val mgr = rv.user("MANAGER")
        val r1 = UUID.randomUUID()
        val r2 = UUID.randomUUID()
        val first = st.count(staff.token, id, a, 90, s.baseUnit, r1, "lan dau")
        assertEquals(201, first.statusCode(), first.body())
        assertEquals(201, st.count(mgr.token, id, a, 120, s.baseUnit, r2, "lan hai tang them").statusCode())

        val replay = st.count(staff.token, id, a, 90, s.baseUnit, r1, "ghi chu khac")
        assertEquals(200, replay.statusCode(), replay.body())
        assertEquals("true", replay.headers().firstValue("Idempotent-Replayed").orElse(""))
        assertEquals(jsonLong(first.body(), "id"), jsonLong(replay.body(), "id"))
        assertEquals(90L, jsonLong(replay.body(), "countedQty"), "bản chụp của lần đếm gốc, không phải số đếm hiện tại 120")
        assertContains(replay.body(), "\"superseded\":true")
        assertContains(replay.body(), "lan dau")
        assertFalse(replay.body().contains("ghi chu khac"), "ghi chú không thuộc nội dung idempotency: giữ ghi chú gốc")
        assertEquals(120L, st.countOf(id, a))
        assertEquals(2L, st.historyRows(id))
        assertEquals(2L, f.audits(StocktakeAudit.COUNT, "document", id))

        for ((who, lot, qty) in listOf(Triple(staff.token, a, 91), Triple(staff.token, b, 90), Triple(mgr.token, a, 90))) {
            val x = st.count(who, id, lot, qty, s.baseUnit, r1)
            assertEquals(409, x.statusCode(), x.body())
            assertEquals("IDEMPOTENCY_CONFLICT", code(x))
        }
        assertEquals(120L, st.countOf(id, a))
        assertEquals(2L, st.historyRows(id))

        assertEquals(200, rv.cancel(f.token("MANAGER"), id).statusCode())
        for ((who, rid, qty) in listOf(Triple(staff.token, r1, 90), Triple(mgr.token, r2, 120))) {
            val x = st.count(who, id, a, qty, s.baseUnit, rid, if (qty == 90) "lan dau" else "lan hai tang them")
            assertEquals(200, x.statusCode(), "replay sau khi hủy vẫn trả bản chụp: ${x.body()}")
            assertEquals("true", x.headers().firstValue("Idempotent-Replayed").orElse(""))
        }
        val late = st.count(staff.token, id, a, 100, s.baseUnit)
        assertEquals(409, late.statusCode(), late.body())
        assertEquals("STATE_CONFLICT", code(late))
        assertEquals(2L, st.historyRows(id))
        assertEquals(200, st.history(f.token("STAFF"), id).statusCode(), "lịch sử của đợt đã hủy vẫn xem được")
    }

    @Test
    fun `counting is limited to lots of SKUs in scope - a new lot of a scoped SKU is allowed and a lot of another SKU is refused`() {
        val s = stocked("A" to 100L)
        val other = stocked("A" to 10L)
        val id = st.created(f.token("MANAGER"), s)
        val staff = f.token("STAFF")
        val foreign = st.count(staff, id, k.lotId(other, "A"), 10, other.baseUnit)
        assertEquals(422, foreign.statusCode(), foreign.body())
        assertEquals("LOT_NOT_IN_SCOPE", code(foreign))
        assertEquals(1L, st.lineCount(id), "không thêm dòng cho SKU ngoài phạm vi")
        assertEquals(0L, st.historyRows(id))

        assertEquals(422, st.count(staff, id, 999_999_999L, 1, s.baseUnit).statusCode())
        assertContains(st.count(staff, id, k.lotId(s, "A"), 1, other.baseUnit).body(), "unitId")
        assertEquals(404, st.count(staff, 99_999_999L, k.lotId(s, "A"), 1, s.baseUnit).statusCode())
        val receiptId = k.receive(ib.sku(), 1, "A")
        assertEquals(404, st.count(staff, receiptId, k.lotId(s, "A"), 1, s.baseUnit).statusCode(), "không phải phiếu kiểm kê")
        assertEquals(404, st.view(staff, receiptId).statusCode())
        assertEquals(404, st.history(staff, receiptId).statusCode())

        k.receive(s, 40, "N")
        val v = st.view(staff, id)
        assertContains(v.body(), "\"unlistedTotal\":1")
        assertEquals(1, Regex("\"code\":\"N\"").findAll(v.body()).count(), "lô N nằm trong unlistedLots")
        val n = k.lotId(s, "N")
        assertEquals(201, st.count(staff, id, n, 40, s.baseUnit).statusCode(), "lô mới của SKU trong phạm vi được đếm")
        assertEquals(2L, st.lineCount(id))
        assertContains(st.view(staff, id).body(), "\"unlistedTotal\":0")
    }

    @Test
    fun `view filters, pagination, summary and validation`() {
        val s1 = stocked("A" to 100L, "B" to 100L)
        val s2 = stocked("A" to 100L)
        val id = st.created(f.token("MANAGER"), s1, s2)
        val staff = f.token("STAFF")
        st.counted(staff, id, s1, k.lotId(s1, "A"), 100)
        st.counted(staff, id, s1, k.lotId(s1, "B"), 95, note = "hao hut khi pha")
        val v = st.view(staff, id)
        assertEquals(3L, summary(v.body(), "lines"))
        assertEquals(2L, summary(v.body(), "counted"))
        assertEquals(1L, summary(v.body(), "uncounted"))
        assertEquals(1L, summary(v.body(), "withVariance"))
        assertContains(v.body(), "\"variance\":-5")
        assertContains(v.body(), "\"variancePercent\":-5.00")
        assertContains(v.body(), "hao hut khi pha")

        fun total(q: String) = jsonLong(st.view(staff, id, q).body(), "totalItems")
        assertEquals(3L, total(""))
        assertEquals(2L, total("?counted=true"))
        assertEquals(1L, total("?counted=false"))
        assertEquals(1L, total("?hasVariance=true"))
        assertEquals(1L, total("?hasVariance=false"))
        assertEquals(2L, total("?skuId=${s1.id}"))
        assertEquals(1L, total("?skuId=${s2.id}&counted=false"))
        assertEquals(0L, total("?skuId=${s2.id}&counted=true"))
        val p = st.view(staff, id, "?size=2&page=1")
        assertEquals(3L, jsonLong(p.body(), "totalItems"))
        assertEquals(1, Regex("\"countCount\"").findAll(p.body()).count(), "trang 2 chỉ còn 1 dòng")
        val bad = st.view(staff, id, "?counted=maybe&hasVariance=1&skuId=abc&page=-1&size=101")
        assertEquals(422, bad.statusCode(), bad.body())
        for (field in listOf("counted", "hasVariance", "skuId", "page", "size")) assertContains(bad.body(), "\"$field\"")
        assertEquals(404, st.view(staff, 99_999_999L).statusCode())
    }

    @Test
    fun `cancelling a counted stocktake keeps its data, frees the SKUs, is restricted to the creator or a manager, and the ledger invariants still hold`() {
        val s = stocked("A" to 100L)
        val creator = rv.user("MANAGER")
        val id = jsonLong(st.create(creator.token, listOf(s.id)).body(), "id")
        val lot = k.lotId(s, "A")
        st.counted(f.token("STAFF"), id, s, lot, 80, note = "kiem lai sau")
        val before = st.ledger()

        assertEquals(403, rv.cancel(f.token("STAFF"), id).statusCode(), "STAFF không phải người tạo")
        val c = rv.cancel(creator.token, id, "tao nham pham vi")
        assertEquals(200, c.statusCode(), c.body())
        assertEquals("CANCELLED", st.status(id))
        assertEquals(1L, f.audits("CANCEL", "document", id))
        val v = st.view(f.token("STAFF"), id)
        assertEquals(200, v.statusCode())
        assertContains(v.body(), "\"status\":\"CANCELLED\"")
        assertEquals(1L, summary(v.body(), "counted"), "dữ liệu đã đếm được giữ lại")
        assertContains(v.body(), "\"unlistedTotal\":0")
        assertEquals(80L, st.countOf(id, lot))
        assertEquals(1L, st.historyRows(id))
        assertEquals(before, st.ledger(), "hủy đợt không đổi sổ cái hay số dư")
        assertEquals(201, st.create(f.token("MANAGER"), listOf(s.id)).statusCode(), "SKU được giải phóng")
        assertEquals(emptyList<String>(), f.admin().use { LedgerInvariants.violations(it) })
    }
}
