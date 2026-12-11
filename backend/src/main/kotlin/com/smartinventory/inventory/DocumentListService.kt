package com.smartinventory.inventory

import com.smartinventory.common.PageResponse
import com.smartinventory.common.SqlSupport
import org.springframework.jdbc.core.simple.JdbcClient
import org.springframework.stereotype.Component
import org.springframework.transaction.annotation.Transactional
import java.time.OffsetDateTime

/**
 * Danh sách phiếu (chỉ đọc). Đúng 2 truy vấn mỗi lần gọi (COUNT và trang dữ liệu), không N+1:
 * số dòng lấy bằng truy vấn con tương quan, người tạo và kho lấy bằng JOIN.
 * COUNT và trang dùng chung một đoạn WHERE và một bộ tham số từ [where], nên không thể lệch nhau.
 */
@Component
class DocumentListService(private val jdbc: JdbcClient) {

    @Transactional(readOnly = true)
    fun list(q: DocumentListQuery): PageResponse<DocumentListItem> {
        val (clause, params) = where(q)
        val total = SqlSupport.bind(jdbc.sql("SELECT count(*) FROM documents d$clause"), params).query { rs, _ -> rs.getLong(1) }.single()
        val items = SqlSupport.bind(
            jdbc.sql(
                "SELECT d.id, d.doc_type, d.status, l.code AS location_code, d.occurred_at, d.created_at, d.created_by, cu.full_name AS created_by_name, " +
                    "d.posted_at, d.reason, (SELECT count(*) FROM document_lines x WHERE x.document_id = d.id) AS line_count " +
                    "FROM documents d JOIN locations l ON l.id = d.location_id JOIN app_users cu ON cu.id = d.created_by$clause " +
                    "ORDER BY d.occurred_at DESC, d.id DESC LIMIT :limit OFFSET :offset",
            ),
            params + mapOf("limit" to q.size, "offset" to q.page.toLong() * q.size),
        ).query { rs, _ ->
            DocumentListItem(
                rs.getLong("id"), rs.getString("doc_type"), rs.getString("status"), rs.getString("location_code"),
                rs.getObject("occurred_at", OffsetDateTime::class.java).toString(), rs.getObject("created_at", OffsetDateTime::class.java).toString(),
                UserRef(rs.getLong("created_by"), rs.getString("created_by_name")),
                rs.getObject("posted_at", OffsetDateTime::class.java)?.toString(), rs.getString("reason"), rs.getInt("line_count"),
            )
        }.list()
        return PageResponse(items, q.page, q.size, total)
    }

    /** WHERE duy nhất cho COUNT và trang. `skuId` và `lotId` cùng có thì phải khớp trên CÙNG một dòng phiếu. */
    internal fun where(q: DocumentListQuery): Pair<String, Map<String, Any>> {
        val w = ArrayList<String>()
        val p = LinkedHashMap<String, Any>()
        if (q.types.isNotEmpty()) { w.add("d.doc_type IN (:types)"); p["types"] = q.types }
        if (q.statuses.isNotEmpty()) { w.add("d.status IN (:statuses)"); p["statuses"] = q.statuses }
        q.from?.let { w.add("d.occurred_at >= :from"); p["from"] = it }
        q.toExclusive?.let { w.add("d.occurred_at < :to"); p["to"] = it }
        q.createdBy?.let { w.add("d.created_by = :createdBy"); p["createdBy"] = it }
        if (q.skuId != null || q.lotId != null) {
            val cond = ArrayList<String>()
            q.skuId?.let { cond.add("x.sku_id = :skuId"); p["skuId"] = it }
            q.lotId?.let { cond.add("x.lot_id = :lotId"); p["lotId"] = it }
            w.add("EXISTS (SELECT 1 FROM document_lines x WHERE x.document_id = d.id AND " + cond.joinToString(" AND ") + ")")
        }
        return Pair(if (w.isEmpty()) "" else " WHERE " + w.joinToString(" AND "), p)
    }
}
