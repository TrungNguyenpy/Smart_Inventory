package com.smartinventory.inventory

import com.smartinventory.user.Role
import org.springframework.jdbc.core.simple.JdbcClient
import org.springframework.stereotype.Component
import org.springframework.transaction.annotation.Transactional
import java.math.BigDecimal
import java.time.LocalDate
import java.time.OffsetDateTime

class UserRef(val id: Long, val fullName: String)

/** `unitCost` luôn null với STAFF (BA: chỉ OWNER, MANAGER xem giá nhập). */
class LineView(
    val id: Long,
    val skuId: Long,
    val skuCode: String,
    val skuName: String,
    val lotId: Long,
    val lotCode: String,
    val expiryDate: String?,
    val unitId: Long,
    val unitCode: String,
    val enteredQty: BigDecimal,
    val factor: Long,
    val baseQty: Long,
    val baseUnit: String,
    val unitCost: BigDecimal?,
    val fefoOverrideReason: String?,
)

/** Biến động sổ cái của phiếu. Không có giá nhập. */
class MovementView(
    val id: Long,
    val skuId: Long,
    val lotId: Long,
    val lotCode: String,
    val qtyDelta: Long,
    val occurredAt: String,
    val createdAt: String,
)

class WarningView(val code: String, val skuId: Long, val lotCode: String, val expiryDate: String, val daysLeft: Long)

class DocumentView(
    val id: Long,
    val type: String,
    val status: String,
    val locationCode: String,
    val occurredAt: String,
    val createdAt: String,
    val createdBy: UserRef,
    val postedAt: String?,
    val postedBy: UserRef?,
    val reason: String?,
    val reversesDocumentId: Long?,
    val lines: List<LineView>,
    val movements: List<MovementView>,
    /** Suy ra từ dữ liệu đã lưu (không lưu riêng) nên gửi lại cùng request_id cho cùng kết quả. */
    val warnings: List<WarningView>,
)

/** Đọc một phiếu kèm dòng, biến động và cảnh báo cận hạn. Dùng chung cho response của lệnh ghi và `GET /api/documents/{id}`. */
@Component
class DocumentReader(private val jdbc: JdbcClient) {

    @Transactional(readOnly = true)
    fun find(id: Long, viewer: Role): DocumentView? {
        val head = jdbc.sql(
            "SELECT d.id, d.doc_type, d.status, l.code AS location_code, d.occurred_at, d.created_at, d.created_by, cu.full_name AS created_by_name, " +
                "d.posted_at, d.posted_by, pu.full_name AS posted_by_name, d.reason, d.reverses_document_id " +
                "FROM documents d JOIN locations l ON l.id = d.location_id JOIN app_users cu ON cu.id = d.created_by " +
                "LEFT JOIN app_users pu ON pu.id = d.posted_by WHERE d.id = :id",
        ).param("id", id).query { rs, _ ->
            Head(
                rs.getLong("id"), rs.getString("doc_type"), rs.getString("status"), rs.getString("location_code"),
                rs.getObject("occurred_at", OffsetDateTime::class.java), rs.getObject("created_at", OffsetDateTime::class.java),
                UserRef(rs.getLong("created_by"), rs.getString("created_by_name")),
                rs.getObject("posted_at", OffsetDateTime::class.java),
                rs.getLong("posted_by").let { pid -> if (rs.wasNull()) null else UserRef(pid, rs.getString("posted_by_name")) },
                rs.getString("reason"),
                rs.getLong("reverses_document_id").let { r -> if (rs.wasNull()) null else r },
            )
        }.optional().orElse(null) ?: return null

        val canSeeCost = viewer == Role.OWNER || viewer == Role.MANAGER
        val rows = jdbc.sql(
            "SELECT dl.id, dl.sku_id, s.code AS sku_code, s.name AS sku_name, s.base_unit, s.expiry_warn_days, dl.lot_id, t.lot_code, t.expiry_date, " +
                "t.unit_cost, dl.unit_id, u.code AS unit_code, dl.entered_qty, dl.factor_snapshot, dl.base_qty, dl.fefo_override_reason " +
                "FROM document_lines dl JOIN skus s ON s.id = dl.sku_id JOIN lots t ON t.id = dl.lot_id JOIN sku_units u ON u.id = dl.unit_id " +
                "WHERE dl.document_id = :id ORDER BY dl.id",
        ).param("id", id).query { rs, _ ->
            val expiry = rs.getObject("expiry_date", LocalDate::class.java)
            val cost = rs.getBigDecimal("unit_cost")
            Pair(
                LineView(
                    rs.getLong("id"), rs.getLong("sku_id"), rs.getString("sku_code"), rs.getString("sku_name"), rs.getLong("lot_id"),
                    rs.getString("lot_code"), expiry?.toString(), rs.getLong("unit_id"), rs.getString("unit_code"),
                    QuantityMath.normalize(rs.getBigDecimal("entered_qty")), rs.getLong("factor_snapshot"), rs.getLong("base_qty"),
                    rs.getString("base_unit"), if (canSeeCost && cost != null) QuantityMath.normalize(cost) else null,
                    rs.getString("fefo_override_reason"),
                ),
                rs.getInt("expiry_warn_days"),
            )
        }.list()
        val lines = rows.map { it.first }

        val movements = jdbc.sql(
            "SELECT m.id, m.sku_id, m.lot_id, t.lot_code, m.qty_delta, m.occurred_at, m.created_at FROM stock_movements m " +
                "JOIN lots t ON t.id = m.lot_id WHERE m.document_id = :id ORDER BY m.id",
        ).param("id", id).query { rs, _ ->
            MovementView(
                rs.getLong("id"), rs.getLong("sku_id"), rs.getLong("lot_id"), rs.getString("lot_code"), rs.getLong("qty_delta"),
                rs.getObject("occurred_at", OffsetDateTime::class.java).toString(), rs.getObject("created_at", OffsetDateTime::class.java).toString(),
            )
        }.list()

        val eventDate = ExpiryRules.dateOf(head.occurredAt)
        val warnings = if (head.type == "RECEIPT" || head.type == "OPENING") {
            rows.mapNotNull { (l, warnDays) ->
                val exp = l.expiryDate?.let { LocalDate.parse(it) } ?: return@mapNotNull null
                if (ExpiryRules.isNearExpiry(exp, eventDate, warnDays)) {
                    WarningView("NEAR_EXPIRY", l.skuId, l.lotCode, exp.toString(), ExpiryRules.daysLeft(exp, eventDate))
                } else {
                    null
                }
            }
        } else {
            emptyList()
        }

        return DocumentView(
            head.id, head.type, head.status, head.locationCode, head.occurredAt.toString(), head.createdAt.toString(), head.createdBy,
            head.postedAt?.toString(), head.postedBy, head.reason, head.reversesDocumentId, lines, movements, warnings,
        )
    }

    private class Head(
        val id: Long,
        val type: String,
        val status: String,
        val locationCode: String,
        val occurredAt: OffsetDateTime,
        val createdAt: OffsetDateTime,
        val createdBy: UserRef,
        val postedAt: OffsetDateTime?,
        val postedBy: UserRef?,
        val reason: String?,
        val reversesDocumentId: Long?,
    )
}
