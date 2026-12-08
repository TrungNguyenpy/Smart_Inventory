package com.smartinventory.audit

import org.springframework.jdbc.core.simple.JdbcClient
import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Propagation
import org.springframework.transaction.annotation.Transactional

/** Tên đối tượng và hành động trong audit_log (action là động từ ngắn, entity_type xác định đối tượng). */
object AuditEntity {
    const val USER = "USER"
    const val SUPPLIER = "SUPPLIER"
    const val SKU = "SKU"
}

object AuditAction {
    const val BOOTSTRAP = "BOOTSTRAP"
    const val CHANGE_PASSWORD = "CHANGE_PASSWORD"
    const val CREATE = "CREATE"
    const val UPDATE = "UPDATE"
    const val CHANGE_ROLE = "CHANGE_ROLE"
    const val DEACTIVATE = "DEACTIVATE"
    const val ACTIVATE = "ACTIVATE"
    const val RESET_PASSWORD = "RESET_PASSWORD"
    const val ADD_UNIT = "ADD_UNIT"
}

/**
 * Ghi `audit_log` (smartinv_app chỉ có SELECT, INSERT; trigger chặn UPDATE/DELETE).
 * Bắt buộc gọi trong một transaction đang chạy (MANDATORY): audit và thao tác nghiệp vụ cùng commit hoặc cùng rollback.
 * Nếu INSERT audit lỗi thì ngoại lệ lan ra và nghiệp vụ rollback.
 * Không bao giờ đưa mật khẩu, password_hash, JWT hay secret vào [detail] (người gọi chịu trách nhiệm, có test quét).
 */
@Service
class AuditService(private val jdbc: JdbcClient) {

    @Transactional(propagation = Propagation.MANDATORY)
    fun record(actorId: Long, action: String, entityType: String, entityId: Long, detail: Map<String, Any?> = emptyMap()) {
        jdbc.sql(
            "INSERT INTO audit_log(actor_id, action, entity_type, entity_id, detail) VALUES (:actor, :action, :type, :entity, CAST(:detail AS jsonb))",
        )
            .param("actor", actorId)
            .param("action", action)
            .param("type", entityType)
            .param("entity", entityId)
            .param("detail", MiniJson.write(detail))
            .update()
    }
}
