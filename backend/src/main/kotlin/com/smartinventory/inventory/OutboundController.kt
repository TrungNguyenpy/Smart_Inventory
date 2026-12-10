package com.smartinventory.inventory

import org.springframework.http.HttpStatus
import org.springframework.http.ResponseEntity
import org.springframework.security.core.Authentication
import org.springframework.web.bind.annotation.PostMapping
import org.springframework.web.bind.annotation.RequestBody
import org.springframework.web.bind.annotation.RequestMapping
import org.springframework.web.bind.annotation.RestController
import com.smartinventory.security.AuthenticatedUser
import java.net.URI

/**
 * Xuất kho (3.3.2). Mọi vai trò được xuất; chỉ định lô (ghi đè FEFO) cần MANAGER trở lên và được kiểm tra lại sau khi chờ khóa trong service.
 * Lần đầu: 201 + `Location`. Gửi lại cùng requestId, actor và nội dung: 200 + `Idempotent-Replayed: true`.
 */
@RestController
@RequestMapping("/api/issues")
class OutboundController(private val service: OutboundService, private val preview: OutboundPreviewService) {

    @PostMapping("/preview")
    fun preview(@RequestBody body: IssuePreviewRequest, authentication: Authentication): IssuePreview =
        preview.preview((authentication.principal as AuthenticatedUser).role, body)

    @PostMapping
    fun issue(@RequestBody body: IssueRequest, authentication: Authentication): ResponseEntity<DocumentView> {
        val o = service.submit(authentication.principal as AuthenticatedUser, body)
        if (o.replayed) return ResponseEntity.ok().header("Idempotent-Replayed", "true").body(o.document)
        return ResponseEntity.status(HttpStatus.CREATED).location(URI.create("/api/documents/${o.document.id}")).body(o.document)
    }
}
