package com.smartinventory.inventory

import com.smartinventory.error.ApiException
import org.springframework.http.HttpStatus
import java.sql.SQLException

/** Tra SQLSTATE trong chuỗi nguyên nhân (và nextException) của một ngoại lệ. */
object SqlStates {
    const val DEADLOCK = "40P01"
    const val IDEMPOTENCY = "SI409"
    private const val MAX_DEPTH = 16

    fun has(error: Throwable, state: String): Boolean {
        var current: Throwable? = error
        var depth = 0
        while (current != null && depth < MAX_DEPTH) {
            if (current is SQLException) {
                var sql: SQLException? = current
                var inner = 0
                while (sql != null && inner < MAX_DEPTH) {
                    if (sql.sqlState == state) return true
                    sql = sql.nextException
                    inner++
                }
            }
            current = if (current.cause === current) null else current.cause
            depth++
        }
        return false
    }
}

/** Chạy một khối trong MỘT transaction mới (commit khi thành công, rollback khi ném ngoại lệ). */
interface TxRunner {
    fun <T> inNewTransaction(block: () -> T): T
}

/**
 * Retry deadlock (docs/04 mục 11): chỉ với SQLSTATE 40P01, tối đa [maxAttempts] lần, mỗi lần chạy lại TOÀN BỘ khối trong một
 * transaction MỚI (không retry từng câu lệnh, không dùng lại transaction đã bị hủy). Lỗi khác ném ngay. Hết lượt thì 503 RETRY_LATER.
 * Gọi lớp này KHÔNG được nằm trong một transaction đang chạy.
 */
class DeadlockRetry(
    private val tx: TxRunner,
    private val maxAttempts: Int = 3,
    private val pause: (attempt: Int) -> Unit = { attempt -> Thread.sleep(20L * attempt + (Math.random() * 40).toLong()) },
) {
    init {
        require(maxAttempts >= 1) { "maxAttempts phải >= 1" }
    }

    fun <T> run(block: () -> T): T {
        var attempt = 1
        while (true) {
            try {
                return tx.inNewTransaction(block)
            } catch (e: Throwable) {
                if (!SqlStates.has(e, SqlStates.DEADLOCK)) throw e
                if (attempt >= maxAttempts) {
                    throw ApiException(
                        HttpStatus.SERVICE_UNAVAILABLE, "RETRY_LATER", "Hệ thống đang bận",
                        "Có tranh chấp dữ liệu, thao tác chưa được ghi. Vui lòng thử lại.",
                        headers = mapOf("Retry-After" to "1"),
                    )
                }
                pause(attempt)
                attempt++
            }
        }
    }
}
