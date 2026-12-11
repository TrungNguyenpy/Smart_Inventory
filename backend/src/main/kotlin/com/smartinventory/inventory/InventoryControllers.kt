package com.smartinventory.inventory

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
import org.springframework.web.bind.annotation.RestController
import java.net.URI

/**
 * Nhập kho và tồn đầu kỳ (3.3.1). Actor luôn lấy từ token, không nhận từ client.
 * Lần đầu: 201 + `Location`. Gửi lại cùng requestId, cùng actor, loại phiếu và nội dung: 200 + `Idempotent-Replayed: true`.
 * `/api/openings` chỉ OWNER và MANAGER (SecurityConfig, và đọc lại quyền sau khi chờ khóa trong service).
 */
@RestController
@RequestMapping("/api")
class InboundController(private val service: InboundService, private val preview: InboundPreviewService) {

    @PostMapping("/receipts/preview")
    fun previewReceipt(@RequestBody body: PreviewRequest): ReceiptPreview = preview.preview(body)

    @PostMapping("/receipts")
    fun receipt(@RequestBody body: InboundRequest, authentication: Authentication): ResponseEntity<DocumentView> =
        respond(service.submit(actor(authentication), InboundType.RECEIPT, body))

    @PostMapping("/openings")
    fun opening(@RequestBody body: InboundRequest, authentication: Authentication): ResponseEntity<DocumentView> =
        respond(service.submit(actor(authentication), InboundType.OPENING, body))

    private fun respond(o: CommandOutcome): ResponseEntity<DocumentView> {
        if (o.replayed) return ResponseEntity.ok().header("Idempotent-Replayed", "true").body(o.document)
        return ResponseEntity.status(HttpStatus.CREATED).location(URI.create("/api/documents/${o.document.id}")).body(o.document)
    }

    private fun actor(authentication: Authentication) = authentication.principal as AuthenticatedUser
}

/** Xem chi tiết phiếu: mọi vai trò đã đăng nhập; giá nhập chỉ OWNER và MANAGER. Danh sách: DocumentListController (3.3.3b). */
@RestController
@RequestMapping("/api/documents")
class DocumentController(private val reader: DocumentReader) {

    @GetMapping("/{id}")
    fun get(@PathVariable id: Long, authentication: Authentication): DocumentView {
        val viewer = (authentication.principal as AuthenticatedUser).role
        return reader.find(id, viewer) ?: throw Problems.notFound("phiếu")
    }
}
