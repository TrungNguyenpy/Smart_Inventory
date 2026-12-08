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

/** SKU và đơn vị. Đọc: mọi vai trò đã đăng nhập (D5). Ghi: OWNER và MANAGER (SecurityConfig). Actor luôn lấy từ token. */
@RestController
@RequestMapping("/api/skus")
class SkuController(private val service: SkuService) {

    @GetMapping
    fun list(
        @RequestParam(required = false) q: String?,
        @RequestParam(required = false) category: String?,
        @RequestParam(required = false) active: Boolean?,
        @RequestParam(required = false) supplierId: Long?,
        @RequestParam(defaultValue = "0") page: Int,
        @RequestParam(defaultValue = "20") size: Int,
    ): PageResponse<SkuListItem> = service.list(q, category, active, supplierId, page, size)

    @GetMapping("/{id}")
    fun get(@PathVariable id: Long): SkuDetail = service.get(id)

    @GetMapping("/{id}/units")
    fun units(@PathVariable id: Long): List<UnitView> = service.unitsOf(id)

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    fun create(@RequestBody body: CreateSkuRequest, authentication: Authentication): SkuDetail = service.create(actor(authentication), body)

    @PutMapping("/{id}")
    fun update(@PathVariable id: Long, @RequestBody body: UpdateSkuRequest, authentication: Authentication): SkuDetail =
        service.update(actor(authentication), id, body)

    @PostMapping("/{id}/deactivate")
    fun deactivate(@PathVariable id: Long, authentication: Authentication): SkuDetail = service.setActive(actor(authentication), id, false)

    @PostMapping("/{id}/activate")
    fun activate(@PathVariable id: Long, authentication: Authentication): SkuDetail = service.setActive(actor(authentication), id, true)

    @PostMapping("/{id}/units")
    @ResponseStatus(HttpStatus.CREATED)
    fun addUnit(@PathVariable id: Long, @RequestBody body: AddUnitRequest, authentication: Authentication): SkuDetail =
        service.addUnit(actor(authentication), id, body)

    private fun actor(authentication: Authentication) = authentication.principal as AuthenticatedUser
}
