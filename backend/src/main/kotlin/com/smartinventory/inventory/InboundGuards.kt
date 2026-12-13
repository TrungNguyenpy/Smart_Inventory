package com.smartinventory.inventory

import com.smartinventory.error.ApiException
import com.smartinventory.security.AuthenticatedUser
import com.smartinventory.user.Role
import org.springframework.http.HttpStatus
import org.springframework.jdbc.core.simple.JdbcClient
import org.springframework.stereotype.Component
import org.springframework.transaction.annotation.Propagation
import org.springframework.transaction.annotation.Transactional
import java.util.UUID

/**
 * Đọc lại actor TRONG transaction nghiệp vụ, sau khi đã chờ khóa (khóa request_id, khóa SKU). Trong lúc chờ, tài khoản có thể đã bị
 * khóa hoặc hạ quyền: không hoạt động -> 401, thiếu quyền -> 403. Quyền dùng cho quyết định là quyền đọc lại, không phải quyền ở token.
 */
@Component
class ActorGuard(private val jdbc: JdbcClient) {
    @Transactional(propagation = Propagation.MANDATORY)
    fun reload(actorId: Long): AuthenticatedUser {
        val u = jdbc.sql("SELECT id, username, full_name, role, is_active FROM app_users WHERE id = :id")
            .param("id", actorId)
            .query { rs, _ ->
                val active = rs.getBoolean("is_active")
                if (!active) null else AuthenticatedUser(rs.getLong("id"), rs.getString("username"), rs.getString("full_name"), Role.parse(rs.getString("role")))
            }
            .optional()
            .orElse(null)
        return u ?: throw ApiException(HttpStatus.UNAUTHORIZED, "UNAUTHENTICATED", "Chưa xác thực", "Tài khoản không còn hoạt động.")
    }

    fun requireRole(user: AuthenticatedUser, vararg allowed: Role) {
        if (user.role !in allowed) {
            throw ApiException(HttpStatus.FORBIDDEN, "PERMISSION_DENIED", "Không đủ quyền thực hiện", "Vai trò hiện tại không được thực hiện thao tác này.")
        }
    }
}

/** Khóa idempotency đã lưu cho một request_id. */
class StoredKey(val documentId: Long, val actorId: Long, val payloadHash: String, val docType: String)

/**
 * Idempotency của nghiệp vụ ghi sổ (docs/04, docs/02 "Ghi sổ"):
 * - [lock]: khóa tư vấn theo request_id (theo transaction) làm request trùng chạy song song xếp hàng; bên sau tra thấy kết quả của bên trước
 *   thay vì tạo lô/phiếu rồi bị SI409 hoặc 23505.
 * - [verify]: gửi lại chỉ được trả kết quả cũ khi CÙNG actor, CÙNG loại phiếu và CÙNG payload_hash; ngược lại 409 IDEMPOTENCY_CONFLICT.
 */
@Component
class IdempotencyService(private val jdbc: JdbcClient) {
    @Transactional(propagation = Propagation.MANDATORY)
    fun lock(requestId: UUID) {
        jdbc.sql("SELECT pg_advisory_xact_lock(hashtextextended(:k, 0))").param("k", lockKey(requestId)).query { _, _ -> 1 }.list()
    }

    /**
     * Khóa idempotency của request_id. Idempotency chéo với kiểm kê (3.4.2): requestId của một lần đếm nằm ở `stocktake_count_history`
     * (không phải `idempotency_keys`); nếu request_id chưa có khóa phiếu nhưng đã dùng cho một lần đếm thì 409 IDEMPOTENCY_CONFLICT,
     * để không requestId nào thành công cho cả đếm lẫn phiếu khác. Tương tự với requestId của đơn đã đặt (`expected_orders`, 3.5.3a).
     * Gọi sau [lock] nên không có đua ghi.
     */
    @Transactional(propagation = Propagation.MANDATORY)
    fun find(requestId: UUID): StoredKey? {
        val stored = jdbc.sql(
            "SELECT k.document_id, k.actor_id, k.payload_hash, d.doc_type FROM idempotency_keys k JOIN documents d ON d.id = k.document_id " +
                "WHERE k.request_id = CAST(:rid AS uuid)",
        )
            .param("rid", requestId.toString())
            .query { rs, _ -> StoredKey(rs.getLong("document_id"), rs.getLong("actor_id"), rs.getString("payload_hash"), rs.getString("doc_type")) }
            .optional()
            .orElse(null)
        if (stored == null) {
            val usedByCount = jdbc.sql("SELECT 1 FROM stocktake_count_history WHERE request_id = CAST(:rid AS uuid)")
                .param("rid", requestId.toString()).query { _, _ -> 1 }.optional().isPresent
            if (usedByCount) {
                throw ApiException(
                    HttpStatus.CONFLICT, "IDEMPOTENCY_CONFLICT", "Xung đột request_id",
                    "requestId này đã được dùng cho một lần đếm kiểm kê.",
                )
            }
            val usedByOrder = jdbc.sql("SELECT 1 FROM expected_orders WHERE request_id = CAST(:rid AS uuid)")
                .param("rid", requestId.toString()).query { _, _ -> 1 }.optional().isPresent
            if (usedByOrder) {
                throw ApiException(HttpStatus.CONFLICT, "IDEMPOTENCY_CONFLICT", "Xung đột request_id", "requestId này đã được dùng cho một đơn đặt.")
            }
        }
        return stored
    }

    /** @return id phiếu đã xử lý trước đó. */
    fun verify(stored: StoredKey, actorId: Long, type: InboundType, payloadHash: String): Long = verify(stored, actorId, type.dbType, payloadHash)

    /** Như trên nhưng theo `doc_type` dạng chuỗi (dùng cho phiếu xuất và các loại phiếu khác ngoài nhập kho). */
    fun verify(stored: StoredKey, actorId: Long, docType: String, payloadHash: String): Long {
        if (stored.actorId != actorId || stored.docType != docType || stored.payloadHash != payloadHash) {
            throw ApiException(
                HttpStatus.CONFLICT, "IDEMPOTENCY_CONFLICT", "Xung đột request_id",
                "requestId này đã được dùng cho một yêu cầu khác (người thực hiện, loại phiếu hoặc nội dung khác nhau).",
            )
        }
        return stored.documentId
    }

    companion object {
        /** Tiền tố riêng cho khóa tư vấn của nghiệp vụ kho (V2 dùng khóa theo request_id trần cho `record_stocktake_count`). */
        fun lockKey(requestId: UUID): String = "si-inv-req:$requestId"
    }
}
