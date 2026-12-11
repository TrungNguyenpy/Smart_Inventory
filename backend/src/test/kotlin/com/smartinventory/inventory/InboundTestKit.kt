package com.smartinventory.inventory

import com.smartinventory.support.ApiFixture
import com.smartinventory.support.json
import com.smartinventory.support.jsonLong
import com.smartinventory.support.scalarLong
import java.net.http.HttpResponse
import java.util.UUID
import java.util.concurrent.atomic.AtomicInteger

/** SKU test: đơn vị gốc `ml` (factor 1) và `thung` = 12000 ml. */
class TestSku(val id: Long, val code: String, val baseUnit: Long, val box: Long)

/** Dựng SKU, dòng và body cho các IT nhập kho. Mỗi test dùng SKU riêng nên độc lập thứ tự và không cần dọn dữ liệu. */
/** Bộ đếm chung cho cả JVM test: JUnit tạo một instance lớp test cho MỖI test nên bộ đếm theo instance sẽ lặp lại mã SKU (SKU_CODE_TAKEN, lỗi chập chờn). */
private val skuSeq = AtomicInteger()

class InboundKit(private val f: ApiFixture) {

    fun sku(trackExpiry: Boolean = true, active: Boolean = true): TestSku {
        val code = "IB${skuSeq.incrementAndGet()}X${System.nanoTime() % 1_000_000}"
        val r = f.http.send("POST", "/api/skus", json("code" to code, "name" to "Nguyên liệu $code", "baseUnit" to "ml", "trackExpiry" to trackExpiry), f.token("MANAGER"))
        check(r.statusCode() == 201) { r.body() }
        val id = jsonLong(r.body(), "id")
        val u = f.http.send("POST", "/api/skus/$id/units", json("code" to "thung", "factor" to 12000), f.token("MANAGER"))
        check(u.statusCode() == 201) { u.body() }
        val base = f.admin().use { it.scalarLong("SELECT id FROM sku_units WHERE sku_id = ? AND factor = 1", id) }
        val box = f.admin().use { it.scalarLong("SELECT id FROM sku_units WHERE sku_id = ? AND code = 'thung'", id) }
        if (!active) f.admin().use { c -> c.prepareStatement("UPDATE skus SET is_active = false WHERE id = ?").use { it.setLong(1, id); it.executeUpdate() } }
        return TestSku(id, code, base, box)
    }

    fun line(s: TestSku, qty: Number = 1, unit: Long = s.box, lot: String? = null, exp: String? = null, cost: Number? = null): String =
        json("skuId" to s.id, "unitId" to unit, "enteredQty" to qty, "lotCode" to lot, "expiryDate" to exp, "unitCost" to cost)

    fun body(vararg lines: String, rid: UUID = UUID.randomUUID(), extra: Map<String, Any?> = emptyMap()): String {
        val head = json("requestId" to rid.toString(), *extra.map { it.key to it.value }.toTypedArray())
        return head.dropLast(1) + ",\"lines\":[" + lines.joinToString(",") + "]}"
    }

    fun post(role: String, path: String, body: String): HttpResponse<String> = f.http.send("POST", path, body, f.token(role))

    fun balance(s: TestSku): Long = f.admin().use { it.scalarLong("SELECT coalesce(sum(quantity), 0) FROM stock_balances WHERE sku_id = ?", s.id) }
    fun movements(s: TestSku): Long = f.admin().use { it.scalarLong("SELECT count(*) FROM stock_movements WHERE sku_id = ?", s.id) }
    fun docs(): Long = f.admin().use { it.scalarLong("SELECT count(*) FROM documents") }
}
