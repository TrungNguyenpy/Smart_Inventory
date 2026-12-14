package com.smartinventory.imports

import com.smartinventory.error.ApiException
import org.springframework.http.HttpStatus

/** Một lỗi của file import. [row] là số dòng như trên Excel (tiêu đề là 1), [field] là tên cột. */
class ImportError(val row: Int, val field: String, val message: String)

/** Lỗi kèm phân loại nội bộ: [conflict] = xung đột với dữ liệu đã có (mã SKU đã dùng, SKU đã có tồn đầu). Không trả ra ngoài. */
class Finding(val error: ImportError, val conflict: Boolean = false)

/**
 * Kết quả xem trước hoặc ghi. [rows]: số dòng dữ liệu (không tính tiêu đề và dòng trống); [valid]: không có lỗi nào;
 * [created]: số SKU đã tạo hoặc số dòng phiếu đã ghi (0 khi xem trước); [documentId]: phiếu tồn đầu đã ghi.
 */
class ImportResult(val rows: Int, val valid: Boolean, val errors: List<ImportError>, val created: Int, val documentId: Long?)

object ImportProblems {
    /** Sắp theo dòng, mỗi cặp (dòng, cột) chỉ giữ lỗi đầu tiên. */
    fun tidy(findings: List<Finding>): List<Finding> =
        findings.distinctBy { it.error.row to it.error.field }.sortedBy { it.error.row }

    /**
     * Lỗi khi GHI file có dòng sai: không ghi gì. Nếu mọi lỗi đều là xung đột với dữ liệu đã có (ví dụ gửi lại file danh mục)
     * thì 409 với [conflictCode], ngược lại 422 VALIDATION_FAILED. `errors[]` có thêm `row`.
     */
    fun rejected(findings: List<Finding>, conflictCode: String, conflictTitle: String): ApiException {
        val errors = mapOf("errors" to findings.map { mapOf("row" to it.error.row, "field" to it.error.field, "message" to it.error.message) })
        return if (findings.all { it.conflict }) {
            ApiException(HttpStatus.CONFLICT, conflictCode, conflictTitle, "Không ghi gì. Xem danh sách errors theo từng dòng.", extras = errors)
        } else {
            ApiException(
                HttpStatus.UNPROCESSABLE_CONTENT, "VALIDATION_FAILED", "Dữ liệu không hợp lệ",
                "File có dòng không hợp lệ nên không ghi gì. Xem danh sách errors theo từng dòng.", extras = errors,
            )
        }
    }
}
