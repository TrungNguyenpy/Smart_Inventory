package com.smartinventory.inventory

import com.smartinventory.common.PageResponse
import com.smartinventory.error.Problems
import com.smartinventory.security.AuthenticatedUser
import org.springframework.http.HttpStatus
import org.springframework.http.ResponseEntity
import org.springframework.security.core.Authentication
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.PathVariable
import org.springframework.web.bind.annotation.PostMapping
import org.springframework.web.bind.annotation.RequestBody
import org.springframework.web.bind.annotation.RequestMapping
import org.springframework.web.bind.annotation.RequestParam
import org.springframework.web.bind.annotation.RestController
import java.net.URI

/**
 * Kiểm kê (3.4.2). Tạo đợt: OWNER, MANAGER (SecurityConfig; đọc lại quyền sau khi chờ khóa trong service). Ghi số đếm và xem: mọi vai trò
 * đã đăng nhập (STAFF thấy cả tồn hệ thống và độ lệch). Hủy đợt DRAFT dùng `POST /api/documents/{id}/cancel` của 3.4.1.
 * Tạo đợt và ghi số đếm lần đầu: 201 + `Location`; gửi lại cùng requestId, actor và nội dung: 200 + `Idempotent-Replayed: true`.
 */
@RestController
@RequestMapping("/api/stocktakes")
class StocktakeController(private val service: StocktakeService, private val reader: StocktakeReader) {

    @PostMapping
    fun create(@RequestBody body: StocktakeCreateRequest, authentication: Authentication): ResponseEntity<StocktakeView> {
        val o = service.create(authentication.principal as AuthenticatedUser, body)
        if (o.replayed) return ResponseEntity.ok().header("Idempotent-Replayed", "true").body(o.view)
        return ResponseEntity.status(HttpStatus.CREATED).location(URI.create("/api/stocktakes/${o.view.id}")).body(o.view)
    }

    @GetMapping("/{id}")
    fun get(
        @PathVariable id: Long,
        @RequestParam(required = false) counted: String?,
        @RequestParam(required = false) skuId: String?,
        @RequestParam(required = false) hasVariance: String?,
        @RequestParam(required = false) page: String?,
        @RequestParam(required = false) size: String?,
    ): StocktakeView {
        val q = StocktakeRequestParser.parseView(counted, skuId, hasVariance, page, size)
        return reader.view(id, q) ?: throw Problems.notFound("phiếu kiểm kê")
    }

    @PostMapping("/{id}/counts")
    fun count(@PathVariable id: Long, @RequestBody body: StocktakeCountRequest, authentication: Authentication): ResponseEntity<StocktakeCountView> {
        val o = service.count(authentication.principal as AuthenticatedUser, id, body)
        if (o.replayed) return ResponseEntity.ok().header("Idempotent-Replayed", "true").body(o.count)
        return ResponseEntity.status(HttpStatus.CREATED).body(o.count)
    }

    /** Duyệt và ghi sổ chênh lệch (OWNER, MANAGER; người từng đếm bị 403). 200 cả lần đầu lẫn gửi lại; gửi lại có `Idempotent-Replayed: true`. */
    @PostMapping("/{id}/approve")
    fun approve(@PathVariable id: Long, @RequestBody body: StocktakeApproveRequest, authentication: Authentication): ResponseEntity<StocktakeApprovalView> {
        val o = service.approve(authentication.principal as AuthenticatedUser, id, body)
        if (o.replayed) return ResponseEntity.ok().header("Idempotent-Replayed", "true").body(o.view)
        return ResponseEntity.ok(o.view)
    }

    @GetMapping("/{id}/counts")
    fun history(
        @PathVariable id: Long,
        @RequestParam(required = false) lotId: String?,
        @RequestParam(required = false) page: String?,
        @RequestParam(required = false) size: String?,
    ): PageResponse<StocktakeCountView> {
        val q = StocktakeRequestParser.parseHistory(lotId, page, size)
        return reader.history(id, q) ?: throw Problems.notFound("phiếu kiểm kê")
    }
}
