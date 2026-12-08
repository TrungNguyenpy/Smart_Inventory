package com.smartinventory.catalog

import com.smartinventory.support.ApiFixture
import com.smartinventory.support.SharedCluster
import com.smartinventory.support.TestHttp
import com.smartinventory.support.TestSecrets
import com.smartinventory.support.appProperties
import com.smartinventory.support.count
import com.smartinventory.support.exec
import com.smartinventory.support.json
import com.smartinventory.support.jsonLong
import com.smartinventory.support.jsonString
import com.smartinventory.support.scalarLong
import com.smartinventory.support.sqlStateOf
import org.junit.jupiter.api.Test
import org.springframework.boot.test.context.SpringBootTest
import org.springframework.boot.test.web.server.LocalServerPort
import org.springframework.test.context.DynamicPropertyRegistry
import org.springframework.test.context.DynamicPropertySource
import java.math.BigDecimal
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger
import kotlin.test.assertContains
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

/** SKU và đơn vị trên database TRỐNG `si_skus`. Mỗi test dùng mã riêng nên độc lập thứ tự. */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class SkuApiIT {
    companion object {
        private const val DB = "si_skus"
        private val SECRET = TestSecrets.jwtSecret()
        private val seq = AtomicInteger()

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
    private val http get() = f.http
    private fun uniq(p: String) = "$p${seq.incrementAndGet()}X${System.nanoTime() % 100000}"

    private fun createBody(code: String, baseUnit: String = "g", vararg extra: Pair<String, Any?>) =
        json("code" to code, "name" to "Nguyên liệu $code", "baseUnit" to baseUnit, "trackExpiry" to true, *extra)

    private fun createSku(code: String = uniq("SKU"), baseUnit: String = "g", vararg extra: Pair<String, Any?>): Long {
        val r = http.send("POST", "/api/skus", createBody(code, baseUnit, *extra), f.token("MANAGER"))
        assertEquals(201, r.statusCode(), r.body())
        return jsonLong(r.body(), "id")
    }

    private fun createSupplier(): Long {
        val r = http.send("POST", "/api/suppliers", json("name" to uniq("NCC"), "leadTimeDays" to 2), f.token("MANAGER"))
        assertEquals(201, r.statusCode(), r.body())
        return jsonLong(r.body(), "id")
    }

    private fun updateBody(vararg pairs: Pair<String, Any?>): String {
        val base = linkedMapOf<String, Any?>("name" to "Tên cập nhật", "minStock" to 10, "reviewDays" to 7, "safetyDays" to 2, "expiryWarnDays" to 7)
        pairs.forEach { base[it.first] = it.second }
        return json(*base.map { it.key to it.value }.toTypedArray())
    }

    @Test
    fun `create normalizes the code, adds the base unit with factor 1, audits and locks base_unit`() {
        val code = uniq("bot")
        val r = http.send("POST", "/api/skus", createBody("  $code ", "ml", "minStock" to 5), f.token("MANAGER"))
        assertEquals(201, r.statusCode(), r.body())
        val id = jsonLong(r.body(), "id")
        assertEquals(code.uppercase(), jsonString(r.body(), "code"))
        assertEquals("ml", jsonString(r.body(), "baseUnit"))
        assertContains(r.body(), "\"trackExpiry\":true"); assertContains(r.body(), "\"minStock\":5")
        assertContains(r.body(), "\"reviewDays\":7"); assertContains(r.body(), "\"safetyDays\":2"); assertContains(r.body(), "\"expiryWarnDays\":7")
        assertContains(r.body(), "\"active\":true")
        assertEquals(1, count(r.body(), "factor"))
        assertContains(r.body(), "\"factor\":1")
        assertEquals(1, f.audits("CREATE", "SKU", id))

        f.admin().use {
            assertEquals(1L, it.scalarLong("SELECT count(*) FROM sku_units WHERE sku_id = ? AND code = 'ml' AND factor = 1", id))
        }
        // Hệ quả D1: guard_sku (V1) khóa đơn vị gốc ngay sau khi SKU được tạo
        assertEquals("SI001", sqlStateOf { f.admin().use { it.exec("UPDATE skus SET base_unit = 'g' WHERE id = ?", id) } })
    }

    @Test
    fun `duplicate code is 409 even with different case and spaces`() {
        val code = uniq("dup")
        createSku(code)
        val r = http.send("POST", "/api/skus", createBody(" " + code.lowercase()), f.token("OWNER"))
        assertEquals(409, r.statusCode())
        assertEquals("SKU_CODE_TAKEN", jsonString(r.body(), "code"))
    }

    @Test
    fun `invalid create body is 422 and lists every offending field`() {
        val r = http.send(
            "POST", "/api/skus",
            json(
                "code" to "!", "name" to " ", "baseUnit" to "kg", "minStock" to -1, "supplierId" to 999999999, "leadTimeDays" to -1,
                "reviewDays" to 0, "safetyDays" to -1, "expiryWarnDays" to -1, "shelfLifeDays" to 0, "manualDailyUsage" to -1,
                "orderPackQty" to 0, "moqQty" to 0,
            ),
            f.token("OWNER"),
        )
        assertEquals(422, r.statusCode(), r.body())
        assertEquals("VALIDATION_FAILED", jsonString(r.body(), "code"))
        listOf(
            "code", "name", "baseUnit", "trackExpiry", "minStock", "supplierId", "leadTimeDays", "reviewDays", "safetyDays",
            "expiryWarnDays", "shelfLifeDays", "manualDailyUsage", "orderPackQty", "moqQty",
        ).forEach { assertContains(r.body(), "\"$it\"", message = it) }
        val scale = http.send("POST", "/api/skus", createBody(uniq("SC"), "g", "manualDailyUsage" to BigDecimal("1.2345")), f.token("OWNER"))
        assertEquals(422, scale.statusCode())
        assertContains(scale.body(), "manualDailyUsage")
    }

    @Test
    fun `an inactive supplier cannot be newly assigned but an existing assignment can stay`() {
        val supplier = createSupplier()
        val inactive = createSupplier()
        http.send("POST", "/api/suppliers/$inactive/deactivate", token = f.token("MANAGER"))

        val refused = http.send("POST", "/api/skus", createBody(uniq("NS"), "g", "supplierId" to inactive), f.token("MANAGER"))
        assertEquals(422, refused.statusCode())
        assertContains(refused.body(), "supplierId")

        val id = createSku(uniq("WS"), "g", "supplierId" to supplier)
        assertContains(http.send("GET", "/api/skus/$id", token = f.token("STAFF")).body(), "\"supplierId\":$supplier")
        assertEquals(422, http.send("PUT", "/api/skus/$id", updateBody("supplierId" to inactive), f.token("MANAGER")).statusCode())

        http.send("POST", "/api/suppliers/$supplier/deactivate", token = f.token("MANAGER"))
        val keep = http.send("PUT", "/api/skus/$id", updateBody("supplierId" to supplier, "name" to "Vẫn giữ NCC cũ"), f.token("MANAGER"))
        assertEquals(200, keep.statusCode(), keep.body())
        assertContains(keep.body(), "\"supplierId\":$supplier")
    }

    @Test
    fun `update replaces editable fields only, audits changes once, and no-op writes no audit`() {
        val id = createSku(uniq("UP"), "piece")
        val before = http.send("GET", "/api/skus/$id", token = f.token("STAFF")).body()
        val code = jsonString(before, "code")

        val body = updateBody(
            "category" to "Sữa", "leadTimeDays" to 4, "shelfLifeDays" to 30, "manualDailyUsage" to BigDecimal("12.5"),
            "orderPackQty" to 12, "moqQty" to 24, "code" to "KHAC", "baseUnit" to "ml", "trackExpiry" to false,
        )
        val r = http.send("PUT", "/api/skus/$id", body, f.token("MANAGER"))
        assertEquals(200, r.statusCode(), r.body())
        assertEquals("Tên cập nhật", jsonString(r.body(), "name"))
        assertEquals("Sữa", jsonString(r.body(), "category"))
        assertContains(r.body(), "\"minStock\":10"); assertContains(r.body(), "\"orderPackQty\":12"); assertContains(r.body(), "\"moqQty\":24")
        assertContains(r.body(), "12.5")
        assertEquals(code, jsonString(r.body(), "code"), "mã SKU bất biến")
        assertEquals("piece", jsonString(r.body(), "baseUnit"), "đơn vị gốc bất biến")
        assertContains(r.body(), "\"trackExpiry\":true")
        assertEquals(1, f.audits("UPDATE", "SKU", id))
        val detail = f.auditDetail("UPDATE", "SKU", id)
        assertContains(detail, "changes"); assertContains(detail, "minStock"); assertContains(detail, "manualDailyUsage")
        assertFalse(detail.contains("baseUnit") || detail.contains("trackExpiry"))

        assertEquals(200, http.send("PUT", "/api/skus/$id", body, f.token("MANAGER")).statusCode())
        val sameValue = body.replace("12.5", "12.500")
        assertEquals(200, http.send("PUT", "/api/skus/$id", sameValue, f.token("MANAGER")).statusCode())
        assertEquals(1, f.audits("UPDATE", "SKU", id), "cùng giá trị (kể cả 12.5 và 12.500) là no-op")

        val cleared = http.send("PUT", "/api/skus/$id", updateBody(), f.token("MANAGER"))
        assertEquals(200, cleared.statusCode())
        assertContains(cleared.body(), "\"category\":null"); assertContains(cleared.body(), "\"manualDailyUsage\":null")
        assertContains(cleared.body(), "\"orderPackQty\":null"); assertContains(cleared.body(), "\"shelfLifeDays\":null")
        assertEquals(2, f.audits("UPDATE", "SKU", id))

        val missing = http.send("PUT", "/api/skus/$id", json("name" to "Chỉ tên"), f.token("MANAGER"))
        assertEquals(422, missing.statusCode())
        listOf("minStock", "reviewDays", "safetyDays", "expiryWarnDays").forEach { assertContains(missing.body(), it) }
        assertEquals(404, http.send("PUT", "/api/skus/999999999", updateBody(), f.token("MANAGER")).statusCode())
    }

    @Test
    fun `units can be added with factor 2 or more, duplicates and bad input are rejected, and units are listed`() {
        val id = createSku(uniq("UN"), "g")
        val r = http.send("POST", "/api/skus/$id/units", json("code" to "  KG ", "factor" to 1000), f.token("MANAGER"))
        assertEquals(201, r.statusCode(), r.body())
        assertEquals(2, count(r.body(), "factor"))
        assertContains(r.body(), "\"code\":\"kg\""); assertContains(r.body(), "\"factor\":1000")
        assertEquals(1, f.audits("ADD_UNIT", "SKU", id))
        assertContains(f.auditDetail("ADD_UNIT", "SKU", id), "kg")

        val dup = http.send("POST", "/api/skus/$id/units", json("code" to "kg", "factor" to 500), f.token("OWNER"))
        assertEquals(409, dup.statusCode()); assertEquals("UNIT_CODE_TAKEN", jsonString(dup.body(), "code"))
        val baseDup = http.send("POST", "/api/skus/$id/units", json("code" to "g", "factor" to 5), f.token("OWNER"))
        assertEquals(409, baseDup.statusCode()); assertEquals("UNIT_CODE_TAKEN", jsonString(baseDup.body(), "code"))

        assertEquals(422, http.send("POST", "/api/skus/$id/units", json("code" to "hop", "factor" to 1), f.token("OWNER")).statusCode())
        assertEquals(422, http.send("POST", "/api/skus/$id/units", json("code" to "hop", "factor" to 0), f.token("OWNER")).statusCode())
        assertEquals(422, http.send("POST", "/api/skus/$id/units", json("code" to "hop"), f.token("OWNER")).statusCode())
        assertEquals(422, http.send("POST", "/api/skus/$id/units", json("code" to " ", "factor" to 5), f.token("OWNER")).statusCode())
        assertEquals(404, http.send("POST", "/api/skus/999999999/units", json("code" to "hop", "factor" to 5), f.token("OWNER")).statusCode())
        assertEquals(1, f.audits("ADD_UNIT", "SKU", id), "yêu cầu bị từ chối không ghi audit")

        val list = http.send("GET", "/api/skus/$id/units", token = f.token("STAFF"))
        assertEquals(200, list.statusCode())
        assertEquals(2, count(list.body(), "code"))
        assertEquals(404, http.send("GET", "/api/skus/999999999/units", token = f.token("STAFF")).statusCode())
    }

    @Test
    fun `deactivate and activate are idempotent and audit once`() {
        val id = createSku()
        assertContains(http.send("POST", "/api/skus/$id/deactivate", token = f.token("MANAGER")).body(), "\"active\":false")
        assertEquals(200, http.send("POST", "/api/skus/$id/deactivate", token = f.token("MANAGER")).statusCode())
        assertEquals(1, f.audits("DEACTIVATE", "SKU", id))
        assertContains(http.send("POST", "/api/skus/$id/activate", token = f.token("OWNER")).body(), "\"active\":true")
        assertEquals(200, http.send("POST", "/api/skus/$id/activate", token = f.token("OWNER")).statusCode())
        assertEquals(1, f.audits("ACTIVATE", "SKU", id))
        assertEquals(404, http.send("POST", "/api/skus/999999999/deactivate", token = f.token("MANAGER")).statusCode())
    }

    @Test
    fun `list filters by text, category, active and supplier, and pages`() {
        val tag = uniq("LST")
        val supplier = createSupplier()
        createSku("$tag-A", "g", "category" to "Bột", "supplierId" to supplier)
        createSku("$tag-B", "g", "category" to "bột")
        createSku("$tag-C", "ml", "category" to "Sữa", "supplierId" to supplier)
        val off = createSku("$tag-D", "g", "category" to "Bột")
        http.send("POST", "/api/skus/$off/deactivate", token = f.token("MANAGER"))

        val t = f.token("STAFF")
        val all = http.send("GET", "/api/skus?q=${tag.lowercase()}&size=100", token = t)
        assertEquals(4, count(all.body(), "code"))
        assertFalse(all.body().contains("manualDailyUsage"), "danh sách chỉ có trường tóm tắt")
        assertEquals(3, count(http.send("GET", "/api/skus?q=$tag&category=B%E1%BB%99t", token = t).body(), "code"))
        assertEquals(1, count(http.send("GET", "/api/skus?q=$tag&active=false", token = t).body(), "code"))
        assertEquals(3, count(http.send("GET", "/api/skus?q=$tag&active=true", token = t).body(), "code"))
        assertEquals(2, count(http.send("GET", "/api/skus?q=$tag&supplierId=$supplier", token = t).body(), "code"))
        val p = http.send("GET", "/api/skus?q=$tag&size=3&page=1", token = t)
        assertEquals(1, count(p.body(), "code")); assertContains(p.body(), "\"totalItems\":4"); assertContains(p.body(), "\"totalPages\":2")
        assertEquals(0, count(http.send("GET", "/api/skus?q=%25", token = t).body(), "code"))
        assertEquals(422, http.send("GET", "/api/skus?size=0", token = t).statusCode())
        assertEquals(422, http.send("GET", "/api/skus?page=-1", token = t).statusCode())
        assertEquals(404, http.send("GET", "/api/skus/999999999", token = t).statusCode())
    }

    @Test
    fun `STAFF reads SKUs but cannot write, MANAGER can write`() {
        val id = createSku()
        val staff = f.token("STAFF")
        val detail = http.send("GET", "/api/skus/$id", token = staff)
        assertEquals(200, detail.statusCode())
        assertTrue(detail.body().contains("\"units\""))
        val writes = listOf(
            Triple("POST", "/api/skus", createBody(uniq("NO"))),
            Triple("PUT", "/api/skus/$id", updateBody()),
            Triple("POST", "/api/skus/$id/deactivate", null),
            Triple("POST", "/api/skus/$id/activate", null),
            Triple("POST", "/api/skus/$id/units", json("code" to "hop", "factor" to 6)),
        )
        for ((m, p, b) in writes) assertEquals(403, http.send(m, p, b, staff).statusCode(), "$m $p")
        for ((m, p, b) in writes) assertEquals(401, http.send(m, p, b).statusCode(), "$m $p")
        assertEquals(201, http.send("POST", "/api/skus/$id/units", json("code" to "hop", "factor" to 6), f.token("MANAGER")).statusCode())
    }

    @Test
    fun `eight parallel creates of the same code give one SKU, one base unit and seven 409`() {
        val code = uniq("RACE")
        val pool = Executors.newFixedThreadPool(8)
        try {
            val ready = CountDownLatch(8)
            val go = CountDownLatch(1)
            val token = f.token("MANAGER")
            val futures = (1..8).map {
                pool.submit<Int> {
                    ready.countDown(); go.await()
                    http.send("POST", "/api/skus", createBody(code), token).statusCode()
                }
            }
            assertTrue(ready.await(10, TimeUnit.SECONDS))
            go.countDown()
            val results = futures.map { it.get(60, TimeUnit.SECONDS) }
            assertEquals(1, results.count { it == 201 }, results.toString())
            assertEquals(7, results.count { it == 409 }, results.toString())
        } finally {
            pool.shutdownNow()
        }
        f.admin().use {
            assertEquals(1L, it.scalarLong("SELECT count(*) FROM skus WHERE code = ?", code.uppercase()))
            assertEquals(1L, it.scalarLong("SELECT count(*) FROM sku_units u JOIN skus s ON s.id = u.sku_id WHERE s.code = ?", code.uppercase()))
            assertEquals(1L, it.scalarLong("SELECT count(*) FROM audit_log a JOIN skus s ON s.id = a.entity_id WHERE a.action = 'CREATE' AND a.entity_type = 'SKU' AND s.code = ?", code.uppercase()))
        }
    }
}
