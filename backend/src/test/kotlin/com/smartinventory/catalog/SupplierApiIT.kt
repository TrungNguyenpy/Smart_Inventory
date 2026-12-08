package com.smartinventory.catalog

import com.smartinventory.support.ApiFixture
import com.smartinventory.support.SharedCluster
import com.smartinventory.support.TestHttp
import com.smartinventory.support.TestSecrets
import com.smartinventory.support.appProperties
import com.smartinventory.support.count
import com.smartinventory.support.json
import com.smartinventory.support.jsonLong
import com.smartinventory.support.jsonString
import com.smartinventory.support.scalarLong
import org.junit.jupiter.api.Test
import org.springframework.boot.test.context.SpringBootTest
import org.springframework.boot.test.web.server.LocalServerPort
import org.springframework.test.context.DynamicPropertyRegistry
import org.springframework.test.context.DynamicPropertySource
import java.util.concurrent.atomic.AtomicInteger
import kotlin.test.assertContains
import kotlin.test.assertEquals
import kotlin.test.assertFalse

/** NCC và địa điểm trên database TRỐNG `si_suppliers` (bootstrap tạo OWNER `owner01`). Mỗi test dùng tên riêng nên độc lập thứ tự. */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class SupplierApiIT {
    companion object {
        private const val DB = "si_suppliers"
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
    private fun uniq(p: String) = "$p${seq.incrementAndGet()}x${System.nanoTime() % 100000}"

    private fun createSupplier(name: String, lead: Int? = 3, role: String = "MANAGER"): Long {
        val r = http.send("POST", "/api/suppliers", json("name" to name, "leadTimeDays" to lead), f.token(role))
        assertEquals(201, r.statusCode(), r.body())
        return jsonLong(r.body(), "id")
    }

    @Test
    fun `manager creates a supplier, audits it, and duplicate or invalid input is rejected`() {
        val name = uniq("Công ty A")
        val r = http.send("POST", "/api/suppliers", json("name" to "  $name  ", "leadTimeDays" to 3), f.token("MANAGER"))
        assertEquals(201, r.statusCode(), r.body())
        assertEquals(name, jsonString(r.body(), "name"))
        assertContains(r.body(), "\"active\":true")
        val id = jsonLong(r.body(), "id")
        assertEquals(1, f.audits("CREATE", "SUPPLIER", id))

        val dup = http.send("POST", "/api/suppliers", json("name" to name), f.token("OWNER"))
        assertEquals(409, dup.statusCode())
        assertEquals("SUPPLIER_NAME_TAKEN", jsonString(dup.body(), "code"))

        val bad = http.send("POST", "/api/suppliers", json("name" to " ", "leadTimeDays" to -1), f.token("OWNER"))
        assertEquals(422, bad.statusCode())
        assertEquals("VALIDATION_FAILED", jsonString(bad.body(), "code"))
        assertContains(bad.body(), "name"); assertContains(bad.body(), "leadTimeDays")
        assertEquals(422, http.send("POST", "/api/suppliers", json("name" to "x".repeat(101)), f.token("OWNER")).statusCode())
    }

    @Test
    fun `update replaces editable fields, audits changes once, and no-op writes no audit`() {
        val id = createSupplier(uniq("Cũ"))
        val newName = uniq("Mới")
        val r = http.send("PUT", "/api/suppliers/$id", json("name" to newName, "leadTimeDays" to null), f.token("MANAGER"))
        assertEquals(200, r.statusCode(), r.body())
        assertEquals(newName, jsonString(r.body(), "name"))
        assertContains(r.body(), "\"leadTimeDays\":null")
        assertEquals(1, f.audits("UPDATE", "SUPPLIER", id))
        val detail = f.auditDetail("UPDATE", "SUPPLIER", id)
        assertContains(detail, "changes"); assertContains(detail, "leadTimeDays"); assertContains(detail, newName)

        assertEquals(200, http.send("PUT", "/api/suppliers/$id", json("name" to newName, "leadTimeDays" to null), f.token("MANAGER")).statusCode())
        assertEquals(1, f.audits("UPDATE", "SUPPLIER", id), "cùng giá trị là no-op")

        val other = createSupplier(uniq("Khác"))
        val clash = http.send("PUT", "/api/suppliers/$other", json("name" to newName, "leadTimeDays" to 1), f.token("MANAGER"))
        assertEquals(409, clash.statusCode())
        assertEquals(404, http.send("PUT", "/api/suppliers/999999999", json("name" to "X"), f.token("MANAGER")).statusCode())
        assertEquals(422, http.send("PUT", "/api/suppliers/$id", json("name" to " "), f.token("MANAGER")).statusCode())
    }

    @Test
    fun `deactivate and activate are idempotent and audit once`() {
        val id = createSupplier(uniq("Khoa"))
        assertContains(http.send("POST", "/api/suppliers/$id/deactivate", token = f.token("MANAGER")).body(), "\"active\":false")
        assertEquals(200, http.send("POST", "/api/suppliers/$id/deactivate", token = f.token("MANAGER")).statusCode())
        assertEquals(1, f.audits("DEACTIVATE", "SUPPLIER", id))
        assertContains(http.send("POST", "/api/suppliers/$id/activate", token = f.token("OWNER")).body(), "\"active\":true")
        assertEquals(200, http.send("POST", "/api/suppliers/$id/activate", token = f.token("OWNER")).statusCode())
        assertEquals(1, f.audits("ACTIVATE", "SUPPLIER", id))
        assertEquals(404, http.send("POST", "/api/suppliers/999999999/deactivate", token = f.token("MANAGER")).statusCode())
    }

    @Test
    fun `list filters by name and active flag, pages, and treats wildcards literally`() {
        val tag = uniq("ncc")
        repeat(3) { createSupplier("$tag-a$it") }
        val off = createSupplier("$tag-off")
        http.send("POST", "/api/suppliers/$off/deactivate", token = f.token("MANAGER"))

        val t = f.token("STAFF")
        assertEquals(4, count(http.send("GET", "/api/suppliers?q=$tag&size=100", token = t).body(), "name"))
        assertEquals(1, count(http.send("GET", "/api/suppliers?q=$tag&active=false", token = t).body(), "name"))
        assertEquals(3, count(http.send("GET", "/api/suppliers?q=$tag&active=true", token = t).body(), "name"))
        val p = http.send("GET", "/api/suppliers?q=$tag&size=3&page=1", token = t)
        assertEquals(1, count(p.body(), "name"))
        assertContains(p.body(), "\"totalItems\":4"); assertContains(p.body(), "\"totalPages\":2")
        assertEquals(0, count(http.send("GET", "/api/suppliers?q=%25", token = t).body(), "name"))
        assertEquals(422, http.send("GET", "/api/suppliers?size=0", token = t).statusCode())
        assertEquals(422, http.send("GET", "/api/suppliers?page=-1", token = t).statusCode())
        assertEquals(404, http.send("GET", "/api/suppliers/999999999", token = t).statusCode())
        assertEquals(200, http.send("GET", "/api/suppliers/$off", token = t).statusCode())
    }

    @Test
    fun `STAFF reads everything but cannot write, anonymous is 401, MANAGER and OWNER can write`() {
        val id = createSupplier(uniq("quyen"))
        val staff = f.token("STAFF")
        listOf("/api/suppliers", "/api/suppliers/$id", "/api/skus", "/api/locations").forEach {
            assertEquals(200, http.send("GET", it, token = staff).statusCode(), it)
        }
        val writes = listOf(
            Triple("POST", "/api/suppliers", json("name" to "x")),
            Triple("PUT", "/api/suppliers/$id", json("name" to "x")),
            Triple("POST", "/api/suppliers/$id/deactivate", null),
            Triple("POST", "/api/suppliers/$id/activate", null),
            Triple("POST", "/api/skus", json("code" to "ABC", "name" to "x", "baseUnit" to "g", "trackExpiry" to false)),
        )
        for ((m, p, b) in writes) {
            val r = http.send(m, p, b, staff)
            assertEquals(403, r.statusCode(), "$m $p")
            assertEquals("FORBIDDEN", jsonString(r.body(), "code"))
        }
        for ((m, p, b) in writes) assertEquals(401, http.send(m, p, b).statusCode(), "$m $p")
        assertEquals(401, http.send("GET", "/api/suppliers").statusCode())
        assertEquals(401, http.send("GET", "/api/skus").statusCode())
        assertEquals(401, http.send("GET", "/api/locations").statusCode())
        createSupplier(uniq("m"), role = "MANAGER")
        createSupplier(uniq("o"), role = "OWNER")
    }

    @Test
    fun `locations are read-only for every role`() {
        val t = f.token("STAFF")
        val list = http.send("GET", "/api/locations", token = t)
        assertEquals(200, list.statusCode())
        assertContains(list.body(), "MAIN")
        val id = f.admin().use { it.scalarLong("SELECT id FROM locations WHERE code = 'MAIN'") }
        val one = http.send("GET", "/api/locations/$id", token = t)
        assertEquals(200, one.statusCode())
        assertEquals("MAIN", jsonString(one.body(), "code"))
        assertEquals(404, http.send("GET", "/api/locations/999999999", token = t).statusCode())
        assertEquals(422, http.send("GET", "/api/locations?size=101", token = t).statusCode())
        assertEquals(405, http.send("POST", "/api/locations", json("code" to "X", "name" to "Y"), f.token("OWNER")).statusCode())
        assertFalse(list.body().contains("password"))
    }
}
