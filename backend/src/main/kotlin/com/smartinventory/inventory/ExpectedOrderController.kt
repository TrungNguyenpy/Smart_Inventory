package com.smartinventory.inventory

import com.smartinventory.common.PageResponse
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
 * Đơn đã đặt (3.5.3a). Đọc: mọi vai trò. Tạo, dời ngày, đóng: OWNER, MANAGER (`SecurityConfig`, service kiểm lại sau khi chờ khóa).
 * Lệnh không ghi gì (gửi lại) trả 200 + `Idempotent-Replayed: true`.
 */
@RestController
@RequestMapping("/api/expected-orders")
class ExpectedOrderController(private val service: ExpectedOrderService) {

    @GetMapping
    fun list(
        @RequestParam(required = false) status: String?,
        @RequestParam(required = false) skuId: String?,
        @RequestParam(required = false) overdue: String?,
        @RequestParam(required = false) page: String?,
        @RequestParam(required = false) size: String?,
    ): PageResponse<ExpectedOrderView> = service.list(ExpectedOrderParser.parseQuery(status, skuId, overdue, page, size))

    @GetMapping("/{id}")
    fun get(@PathVariable id: Long): ExpectedOrderView = service.get(id)

    @PostMapping
    fun create(@RequestBody body: ExpectedOrderRequest, authentication: Authentication): ResponseEntity<ExpectedOrderView> {
        val o = service.create(authentication.principal as AuthenticatedUser, body)
        if (o.replayed) return respond(o)
        return ResponseEntity.status(HttpStatus.CREATED).location(URI.create("/api/expected-orders/${o.order.id}")).body(o.order)
    }

    @PostMapping("/{id}/reschedule")
    fun reschedule(@PathVariable id: Long, @RequestBody body: RescheduleRequest, authentication: Authentication): ResponseEntity<ExpectedOrderView> =
        respond(service.reschedule(authentication.principal as AuthenticatedUser, id, body))

    @PostMapping("/{id}/close")
    fun close(@PathVariable id: Long, authentication: Authentication): ResponseEntity<ExpectedOrderView> =
        respond(service.close(authentication.principal as AuthenticatedUser, id))

    private fun respond(o: ExpectedOrderOutcome): ResponseEntity<ExpectedOrderView> {
        val b = ResponseEntity.ok()
        if (o.replayed) b.header("Idempotent-Replayed", "true")
        return b.body(o.order)
    }
}
