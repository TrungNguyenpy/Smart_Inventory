package com.smartinventory.catalog

import com.smartinventory.audit.AuditAction
import com.smartinventory.audit.AuditEntity
import com.smartinventory.audit.AuditService
import com.smartinventory.common.PageResponse
import com.smartinventory.common.Paging
import com.smartinventory.common.SqlSupport
import com.smartinventory.error.FieldViolation
import com.smartinventory.error.Problems
import com.smartinventory.security.AuthenticatedUser
import org.springframework.jdbc.core.simple.JdbcClient
import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Transactional

/**
 * Nhà cung cấp (OWNER, MANAGER ghi; mọi vai trò đọc, kiểm ở SecurityConfig). Ghi bằng JPA, đọc bằng JdbcClient, cùng một transaction.
 * Không xóa; khóa NCC là vô hiệu. NCC không hoạt động vẫn giữ trên SKU cũ nhưng không gán mới được (kiểm ở SkuService).
 * Thao tác không đổi gì (cùng giá trị, khóa lại NCC đã khóa) trả trạng thái hiện tại và không ghi audit.
 */
@Service
class SupplierService(
    private val suppliers: SupplierRepository,
    private val jdbc: JdbcClient,
    private val audit: AuditService,
) {
    @Transactional(readOnly = true)
    fun list(q: String?, active: Boolean?, page: Int, size: Int): PageResponse<SupplierView> {
        val bad = Paging.violations(page, size)
        if (bad.isNotEmpty()) throw Problems.validation(bad)
        val where = ArrayList<String>()
        val params = LinkedHashMap<String, Any>()
        val needle = q?.trim().orEmpty()
        if (needle.isNotEmpty()) {
            where.add("lower(name) LIKE :q ESCAPE '\\'")
            params["q"] = "%" + SqlSupport.escapeLike(needle.lowercase()) + "%"
        }
        if (active != null) {
            where.add("is_active = :active")
            params["active"] = active
        }
        val clause = if (where.isEmpty()) "" else " WHERE " + where.joinToString(" AND ")
        val total = SqlSupport.bind(jdbc.sql("SELECT count(*) FROM suppliers$clause"), params).query { rs, _ -> rs.getLong(1) }.single()
        val items = SqlSupport.bind(
            jdbc.sql("$SELECT$clause ORDER BY name, id LIMIT :limit OFFSET :offset"),
            params + mapOf("limit" to size, "offset" to page.toLong() * size),
        ).query { rs, _ -> map(rs) }.list()
        return PageResponse(items, page, size, total)
    }

    @Transactional(readOnly = true)
    fun get(id: Long): SupplierView = find(id) ?: throw Problems.notFound("nhà cung cấp")

    @Transactional
    fun create(actor: AuthenticatedUser, req: CreateSupplierRequest): SupplierView {
        val name = req.name.orEmpty().trim()
        val bad = validate(name, req.leadTimeDays)
        if (bad.isNotEmpty()) throw Problems.validation(bad)
        if (suppliers.findByName(name) != null) throw taken()

        val e = SupplierEntity()
        e.name = name
        e.leadTimeDays = req.leadTimeDays
        val id = suppliers.saveAndFlush(e).id!!
        audit.record(actor.id, AuditAction.CREATE, AuditEntity.SUPPLIER, id, mapOf("name" to name))
        return get(id)
    }

    @Transactional
    fun update(actor: AuthenticatedUser, id: Long, req: UpdateSupplierRequest): SupplierView {
        val name = req.name.orEmpty().trim()
        val bad = validate(name, req.leadTimeDays)
        if (bad.isNotEmpty()) throw Problems.validation(bad)

        val e = suppliers.findById(id).orElseThrow { Problems.notFound("nhà cung cấp") }
        val other = suppliers.findByName(name)
        if (other != null && other.id != id) throw taken()

        val changes = ChangeSet()
        changes.track("name", e.name, name) { e.name = name }
        changes.track("leadTimeDays", e.leadTimeDays, req.leadTimeDays) { e.leadTimeDays = req.leadTimeDays }
        if (!changes.isEmpty()) {
            suppliers.saveAndFlush(e)
            audit.record(actor.id, AuditAction.UPDATE, AuditEntity.SUPPLIER, id, changes.detail())
        }
        return get(id)
    }

    @Transactional
    fun setActive(actor: AuthenticatedUser, id: Long, active: Boolean): SupplierView {
        val e = suppliers.findById(id).orElseThrow { Problems.notFound("nhà cung cấp") }
        if (e.active != active) {
            e.active = active
            suppliers.saveAndFlush(e)
            audit.record(actor.id, if (active) AuditAction.ACTIVATE else AuditAction.DEACTIVATE, AuditEntity.SUPPLIER, id)
        }
        return get(id)
    }

    private fun validate(name: String, leadTimeDays: Int?): List<FieldViolation> {
        val out = ArrayList<FieldViolation>()
        if (name.isEmpty() || name.length > MAX_NAME) out.add(FieldViolation("name", "từ 1 đến $MAX_NAME ký tự"))
        if (leadTimeDays != null && leadTimeDays < 0) out.add(FieldViolation("leadTimeDays", "phải >= 0"))
        return out
    }

    private fun taken() = Problems.conflict("SUPPLIER_NAME_TAKEN", "Tên nhà cung cấp đã tồn tại", "Tên nhà cung cấp này đã được sử dụng.")

    private fun find(id: Long): SupplierView? = jdbc.sql("$SELECT WHERE id = :id").param("id", id).query { rs, _ -> map(rs) }.optional().orElse(null)

    private fun map(rs: java.sql.ResultSet): SupplierView {
        val lead = rs.getInt("lead_time_days").let { if (rs.wasNull()) null else it }
        return SupplierView(rs.getLong("id"), rs.getString("name"), lead, rs.getBoolean("is_active"))
    }

    companion object {
        const val MAX_NAME = 100
        private const val SELECT = "SELECT id, name, lead_time_days, is_active FROM suppliers"
    }
}
