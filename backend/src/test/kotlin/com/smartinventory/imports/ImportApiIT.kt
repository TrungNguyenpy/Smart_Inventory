package com.smartinventory.imports

import com.smartinventory.support.ApiFixture
import com.smartinventory.support.SharedCluster
import com.smartinventory.support.TestHttp
import com.smartinventory.support.TestSecrets
import com.smartinventory.support.appProperties
import com.smartinventory.support.json
import com.smartinventory.support.jsonLong
import com.smartinventory.support.scalarLong
import com.smartinventory.support.scalarString
import org.junit.jupiter.api.Test
import org.springframework.boot.test.context.SpringBootTest
import org.springframework.boot.test.web.server.LocalServerPort
import org.springframework.test.context.DynamicPropertyRegistry
import org.springframework.test.context.DynamicPropertySource
import java.io.ByteArrayOutputStream
import java.net.URI
import java.net.http.HttpClient
import java.net.http.HttpRequest
import java.net.http.HttpResponse
import java.util.UUID
import java.util.concurrent.CompletableFuture
import kotlin.test.assertContains
import kotlin.test.assertEquals
import kotlin.test.assertTrue

/** Import CSV (3.5.4b): phân quyền, xem trước, ghi nguyên khối, gửi lại, trùng tồn đầu. Database `si_import_api`. */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class ImportApiIT {
    companion object {
        private const val DB = "si_import_api"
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
    private val client = HttpClient.newHttpClient()

    private fun request(path: String, csv: ByteArray?, token: String?, fields: Map<String, String>): HttpRequest {
        val boundary = "si" + UUID.randomUUID().toString().replace("-", "")
        val body = ByteArrayOutputStream()
        fun text(s: String) = body.write(s.toByteArray(Charsets.UTF_8))
        fields.forEach { (k, v) -> text("--$boundary\r\nContent-Disposition: form-data; name=\"$k\"\r\n\r\n$v\r\n") }
        if (csv != null) {
            text("--$boundary\r\nContent-Disposition: form-data; name=\"file\"; filename=\"a.csv\"\r\nContent-Type: text/csv\r\n\r\n")
            body.write(csv)
            text("\r\n")
        }
        text("--$boundary--\r\n")
        val b = HttpRequest.newBuilder(URI.create("http://localhost:$port/api/imports$path"))
            .header("Content-Type", "multipart/form-data; boundary=$boundary")
            .POST(HttpRequest.BodyPublishers.ofByteArray(body.toByteArray()))
        if (token != null) b.header("Authorization", "Bearer $token")
        return b.build()
    }

    private fun upload(path: String, csv: String, role: String = "MANAGER", fields: Map<String, String> = emptyMap()): HttpResponse<String> =
        client.send(request(path, csv.toByteArray(Charsets.UTF_8), f.token(role), fields), HttpResponse.BodyHandlers.ofString())

    private fun count(sql: String, vararg args: Any?): Long = f.admin().use { it.scalarLong(sql, *args) }
    private fun skuCount(prefix: String) = count("SELECT count(*) FROM skus WHERE code LIKE ?", "$prefix%")
    private fun documents() = count("SELECT count(*) FROM documents")
    private fun balance(code: String) =
        count("SELECT coalesce(sum(b.quantity), 0) FROM stock_balances b JOIN skus s ON s.id = b.sku_id WHERE s.code = ?", code)

    /** SKU đơn vị gốc ml, có thêm `thung` = 12000, tạo qua chính API import. */
    private fun skus(vararg codes: String, trackExpiry: Boolean = false) {
        val csv = "code,name,baseUnit,trackExpiry,unit1Code,unit1Factor\n" + codes.joinToString("") { "$it,SKU $it,ml,$trackExpiry,thung,12000\n" }
        assertEquals(201, upload("/skus", csv).statusCode())
    }

    private fun opening(csv: String, rid: UUID = UUID.randomUUID()) = upload("/openings", csv, fields = mapOf("requestId" to rid.toString()))

    @Test
    fun `chi OWNER va MANAGER duoc import ke ca xem truoc`() {
        for (path in listOf("/skus", "/skus/preview", "/openings", "/openings/preview")) {
            assertEquals(403, upload(path, "code\nX\n", role = "STAFF").statusCode(), path)
            val anonymous = client.send(request(path, "code\nX\n".toByteArray(), null, emptyMap()), HttpResponse.BodyHandlers.ofString())
            assertEquals(401, anonymous.statusCode(), path)
        }
        val ok = upload("/skus/preview", "code,name,baseUnit,trackExpiry\nROLE-1,x,ml,false\n", role = "OWNER")
        assertEquals(200, ok.statusCode(), ok.body())
    }

    @Test
    fun `danh muc - BOM cham phay dau phay trong o nha cung cap va don vi`() {
        val r = f.http.send("POST", "/api/suppliers", json("name" to "NCC, Import"), f.token("MANAGER"))
        assertEquals(201, r.statusCode(), r.body())
        val supplierId = jsonLong(r.body(), "id")
        val csv = "﻿code;name;category;baseUnit;trackExpiry;minStock;supplierName;manualDailyUsage;unit1Code;unit1Factor;unit2Code;unit2Factor\r\n" +
            "cat-1;\"Sữa, loại 1\";Sữa;ml;true;5000;NCC, Import;1.5;Thung;12000;hop;1000\r\n" +
            "CAT-2;Đường;;g;FALSE;;;;;;;\r\n"
        val preview = upload("/skus/preview", csv)
        assertEquals(200, preview.statusCode(), preview.body())
        assertContains(preview.body(), "\"valid\":true")
        assertEquals(0, skuCount("CAT-"))

        val done = upload("/skus", csv)
        assertEquals(201, done.statusCode(), done.body())
        assertContains(done.body(), "\"created\":2")
        assertEquals(2, skuCount("CAT-"))
        val id = count("SELECT id FROM skus WHERE code = 'CAT-1'")
        assertEquals("Sữa, loại 1", f.admin().use { it.scalarString("SELECT name FROM skus WHERE id = ?", id) })
        assertEquals(supplierId, count("SELECT supplier_id FROM skus WHERE id = ?", id))
        assertEquals(3, count("SELECT count(*) FROM sku_units WHERE sku_id = ?", id))
        assertEquals(1, count("SELECT count(*) FROM sku_units WHERE sku_id = ? AND code = 'thung' AND factor = 12000", id))
        assertEquals(1, f.audits("CREATE", "SKU", id))
        assertEquals(2, f.audits("ADD_UNIT", "SKU", id))

        val again = upload("/skus", csv)
        assertEquals(409, again.statusCode(), again.body())
        assertContains(again.body(), "\"code\":\"SKU_CODE_TAKEN\"")
        assertContains(again.body(), "\"row\":3")
        assertEquals(2, skuCount("CAT-"))
    }

    @Test
    fun `danh muc - mot dong sai thi khong ghi gi va bao loi theo dong`() {
        val csv = "code,name,baseUnit,trackExpiry,supplierName,unit1Code,unit1Factor\n" +
            "BAD-1,Tốt,ml,false,,,\n" +
            "BAD-2,,kg,false,Không có,ml,1\n" +
            "BAD-1,Trùng,ml,false,,,\n"
        val preview = upload("/skus/preview", csv)
        assertEquals(200, preview.statusCode(), preview.body())
        for (field in listOf("name", "baseUnit", "supplierName", "unit1Factor", "code")) assertContains(preview.body(), "\"field\":\"$field\"")
        val before = count("SELECT count(*) FROM audit_log")
        val done = upload("/skus", csv)
        assertEquals(422, done.statusCode(), done.body())
        assertContains(done.body(), "\"code\":\"VALIDATION_FAILED\"")
        assertContains(done.body(), "requestId")
        assertEquals(0, skuCount("BAD-"))
        assertEquals(before, count("SELECT count(*) FROM audit_log"))
    }

    @Test
    fun `ton dau - ghi mot phieu gui lai khong nhan doi va trung SKU bi chan cho den khi dao`() {
        skus("OP-1", "OP-2")
        val csv = "skuCode,unitCode,quantity,unitCost\nop-1,thung,2,10.5\nOP-2,ml,500,\n"
        val preview = upload("/openings/preview", csv)
        assertContains(preview.body(), "\"valid\":true")
        assertEquals(0, balance("OP-1"))

        val rid = UUID.randomUUID()
        val first = opening(csv, rid)
        assertEquals(201, first.statusCode(), first.body())
        val doc = jsonLong(first.body(), "documentId")
        assertEquals("/api/documents/$doc", first.headers().firstValue("Location").orElse(""))
        assertEquals(24000, balance("OP-1"))
        assertEquals(500, balance("OP-2"))
        assertEquals(2, count("SELECT count(*) FROM stock_movements WHERE document_id = ?", doc))

        // gửi lại: cùng phiếu, kể cả khi file được lưu lại với dấu phân cách khác
        val replay = opening(csv.replace(',', ';'), rid)
        assertEquals(200, replay.statusCode(), replay.body())
        assertEquals("true", replay.headers().firstValue("Idempotent-Replayed").orElse(""))
        assertEquals(doc, jsonLong(replay.body(), "documentId"))

        val other = opening(csv.replace("500", "600"), rid)
        assertEquals(409, other.statusCode(), other.body())
        assertContains(other.body(), "IDEMPOTENCY_CONFLICT")

        val again = opening(csv)
        assertEquals(409, again.statusCode(), again.body())
        assertContains(again.body(), "\"code\":\"OPENING_EXISTS\"")
        assertContains(upload("/openings/preview", csv).body(), "\"valid\":false")
        assertEquals(24000, balance("OP-1"))

        val request = f.http.send(
            "POST", "/api/reversals", json("requestId" to UUID.randomUUID().toString(), "documentId" to doc, "reason" to "nhập nhầm"), f.token("MANAGER"),
        )
        assertEquals(201, request.statusCode(), request.body())
        val reversal = jsonLong(request.body(), "id")
        val approve = f.http.send("POST", "/api/reversals/$reversal/approve", json("requestId" to UUID.randomUUID().toString(), "reason" to "đồng ý đảo"), f.token("OWNER"))
        assertEquals(200, approve.statusCode(), approve.body())
        assertEquals(0, balance("OP-1"))
        val redo = opening(csv)
        assertEquals(201, redo.statusCode(), redo.body())
        assertEquals(24000, balance("OP-1"))
    }

    @Test
    fun `ton dau - loi theo dong va khong ghi gi`() {
        skus("OE-1", trackExpiry = true)
        skus("OE-2")
        val csv = "skuCode,unitCode,quantity,lotCode,expiryDate\n" +
            "OE-2,ml,10,,\n" +
            "NOPE,ml,1,,\n" +
            "OE-1,ml,1,,\n" +
            "OE-1,lit,1,,2030-01-01\n" +
            "OE-1,ml,1,,2020-01-01\n" +
            "OE-2,ml,0.5,,\n" +
            "OE-1,ml,1,L1,2030-01-01\n" +
            "OE-1,ml,1,L1,2030-02-02\n"
        val docs = documents()
        val preview = upload("/openings/preview", csv)
        assertEquals(200, preview.statusCode(), preview.body())
        val body = preview.body()
        for (row in listOf(3, 4, 5, 6, 7, 9)) assertTrue(Regex("\"row\":$row\\b").containsMatchIn(body), "thiếu dòng $row: $body")
        val done = opening(csv)
        assertEquals(422, done.statusCode(), done.body())
        for (row in 3..7) assertContains(done.body(), "\"row\":$row")
        assertEquals(docs, documents())
        assertEquals(0, balance("OE-2"))

        // chỉ lỗi nghiệp vụ (không có mã lạ): bị chặn trong transaction ghi
        val domain = opening("skuCode,unitCode,quantity,expiryDate\nOE-2,ml,10,\nOE-1,ml,1,2020-01-01\n")
        assertEquals(422, domain.statusCode(), domain.body())
        assertContains(domain.body(), "\"row\":3")
        assertEquals(docs, documents())
    }

    @Test
    fun `loi cua ca file va cua request`() {
        skus("FE-1")
        val csv = "skuCode,unitCode,quantity\nFE-1,ml,1\n"
        val noRid = upload("/openings", csv)
        assertEquals(422, noRid.statusCode(), noRid.body())
        assertContains(noRid.body(), "requestId")
        val badTime = upload("/openings/preview", csv, fields = mapOf("occurredAt" to "hom qua"))
        assertEquals(422, badTime.statusCode(), badTime.body())

        val latin = client.send(
            request("/openings/preview", byteArrayOf(0x73, 0xC3.toByte(), 0x28), f.token("MANAGER"), emptyMap()), HttpResponse.BodyHandlers.ofString(),
        )
        assertEquals(422, latin.statusCode(), latin.body())
        val noFile = client.send(request("/openings/preview", null, f.token("MANAGER"), emptyMap()), HttpResponse.BodyHandlers.ofString())
        assertEquals(422, noFile.statusCode(), noFile.body())

        val big = upload("/openings/preview", csv + " ".repeat(ImportParser.MAX_BYTES + 10))
        assertEquals(413, big.statusCode(), big.body())
        assertContains(big.body(), "FILE_TOO_LARGE")

        val notMultipart = f.http.send("POST", "/api/imports/openings", "{}", f.token("MANAGER"))
        assertEquals(415, notMultipart.statusCode(), notMultipart.body())
        assertEquals(0, balance("FE-1"))
    }

    @Test
    fun `hai import song song cung SKU chi mot ben ghi duoc`() {
        skus("PA-1")
        val csv = "skuCode,unitCode,quantity\nPA-1,ml,100\n".toByteArray()
        val token = f.token("MANAGER")
        val calls: List<CompletableFuture<HttpResponse<String>>> = (1..4).map {
            client.sendAsync(
                request("/openings", csv, token, mapOf("requestId" to UUID.randomUUID().toString())), HttpResponse.BodyHandlers.ofString(),
            )
        }
        val statuses = calls.map { it.join().statusCode() }.sorted()
        assertEquals(listOf(201, 409, 409, 409), statuses)
        assertEquals(100, balance("PA-1"))
    }
}
