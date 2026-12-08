package com.smartinventory.user

import com.smartinventory.common.PageResponse
import com.smartinventory.security.AuthenticatedUser
import jakarta.validation.Valid
import org.springframework.http.HttpStatus
import org.springframework.security.core.Authentication
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.PatchMapping
import org.springframework.web.bind.annotation.PathVariable
import org.springframework.web.bind.annotation.PostMapping
import org.springframework.web.bind.annotation.PutMapping
import org.springframework.web.bind.annotation.RequestBody
import org.springframework.web.bind.annotation.RequestMapping
import org.springframework.web.bind.annotation.RequestParam
import org.springframework.web.bind.annotation.ResponseStatus
import org.springframework.web.bind.annotation.RestController

/**
 * Quản lý người dùng. Quyền: chỉ OWNER (SecurityConfig chặn các đường dưới /api/users cho vai trò khác, và UserAdminLock đọc lại actor
 * sau khi lấy khóa). Actor luôn là người dùng đã xác thực, không bao giờ lấy từ body.
 */
@RestController
@RequestMapping("/api/users")
class UserAdminController(private val service: UserAdminService) {

    @GetMapping
    fun list(
        @RequestParam(required = false) q: String?,
        @RequestParam(required = false) role: String?,
        @RequestParam(required = false) active: Boolean?,
        @RequestParam(defaultValue = "0") page: Int,
        @RequestParam(defaultValue = "20") size: Int,
    ): PageResponse<UserDetail> = service.list(q, role, active, page, size)

    @GetMapping("/{id}")
    fun get(@PathVariable id: Long): UserDetail = service.get(id)

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    fun create(@Valid @RequestBody body: CreateUserRequest, authentication: Authentication): UserDetail =
        service.create(actor(authentication), body)

    @PatchMapping("/{id}")
    fun update(@PathVariable id: Long, @Valid @RequestBody body: UpdateUserRequest, authentication: Authentication): UserDetail =
        service.updateFullName(actor(authentication), id, body)

    @PutMapping("/{id}/role")
    fun changeRole(@PathVariable id: Long, @Valid @RequestBody body: ChangeRoleRequest, authentication: Authentication): UserDetail =
        service.changeRole(actor(authentication), id, body)

    @PostMapping("/{id}/deactivate")
    fun deactivate(@PathVariable id: Long, authentication: Authentication): UserDetail = service.deactivate(actor(authentication), id)

    @PostMapping("/{id}/activate")
    fun activate(@PathVariable id: Long, authentication: Authentication): UserDetail = service.activate(actor(authentication), id)

    @PostMapping("/{id}/reset-password")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    fun resetPassword(@PathVariable id: Long, @Valid @RequestBody body: ResetPasswordRequest, authentication: Authentication) {
        service.resetPassword(actor(authentication), id, body)
    }

    private fun actor(authentication: Authentication) = authentication.principal as AuthenticatedUser
}
