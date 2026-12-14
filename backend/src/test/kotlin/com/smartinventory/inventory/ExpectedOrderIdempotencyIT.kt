package com.smartinventory.inventory

import com.smartinventory.support.ApiFixture
import com.smartinventory.support.SharedCluster
import com.smartinventory.support.TestHttp
import com.smartinventory.support.TestSecrets
import com.smartinventory.support.appProperties
import com.smartinventory.support.json
import com.smartinventory.support.jsonLong
import com.smartinventory.support.scalarLong
import com.smartinventory.support.uploadCsv
import org.junit.jupiter.api.Test
import org.springframework.boot.test.context.SpringBootTest
import org.springframework.boot.test.web.server.LocalServerPort
import org.springframework.test.context.DynamicPropertyRegistry
import org.springframework.test.context.DynamicPropertySource
import java.net.http.HttpResponse
import java.util.UUID
import java.util.concurrent.CyclicBarrier
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import kotlin.test.assertContains
import kotlin.test.assertEquals

/**
 * Idempotency chéo hai chiều giữa đơn đã đặt và MỌI nghiệp vụ dùng requestId (kể cả chạy đồng thời).
 * 3.5.5a bổ sung import tồn đầu với cùng danh sách nghiệp vụ và với đơn đã đặt.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class ExpectedOrderIdempotencyIT {
    companion object {
        private const val DB = "si_expected_idem"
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

    /** Chuẩn bị dữ liệu riêng rồi trả về lệnh chỉ còn thiếu requestId. */
    private class Operation(val name: String, val prepare: () -> (UUID) -> HttpResponse<String>)

    private fun stocked(): TestSku = ib.sku().also { k.receive(it, 500, "A") }

    private fun operations(): List<Operation> {
        return listOf(
            Operation("receipt") {
                val s = ib.sku()
                ({ rid -> ib.post("MANAGER", "/api/receipts", ib.body(ib.line(s, 1, lot = "R", exp = k.today(30)), rid = rid)) })
            },
            Operation("opening") {
                val s = ib.sku()
                ({ rid -> ib.post("MANAGER", "/api/openings", ib.body(ib.line(s, 1, lot = "O", exp = k.today(30)), rid = rid)) })
            },
            Operation("issue") {
                val s = stocked()
                ({ rid -> k.issue("MANAGER", k.line(s, 10), rid = rid) })
            },
            Operation("waste") {
                val s = stocked()
                val lot = k.lotId(s, "A")
                ({ rid -> w.waste("MANAGER", w.line(s, 10, lot), rid = rid) })
            },
            Operation("reversal request") {
                val doc = k.receive(stocked(), 5, "B")
                val user = rv.user("MANAGER")
                ({ rid -> rv.request(user.token, doc, rid) })
            },
            Operation("reversal approve") {
                val doc = k.receive(stocked(), 5, "B")
                val rev = rv.requested(rv.user("MANAGER").token, doc)
                val approver = rv.user("MANAGER")
                ({ rid -> rv.approve(approver.token, rev, rid) })
            },
            Operation("stocktake create") {
                val s = stocked()
                ({ rid -> st.create(f.token("MANAGER"), listOf(s.id), rid) })
            },
            Operation("stocktake count") {
                val s = stocked()
                val id = st.created(f.token("MANAGER"), s)
                val lot = k.lotId(s, "A")
                ({ rid -> st.count(f.token("MANAGER"), id, lot, 500, s.baseUnit, rid) })
            },
            Operation("stocktake approve") {
                val s = stocked()
                val creator = rv.user("MANAGER")
                val id = st.created(creator.token, s)
                st.counted(creator.token, id, s, k.lotId(s, "A"), 500)
                val approver = rv.user("MANAGER")
                ({ rid -> st.approve(approver.token, id, rid) })
            },
        )
    }

    private fun order(s: TestSku, rid: UUID, token: String = f.token("MANAGER")): HttpResponse<String> = f.http.send(
        "POST", "/api/expected-orders",
        json("requestId" to rid.toString(), "skuId" to s.id, "unitId" to s.baseUnit, "enteredQty" to 7, "expectedDate" to k.today(2)),
        token,
    )

    private fun orders(rid: UUID): Long = f.admin().use { it.scalarLong("SELECT count(*) FROM expected_orders WHERE request_id = CAST(? AS uuid)", rid.toString()) }

    /** Số bản ghi mang requestId này ở cả ba nơi lưu. */
    private fun uses(rid: UUID): Long = orders(rid) + f.admin().use {
        it.scalarLong("SELECT count(*) FROM idempotency_keys WHERE request_id = CAST(? AS uuid)", rid.toString()) +
            it.scalarLong("SELECT count(*) FROM stocktake_count_history WHERE request_id = CAST(? AS uuid)", rid.toString())
    }

    private fun ok(r: HttpResponse<String>) = r.statusCode() == 201 || r.statusCode() == 200

    private fun assertConflict(r: HttpResponse<String>, what: String) {
        assertEquals(409, r.statusCode(), "$what: ${r.body()}")
        assertContains(r.body(), "\"code\":\"IDEMPOTENCY_CONFLICT\"")
    }

    @Test
    fun `a requestId used by any stock operation cannot create an order`() {
        for (op in operations()) {
            val rid = UUID.randomUUID()
            val first = op.prepare()(rid)
            check(ok(first)) { "${op.name}: ${first.statusCode()} ${first.body()}" }
            assertConflict(order(ib.sku(), rid), op.name)
            assertEquals(0L, orders(rid), op.name)
        }
    }

    @Test
    fun `a requestId used by an order cannot run any stock operation`() {
        for (op in operations()) {
            val run = op.prepare()
            val rid = UUID.randomUUID()
            assertEquals(201, order(ib.sku(), rid).statusCode())
            assertConflict(run(rid), op.name)
            assertEquals(1L, uses(rid), op.name)
        }
    }

    @Test
    fun `an order and a stock operation racing on one requestId - exactly one wins`() {
        val pool = Executors.newFixedThreadPool(2)
        try {
            for (op in operations()) {
                val run = op.prepare()
                val s = ib.sku()
                val token = f.token("MANAGER")
                val rid = UUID.randomUUID()
                val gate = CyclicBarrier(2)
                val a = pool.submit<HttpResponse<String>> { gate.await(); run(rid) }
                val b = pool.submit<HttpResponse<String>> { gate.await(); order(s, rid, token) }
                val results = listOf(a.get(60, TimeUnit.SECONDS), b.get(60, TimeUnit.SECONDS))
                assertEquals(1, results.count { ok(it) }, "${op.name}: ${results.map { "${it.statusCode()} ${it.body()}" }}")
                assertConflict(results.single { !ok(it) }, op.name)
                assertEquals(1L, uses(rid), op.name)
            }
        } finally {
            pool.shutdownNow()
        }
    }

    private fun importOpening(s: TestSku, rid: UUID, token: String = f.token("MANAGER")): HttpResponse<String> =
        uploadCsv(port, "/api/imports/openings", "skuCode,unitCode,quantity\n${s.code},ml,100\n", token, mapOf("requestId" to rid.toString()))

    private fun otherOperations(): List<Operation> = operations() + Operation("expected order") {
        val s = ib.sku()
        ({ rid -> order(s, rid) })
    }

    @Test
    fun `a requestId used by any other operation cannot import opening stock`() {
        for (op in otherOperations()) {
            val rid = UUID.randomUUID()
            val first = op.prepare()(rid)
            check(ok(first)) { "${op.name}: ${first.statusCode()} ${first.body()}" }
            val s = ib.sku(trackExpiry = false)
            assertConflict(importOpening(s, rid), op.name)
            assertEquals(0L, ib.balance(s), op.name)
        }
    }

    @Test
    fun `a requestId used by an opening import cannot run any other operation`() {
        for (op in otherOperations()) {
            val run = op.prepare()
            val rid = UUID.randomUUID()
            val first = importOpening(ib.sku(trackExpiry = false), rid)
            assertEquals(201, first.statusCode(), first.body())
            assertConflict(run(rid), op.name)
            assertEquals(1L, uses(rid), op.name)
        }
    }

    @Test
    fun `an opening import and an order racing on one requestId - exactly one wins`() {
        val pool = Executors.newFixedThreadPool(2)
        try {
            val token = f.token("MANAGER")
            repeat(5) { round ->
                val imported = ib.sku(trackExpiry = false)
                val ordered = ib.sku()
                val rid = UUID.randomUUID()
                val gate = CyclicBarrier(2)
                val a = pool.submit<HttpResponse<String>> { gate.await(); importOpening(imported, rid, token) }
                val b = pool.submit<HttpResponse<String>> { gate.await(); order(ordered, rid, token) }
                val results = listOf(a.get(60, TimeUnit.SECONDS), b.get(60, TimeUnit.SECONDS))
                assertEquals(1, results.count { ok(it) }, "vòng $round: ${results.map { "${it.statusCode()} ${it.body()}" }}")
                assertConflict(results.single { !ok(it) }, "vòng $round")
                assertEquals(1L, uses(rid), "vòng $round")
            }
        } finally {
            pool.shutdownNow()
        }
    }
}
