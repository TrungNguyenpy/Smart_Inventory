package com.smartinventory.inventory

import com.smartinventory.common.PageResponse
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.PathVariable
import org.springframework.web.bind.annotation.RequestMapping
import org.springframework.web.bind.annotation.RequestParam
import org.springframework.web.bind.annotation.RestController

/** Gợi ý nhập (3.5.2, chỉ đọc): OWNER, MANAGER (QĐ9, chặn ở `SecurityConfig`). Không có giá nhập. */
@RestController
@RequestMapping("/api/replenishment/suggestions")
class ReplenishmentController(private val service: ReplenishmentService) {

    @GetMapping
    fun list(
        @RequestParam(required = false) needsOrder: String?,
        @RequestParam(required = false) supplierId: String?,
        @RequestParam(required = false) category: String?,
        @RequestParam(required = false) q: String?,
        @RequestParam(required = false) page: String?,
        @RequestParam(required = false) size: String?,
    ): PageResponse<Suggestion> = service.list(ReplenishmentQueryParser.parse(needsOrder, supplierId, category, q, page, size))

    @GetMapping("/{skuId}")
    fun detail(@PathVariable skuId: Long): SuggestionDetail = service.detail(skuId)
}
