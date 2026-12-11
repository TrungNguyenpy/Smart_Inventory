package com.smartinventory.inventory

import com.smartinventory.common.PageResponse
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.RequestMapping
import org.springframework.web.bind.annotation.RequestParam
import org.springframework.web.bind.annotation.RestController

/**
 * `GET /api/documents` (3.3.3b): mọi vai trò đã đăng nhập. Danh sách không chứa giá nhập nên không ẩn trường theo vai trò.
 * `type` và `status` nhận nhiều giá trị phân tách bằng dấu phẩy. Sắp xếp cố định `occurred_at DESC, id DESC`.
 */
@RestController
@RequestMapping("/api/documents")
class DocumentListController(private val service: DocumentListService) {

    @GetMapping
    fun list(
        @RequestParam(required = false) type: String?,
        @RequestParam(required = false) status: String?,
        @RequestParam(required = false) from: String?,
        @RequestParam(required = false) to: String?,
        @RequestParam(required = false) skuId: String?,
        @RequestParam(required = false) lotId: String?,
        @RequestParam(required = false) createdBy: String?,
        @RequestParam(required = false) page: String?,
        @RequestParam(required = false) size: String?,
    ): PageResponse<DocumentListItem> =
        service.list(DocumentListParser.parse(type, status, from, to, skuId, lotId, createdBy, page, size))
}
