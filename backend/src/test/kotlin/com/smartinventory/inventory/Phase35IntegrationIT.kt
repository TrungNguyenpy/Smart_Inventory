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
import com.smartinventory.support.scalarString
import com.smartinventory.support.uploadCsv
import org.junit.jupiter.api.Test
import org.springframework.boot.test.context.SpringBootTest
import org.springframework.boot.test.web.server.LocalServerPort
import org.springframework.test.context.DynamicPropertyRegistry
import org.springframework.test.context.DynamicPropertySource
import java.util.UUID
import kotlin.test.assertContains
import kotlin.test.assertEquals
import kotlin.test.assertFalse

/**
 * Luồng tích hợp 3.5 (3.5.5a): import danh mục và tồn đầu, đơn đã đặt, nhập gắn đơn, xuất, hủy, cảnh báo, gợi ý nhập,
 * đảo phiếu, nhật ký. Đối chiếu số liệu sau từng bước; kết thúc kiểm toàn bộ bất biến. Database `si_phase35`.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class Phase35IntegrationIT {
    companion object {
        private const val DB = "si_phase35"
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

    private fun db(sql: String, vararg args: Any?): Long = f.admin().use { it.scalarLong(sql, *args) }

    private fun get(path: String, role: String = "MANAGER"): String {
        val r = f.http.send("GET", path, null, f.token(role))
        assertEquals(200, r.statusCode(), "$path: ${r.body()}")
        return r.body()
    }

    private fun post(path: String, body: String?, status: Int, role: String = "MANAGER"): String {
        val r = f.http.send("POST", path, body, f.token(role))
        assertEquals(status, r.statusCode(), "$path: ${r.body()}")
        return r.body()
    }

    private fun reverse(documentId: Long): Long {
        val request = post("/api/reversals", json("requestId" to UUID.randomUUID().toString(), "documentId" to documentId, "reason" to "nhập nhầm"), 201)
        val reversal = jsonLong(request, "id")
        post("/api/reversals/$reversal/approve", json("requestId" to UUID.randomUUID().toString(), "reason" to "đồng ý đảo"), 200, "OWNER")
        return reversal
    }

    @Test
    fun `tu import den dao phieu - ton, don, canh bao, goi y va nhat ky khop nhau`() {
        post("/api/suppliers", json("name" to "NCC P35", "leadTimeDays" to 3), 201)

        // 1. Danh mục và tồn đầu bằng CSV
        val catalog = "code,name,category,baseUnit,trackExpiry,minStock,supplierName,unit1Code,unit1Factor\n" +
            "P35-SUA,Sữa P35,p35,ml,true,5000,NCC P35,thung,12000\n"
        val created = uploadCsv(port, "/api/imports/skus", catalog, f.token("MANAGER"))
        assertEquals(201, created.statusCode(), created.body())
        val skuId = db("SELECT id FROM skus WHERE code = 'P35-SUA'")
        val sku = TestSku(
            skuId, "P35-SUA",
            db("SELECT id FROM sku_units WHERE sku_id = ? AND factor = 1", skuId),
            db("SELECT id FROM sku_units WHERE sku_id = ? AND code = 'thung'", skuId),
        )
        val openingCsv = "skuCode,unitCode,quantity,lotCode,expiryDate,unitCost\nP35-SUA,thung,1,O1,${k.today(60)},10\n"
        val imported = uploadCsv(port, "/api/imports/openings", openingCsv, f.token("MANAGER"), mapOf("requestId" to UUID.randomUUID().toString()))
        assertEquals(201, imported.statusCode(), imported.body())
        val openingDoc = jsonLong(imported.body(), "documentId")
        assertEquals(12000, ib.balance(sku))

        // 2. Đơn đã đặt 2 thùng: tính vào onOrderQty, chưa đổi tồn
        val order = jsonLong(
            post(
                "/api/expected-orders",
                json("requestId" to UUID.randomUUID().toString(), "skuId" to sku.id, "unitId" to sku.box, "enteredQty" to 2, "expectedDate" to k.today(2)),
                201,
            ),
            "id",
        )
        fun suggestion() = get("/api/replenishment/suggestions/${sku.id}")
        fun received() = db("SELECT received_qty FROM expected_orders WHERE id = ?", order)
        assertEquals(24000, jsonLong(suggestion(), "onOrderQty"))
        assertEquals(12000, ib.balance(sku))

        // 3. Nhập 1 thùng gắn đơn
        val receiptLine = json(
            "skuId" to sku.id, "unitId" to sku.box, "enteredQty" to 1, "lotCode" to "R1", "expiryDate" to k.today(90), "expectedOrderId" to order,
        )
        val receiptDoc = jsonLong(post("/api/receipts", ib.body(receiptLine), 201), "id")
        assertEquals(24000, ib.balance(sku))
        assertEquals(12000, received())
        assertEquals(12000, jsonLong(suggestion(), "onOrderQty"))

        // 4. STAFF xuất theo FEFO (lô O1 hết trước) rồi hủy một phần lô R1
        val issued = k.issue("STAFF", k.line(sku, 20000))
        assertEquals(201, issued.statusCode(), issued.body())
        val issueDoc = jsonLong(issued.body(), "id")
        assertEquals(0, k.lotBalance(k.lotId(sku, "O1")))
        val wasted = w.waste("STAFF", w.line(sku, 500, k.lotId(sku, "R1")))
        assertEquals(201, wasted.statusCode(), wasted.body())
        val wasteDoc = jsonLong(wasted.body(), "id")
        assertEquals(3500, ib.balance(sku))

        // 5. Cảnh báo và gợi ý nhập dùng cùng số tồn
        val low = get("/api/alerts?skuId=${sku.id}&type=LOW_STOCK")
        assertEquals(1, jsonLong(low, "totalItems"), low)
        assertEquals(3500, jsonLong(low, "availableQty"))
        assertEquals(3500, jsonLong(suggestion(), "availableQty"))

        // 6. Đóng đơn: phần còn lại không còn tính là hàng đang về
        post("/api/expected-orders/$order/close", null, 200)
        assertEquals(0, jsonLong(suggestion(), "onOrderQty"))

        // 7. Đảo hủy, xuất rồi nhập: tồn và received_qty quay lại đúng
        reverse(wasteDoc)
        assertEquals(4000, ib.balance(sku))
        reverse(issueDoc)
        assertEquals(24000, ib.balance(sku))
        reverse(receiptDoc)
        assertEquals(12000, ib.balance(sku))
        assertEquals(0, received())
        assertEquals("CLOSED", f.admin().use { it.scalarString("SELECT status FROM expected_orders WHERE id = ?", order) })
        assertEquals(0, jsonLong(get("/api/alerts?skuId=${sku.id}&type=LOW_STOCK"), "totalItems"))

        // 8. Giá nhập chỉ OWNER, MANAGER thấy; với STAFF trường vẫn có nhưng luôn null (docs/04)
        assertContains(get("/api/documents/$openingDoc"), "\"unitCost\":10")
        val asStaff = get("/api/documents/$openingDoc", "STAFF")
        assertContains(asStaff, "\"unitCost\":null")
        assertFalse(Regex("\"unitCost\":\\d").containsMatchIn(asStaff), asStaff)

        // 9. Nhật ký: mỗi phiếu đã ghi đúng một POST (tồn đầu, nhập, xuất, hủy, ba phiếu đảo)
        val posts = get("/api/audit-logs?action=POST&size=100")
        assertEquals(7, jsonLong(posts, "totalItems"), posts)
        assertEquals("POST", jsonString(posts, "action"))
        assertContains(get("/api/audit-logs?entityType=SKU&entityId=${sku.id}"), "\"CREATE\"")

        assertEquals(emptyList(), f.admin().use { LedgerInvariants.violations(it) })
    }
}
