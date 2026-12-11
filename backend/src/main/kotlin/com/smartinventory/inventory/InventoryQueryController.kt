package com.smartinventory.inventory

import com.smartinventory.common.PageResponse
import com.smartinventory.security.AuthenticatedUser
import org.springframework.security.core.Authentication
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.RequestMapping
import org.springframework.web.bind.annotation.RequestParam
import org.springframework.web.bind.annotation.RestController

/**
 * Nhóm `/api/inventory` (3.3.3c, chỉ đọc): mọi vai trò đã đăng nhập. `unitCost` của lô chỉ OWNER, MANAGER thấy (STAFF nhận null).
 * `GET /api/inventory/stock` (tồn theo SKU), `/lots` (lô và số dư, FEFO), `/movements` (sổ cái; cần ít nhất một điều kiện lọc).
 */
@RestController
@RequestMapping("/api/inventory")
class InventoryQueryController(private val service: InventoryQueryService) {

    @GetMapping("/stock")
    fun stock(
        @RequestParam(required = false) q: String?,
        @RequestParam(required = false) category: String?,
        @RequestParam(required = false) active: String?,
        @RequestParam(required = false) belowMin: String?,
        @RequestParam(required = false) hasStock: String?,
        @RequestParam(required = false) supplierId: String?,
        @RequestParam(required = false) page: String?,
        @RequestParam(required = false) size: String?,
    ): PageResponse<StockItem> = service.stock(InventoryQueryParser.stock(q, category, active, belowMin, hasStock, supplierId, page, size))

    @GetMapping("/lots")
    fun lots(
        @RequestParam(required = false) skuId: String?,
        @RequestParam(required = false) status: String?,
        @RequestParam(required = false) hasStock: String?,
        @RequestParam(required = false) from: String?,
        @RequestParam(required = false) to: String?,
        @RequestParam(required = false) page: String?,
        @RequestParam(required = false) size: String?,
        authentication: Authentication,
    ): PageResponse<LotItem> {
        val viewer = (authentication.principal as AuthenticatedUser).role
        return service.lots(InventoryQueryParser.lots(skuId, status, hasStock, from, to, page, size), viewer)
    }

    @GetMapping("/movements")
    fun movements(
        @RequestParam(required = false) skuId: String?,
        @RequestParam(required = false) lotId: String?,
        @RequestParam(required = false) documentId: String?,
        @RequestParam(required = false) type: String?,
        @RequestParam(required = false) from: String?,
        @RequestParam(required = false) to: String?,
        @RequestParam(required = false) page: String?,
        @RequestParam(required = false) size: String?,
    ): PageResponse<MovementItem> = service.movements(InventoryQueryParser.movements(skuId, lotId, documentId, type, from, to, page, size))
}
