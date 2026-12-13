package com.smartinventory.audit

import com.smartinventory.common.PageResponse
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.RequestMapping
import org.springframework.web.bind.annotation.RequestParam
import org.springframework.web.bind.annotation.RestController

/** `GET /api/audit-logs` (3.5.4a): chỉ OWNER, MANAGER (SecurityConfig). Không có API ghi, sửa hay xóa nhật ký. */
@RestController
@RequestMapping("/api/audit-logs")
class AuditLogController(private val service: AuditLogService) {

    @GetMapping
    fun list(
        @RequestParam(required = false) from: String?,
        @RequestParam(required = false) to: String?,
        @RequestParam(required = false) actorId: String?,
        @RequestParam(required = false) action: String?,
        @RequestParam(required = false) entityType: String?,
        @RequestParam(required = false) entityId: String?,
        @RequestParam(required = false) page: String?,
        @RequestParam(required = false) size: String?,
    ): PageResponse<AuditItem> = service.list(AuditLogParser.parse(from, to, actorId, action, entityType, entityId, page, size))
}
