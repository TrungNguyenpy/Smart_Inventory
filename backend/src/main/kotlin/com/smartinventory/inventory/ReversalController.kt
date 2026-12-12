package com.smartinventory.inventory

import com.smartinventory.security.AuthenticatedUser
import org.springframework.http.HttpStatus
import org.springframework.http.ResponseEntity
import org.springframework.security.core.Authentication
import org.springframework.web.bind.annotation.PathVariable
import org.springframework.web.bind.annotation.PostMapping
import org.springframework.web.bind.annotation.RequestBody
import org.springframework.web.bind.annotation.RequestMapping
import org.springframework.web.bind.annotation.RestController
import java.net.URI

/**
 * Đảo phiếu (3.4.1). Chỉ OWNER, MANAGER (SecurityConfig; đọc lại quyền sau khi chờ khóa trong service).
 * Tạo yêu cầu: 201 + `Location` (phiếu REVERSAL ở DRAFT). Duyệt: 200 (phiếu đảo POSTED, phiếu gốc REVERSED).
 * Gửi lại cùng requestId, actor và nội dung: 200 + `Idempotent-Replayed: true`.
 */
@RestController
@RequestMapping("/api/reversals")
class ReversalController(private val service: ReversalService) {

    @PostMapping
    fun request(@RequestBody body: ReversalRequest, authentication: Authentication): ResponseEntity<DocumentView> {
        val o = service.request(authentication.principal as AuthenticatedUser, body)
        if (o.replayed) return ResponseEntity.ok().header("Idempotent-Replayed", "true").body(o.document)
        return ResponseEntity.status(HttpStatus.CREATED).location(URI.create("/api/documents/${o.document.id}")).body(o.document)
    }

    @PostMapping("/{id}/approve")
    fun approve(@PathVariable id: Long, @RequestBody body: ReversalApproveRequest, authentication: Authentication): ResponseEntity<DocumentView> {
        val o = service.approve(authentication.principal as AuthenticatedUser, id, body)
        val b = ResponseEntity.ok()
        if (o.replayed) b.header("Idempotent-Replayed", "true")
        return b.body(o.document)
    }
}

/**
 * Hủy phiếu DRAFT dùng chung cho mọi loại chứng từ (D6): người tạo hoặc MANAGER trở lên, bắt buộc lý do. 200 + phiếu sau khi hủy;
 * hủy lại phiếu đã CANCELLED: 200 + `Idempotent-Replayed: true`, không ghi audit lần hai.
 */
@RestController
@RequestMapping("/api/documents")
class DocumentCancelController(private val service: DocumentCancelService) {

    @PostMapping("/{id}/cancel")
    fun cancel(@PathVariable id: Long, @RequestBody body: CancelRequest, authentication: Authentication): ResponseEntity<DocumentView> {
        val o = service.cancel(authentication.principal as AuthenticatedUser, id, body)
        val b = ResponseEntity.ok()
        if (o.replayed) b.header("Idempotent-Replayed", "true")
        return b.body(o.document)
    }
}
