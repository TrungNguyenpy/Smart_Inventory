package com.smartinventory.inventory

import com.smartinventory.security.AuthenticatedUser
import org.springframework.http.HttpStatus
import org.springframework.http.ResponseEntity
import org.springframework.security.core.Authentication
import org.springframework.web.bind.annotation.PostMapping
import org.springframework.web.bind.annotation.RequestBody
import org.springframework.web.bind.annotation.RequestMapping
import org.springframework.web.bind.annotation.RestController
import java.net.URI

/**
 * Hủy hàng (3.3.3a). Mọi vai trò được hủy; không có quyền hay lý do FEFO override. Lần đầu: 201 + `Location`.
 * Gửi lại cùng requestId, actor và nội dung: 200 + `Idempotent-Replayed: true`.
 */
@RestController
@RequestMapping("/api/wastes")
class WasteController(private val service: WasteService, private val preview: WastePreviewService) {

    @PostMapping("/preview")
    fun preview(@RequestBody body: WastePreviewRequest): WastePreview = preview.preview(body)

    @PostMapping
    fun waste(@RequestBody body: WasteRequest, authentication: Authentication): ResponseEntity<DocumentView> {
        val o = service.submit(authentication.principal as AuthenticatedUser, body)
        if (o.replayed) return ResponseEntity.ok().header("Idempotent-Replayed", "true").body(o.document)
        return ResponseEntity.status(HttpStatus.CREATED).location(URI.create("/api/documents/${o.document.id}")).body(o.document)
    }
}
