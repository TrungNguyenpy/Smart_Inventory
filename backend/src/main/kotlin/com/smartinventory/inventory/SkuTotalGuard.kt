package com.smartinventory.inventory

import com.smartinventory.error.ApiException
import org.springframework.http.HttpStatus
import org.springframework.jdbc.core.simple.JdbcClient
import org.springframework.stereotype.Component
import org.springframework.transaction.annotation.Propagation
import org.springframework.transaction.annotation.Transactional
import java.math.BigDecimal
import java.math.BigInteger

/**
 * S3 (4.5S): tổng tồn của MỘT SKU (cộng mọi lô) phải <= Long.MAX_VALUE đơn vị gốc, vì các truy vấn tồn kho và cảnh báo ép tổng này về bigint
 * (`InventoryQueryService.STOCK_CTE`). Một SKU vượt giới hạn làm hỏng danh sách tồn và cảnh báo của TẤT CẢ SKU.
 *
 * Mọi đường làm TĂNG tồn (nhập, tồn đầu và import tồn đầu qua cùng đường; đảo phiếu xuất/hủy; điều chỉnh kiểm kê) gọi [requireRoom] SAU khi đã
 * giữ khóa SKU (`FOR NO KEY UPDATE`, cùng khóa `post_document` dùng) và TRƯỚC khi ghi bất cứ dòng nào. Vì mọi người ghi cùng SKU đều qua khóa
 * này nên tổng đọc ra là tổng thật tại lúc ghi: hai lệnh đồng thời không cùng "vừa đủ chỗ" được. Tổng đúng bằng Long.MAX vẫn hợp lệ.
 * Tính bằng BigInteger/numeric nên bản thân phép kiểm không tràn.
 */
@Component
class SkuTotalGuard(private val jdbc: JdbcClient) {

    /** [increases]: SKU -> mức tăng ròng (đơn vị gốc). Mức <= 0 bỏ qua. Ném 422 STOCK_TOTAL_OVERFLOW nếu có SKU vượt giới hạn; không ghi gì. */
    @Transactional(propagation = Propagation.MANDATORY)
    fun requireRoom(increases: Map<Long, BigInteger>) {
        val positive = increases.filterValues { it.signum() > 0 }
        if (positive.isEmpty()) return
        val current = jdbc.sql("SELECT sku_id, sum(quantity) AS q FROM stock_balances WHERE sku_id IN (:ids) GROUP BY sku_id")
            .param("ids", positive.keys.sorted())
            .query { rs, _ -> rs.getLong("sku_id") to (rs.getBigDecimal("q") ?: BigDecimal.ZERO).toBigInteger() }
            .list().toMap()
        val over = positive.entries.sortedBy { it.key }.filter { (id, add) -> (current[id] ?: BigInteger.ZERO).add(add) > MAX }
        if (over.isEmpty()) return
        val codes = jdbc.sql("SELECT id, code FROM skus WHERE id IN (:ids)").param("ids", over.map { it.key })
            .query { rs, _ -> rs.getLong("id") to rs.getString("code") }.list().toMap()
        throw ApiException(
            HttpStatus.UNPROCESSABLE_CONTENT, CODE, "Tổng tồn vượt giới hạn",
            "Tổng tồn của SKU sau thao tác vượt $MAX_TEXT đơn vị gốc. Không có gì được ghi; kiểm tra lại số lượng và đơn vị.",
            extras = mapOf(
                "items" to over.map { (id, add) ->
                    mapOf("skuId" to id, "skuCode" to codes[id], "currentQty" to (current[id] ?: BigInteger.ZERO).toString(), "addQty" to add.toString(), "maxQty" to MAX_TEXT)
                },
            ),
        )
    }

    companion object {
        const val CODE = "STOCK_TOTAL_OVERFLOW"
        val MAX: BigInteger = BigInteger.valueOf(Long.MAX_VALUE)
        const val MAX_TEXT = "9223372036854775807"
    }
}
