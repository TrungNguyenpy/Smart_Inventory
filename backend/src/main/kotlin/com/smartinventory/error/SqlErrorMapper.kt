package com.smartinventory.error

import org.springframework.http.HttpStatus
import java.sql.SQLException

/** Kết quả ánh xạ một lỗi SQL sang lỗi API. */
data class MappedSqlError(
    val status: HttpStatus,
    val code: String,
    val title: String,
    val detail: String,
)

/**
 * Ánh xạ SQLSTATE do database trả về sang HTTP, theo bảng trong docs/03_backend_handover.md:
 *
 * | SQLSTATE | HTTP |
 * |---|---|
 * | SI001, SI005, SI409 | 409 |
 * | SI002 | 403 |
 * | SI003, SI004 | 422 |
 * | 23514 ck_balance_non_negative | 409 (không đủ tồn) |
 * | 23514 khác | 422 |
 * | 23505 | 409 |
 * | 22003 (số vượt phạm vi) | 422 |
 *
 * Mã SI* là thông báo nghiệp vụ do `fail()` trong V1/V2 tạo ra có chủ đích nên được trả về nguyên văn (dòng đầu).
 * Mã 23xxx là lỗi ràng buộc chung: không trả về chi tiết từ database (tên bảng, giá trị).
 * SQLSTATE khác (kể cả 40P01 deadlock, vốn do tầng giao dịch retry ở đợt 3.3) trả null: gọi phải xử lý như lỗi hệ thống.
 */
object SqlErrorMapper {
    private const val MAX_DEPTH = 16
    private const val MAX_DETAIL = 300
    const val BALANCE_CONSTRAINT = "ck_balance_non_negative"

    fun map(error: Throwable): MappedSqlError? {
        val sql = findSqlException(error) ?: return null
        val state = sql.sqlState ?: return null
        return when (state) {
            "SI001" -> business(HttpStatus.CONFLICT, "STATE_CONFLICT", "Trạng thái không cho phép thao tác", sql)
            "SI005" -> business(HttpStatus.CONFLICT, "STOCKTAKE_CONFLICT", "Xung đột kiểm kê", sql)
            "SI409" -> business(HttpStatus.CONFLICT, "IDEMPOTENCY_CONFLICT", "Xung đột request_id", sql)
            "SI002" -> business(HttpStatus.FORBIDDEN, "PERMISSION_DENIED", "Không đủ quyền thực hiện", sql)
            "SI003" -> business(HttpStatus.UNPROCESSABLE_CONTENT, "INVALID_TIME", "Thời gian không hợp lệ", sql)
            "SI004" -> business(HttpStatus.UNPROCESSABLE_CONTENT, "INVALID_DATA", "Dữ liệu không hợp lệ", sql)
            "23514" ->
                if (mentionsBalanceConstraint(error)) {
                    MappedSqlError(HttpStatus.CONFLICT, "INSUFFICIENT_STOCK", "Không đủ tồn kho", "Số lượng tồn không đủ để thực hiện thao tác.")
                } else {
                    MappedSqlError(HttpStatus.UNPROCESSABLE_CONTENT, "CONSTRAINT_VIOLATION", "Dữ liệu vi phạm ràng buộc", "Dữ liệu không thỏa ràng buộc.")
                }
            "23505" -> MappedSqlError(HttpStatus.CONFLICT, "DUPLICATE", "Dữ liệu bị trùng", "Bản ghi đã tồn tại.")
            "22003" -> MappedSqlError(HttpStatus.UNPROCESSABLE_CONTENT, "VALUE_OUT_OF_RANGE", "Giá trị vượt phạm vi", "Giá trị số vượt quá phạm vi cho phép.")
            else -> null
        }
    }

    private fun business(status: HttpStatus, code: String, title: String, sql: SQLException): MappedSqlError {
        val firstLine = (sql.message ?: "").lineSequence().firstOrNull { it.isNotBlank() }?.trim().orEmpty()
        val detail = firstLine.ifEmpty { title }.take(MAX_DETAIL)
        return MappedSqlError(status, code, title, detail)
    }

    /** Tìm SQLException đầu tiên có SQLSTATE trong chuỗi nguyên nhân (và chuỗi nextException). */
    private fun findSqlException(error: Throwable): SQLException? {
        var current: Throwable? = error
        var depth = 0
        while (current != null && depth < MAX_DEPTH) {
            if (current is SQLException) {
                var sql: SQLException? = current
                var inner = 0
                while (sql != null && inner < MAX_DEPTH) {
                    if (sql.sqlState != null) return sql
                    sql = sql.nextException
                    inner++
                }
            }
            current = if (current.cause === current) null else current.cause
            depth++
        }
        return null
    }

    private fun mentionsBalanceConstraint(error: Throwable): Boolean {
        var current: Throwable? = error
        var depth = 0
        while (current != null && depth < MAX_DEPTH) {
            if (current.message?.contains(BALANCE_CONSTRAINT) == true) return true
            current = if (current.cause === current) null else current.cause
            depth++
        }
        return false
    }
}
