package com.smartinventory.catalog

import com.smartinventory.common.PageResponse
import com.smartinventory.security.AuthenticatedUser
import org.springframework.http.HttpStatus
import org.springframework.security.core.Authentication
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.PathVariable
import org.springframework.web.bind.annotation.PostMapping
import org.springframework.web.bind.annotation.PutMapping
import org.springframework.web.bind.annotation.RequestBody
import org.springframework.web.bind.annotation.RequestMapping
import org.springframework.web.bind.annotation.RequestParam
import org.springframework.web.bind.annotation.ResponseStatus
import org.springframework.web.bind.annotation.RestController

/** Nhà cung cấp. Đọc: mọi vai trò đã đăng nhập. Ghi: OWNER và MANAGER (SecurityConfig). Actor luôn lấy từ token. */
@RestController
@RequestMapping("/api/suppliers")
class SupplierController(private val service: SupplierService) {

    @GetMapping
    fun list(
        @RequestParam(required = false) q: String?,
        @RequestParam(required = false) active: Boolean?,
        @RequestParam(defaultValue = "0") page: Int,
        @RequestParam(defaultValue = "20") size: Int,
    ): PageResponse<SupplierView> = service.list(q, active, page, size)

    @GetMapping("/{id}")
    fun get(@PathVariable id: Long): SupplierView = service.get(id)

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    fun create(@RequestBody body: CreateSupplierRequest, authentication: Authentication): SupplierView =
        service.create(actor(authentication), body)

    @PutMapping("/{id}")
    fun update(@PathVariable id: Long, @RequestBody body: UpdateSupplierRequest, authentication: Authentication): SupplierView =
        service.update(actor(authentication), id, body)

    @PostMapping("/{id}/deactivate")
    fun deactivate(@PathVariable id: Long, authentication: Authentication): SupplierView = service.setActive(actor(authentication), id, false)

    @PostMapping("/{id}/activate")
    fun activate(@PathVariable id: Long, authentication: Authentication): SupplierView = service.setActive(actor(authentication), id, true)

    private fun actor(authentication: Authentication) = authentication.principal as AuthenticatedUser
}
