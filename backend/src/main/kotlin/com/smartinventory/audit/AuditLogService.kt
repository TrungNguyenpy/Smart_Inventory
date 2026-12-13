package com.smartinventory.audit

import com.smartinventory.common.PageResponse
import com.smartinventory.common.SqlSupport
import com.smartinventory.inventory.UserRef
import org.springframework.jdbc.core.simple.JdbcClient
import org.springframework.stereotype.Component
import org.springframework.transaction.annotation.Transactional
import java.time.OffsetDateTime

/**
 * Đọc `audit_log` (chỉ đọc; bảng bất biến). Đúng 2 truy vấn mỗi lần gọi (COUNT và trang), tên người làm lấy bằng JOIN.
 * Sắp xếp cố định `created_at DESC, id DESC`. Chưa có index riêng cho bảng này (xem docs/04 mục 31).
 */
@Component
class AuditLogService(private val jdbc: JdbcClient) {

    @Transactional(readOnly = true)
    fun list(q: AuditLogQuery): PageResponse<AuditItem> {
        val (clause, params) = where(q)
        val total = SqlSupport.bind(jdbc.sql("SELECT count(*) FROM audit_log a$clause"), params).query { rs, _ -> rs.getLong(1) }.single()
        val items = SqlSupport.bind(
            jdbc.sql(
                "SELECT a.id, a.actor_id, u.full_name, a.action, a.entity_type, a.entity_id, a.detail::text AS detail, a.created_at " +
                    "FROM audit_log a JOIN app_users u ON u.id = a.actor_id$clause " +
                    "ORDER BY a.created_at DESC, a.id DESC LIMIT :limit OFFSET :offset",
            ),
            params + mapOf("limit" to q.size, "offset" to q.page.toLong() * q.size),
        ).query { rs, _ ->
            AuditItem(
                rs.getLong("id"), UserRef(rs.getLong("actor_id"), rs.getString("full_name")), rs.getString("action"),
                rs.getString("entity_type"), rs.getLong("entity_id"), rs.getString("detail"),
                rs.getObject("created_at", OffsetDateTime::class.java).toString(),
            )
        }.list()
        return PageResponse(items, q.page, q.size, total)
    }

    private fun where(q: AuditLogQuery): Pair<String, Map<String, Any>> {
        val w = ArrayList<String>()
        val p = LinkedHashMap<String, Any>()
        q.from?.let { w.add("a.created_at >= :from"); p["from"] = it }
        q.toExclusive?.let { w.add("a.created_at < :to"); p["to"] = it }
        q.actorId?.let { w.add("a.actor_id = :actorId"); p["actorId"] = it }
        q.action?.let { w.add("a.action = :action"); p["action"] = it }
        q.entityType?.let { w.add("a.entity_type = :entityType"); p["entityType"] = it }
        q.entityId?.let { w.add("a.entity_id = :entityId"); p["entityId"] = it }
        return Pair(if (w.isEmpty()) "" else " WHERE " + w.joinToString(" AND "), p)
    }
}
