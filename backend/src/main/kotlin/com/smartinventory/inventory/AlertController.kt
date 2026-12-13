package com.smartinventory.inventory

import com.smartinventory.common.PageResponse
import com.smartinventory.security.AuthenticatedUser
import org.springframework.security.core.Authentication
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.RequestMapping
import org.springframework.web.bind.annotation.RequestParam
import org.springframework.web.bind.annotation.RestController

/** `GET /api/alerts` (3.5.1, chỉ đọc): mọi vai trò đã đăng nhập (BA mục 2: xem tồn, cảnh báo). Không có giá nhập. */
@RestController
@RequestMapping("/api/alerts")
class AlertController(private val service: AlertService) {

    @GetMapping
    fun list(
        @RequestParam(required = false) type: String?,
        @RequestParam(required = false) skuId: String?,
        @RequestParam(required = false) category: String?,
        @RequestParam(required = false) page: String?,
        @RequestParam(required = false) size: String?,
        authentication: Authentication,
    ): PageResponse<AlertItem> {
        val viewer = (authentication.principal as AuthenticatedUser).role
        return service.list(AlertQueryParser.parse(type, skuId, category, page, size), viewer)
    }
}
